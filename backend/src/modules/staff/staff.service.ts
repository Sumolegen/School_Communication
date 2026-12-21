import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  assertStudentAccess,
  buildClassSectionSearchTokens,
  buildPaginatedResult,
  decryptCredentialSecret,
  encryptCredentialSecret,
  getStudentOrParentSectionIds,
  hashSecret,
  isFullSchoolAdmin,
  isSecretaryAllowedClass,
  isVicePrincipalAllowedClass,
  normalizePagination,
  parseClassSectionSplit,
  resolveEffectiveSchoolId,
  sortBySearchPrefix,
} from '@shared/utils';
import { CreateStaffDto, StaffQueryDto, UpdateStaffDto } from './staff.dto';

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  private staffInclude(isParentOrStudent: boolean, includeEncryptedSecret = false) {
    return {
      user: {
        select: {
          id: true,
          fullName: true,
          avatarUrl: true,
          isActive: true,
          role: { select: { code: true, name: true } },
          ...(isParentOrStudent ? {} : { phone: true, email: true }),
          ...(includeEncryptedSecret && !isParentOrStudent ? { pinOrPasswordEncrypted: true } : {}),
        },
      },
      reportsTo: {
        select: {
          id: true,
          employeeCode: true,
          designation: true,
          user: { select: { id: true, fullName: true } },
        },
      },
      secretaryClassAssignments: {
        include: {
          schoolClass: { select: { id: true, name: true, displayOrder: true, isActive: true } },
        },
        orderBy: { schoolClass: { displayOrder: 'asc' as const } },
      },
      staffAssignments: {
        include: {
          section: { include: { schoolClass: true } },
          subject: true,
        },
        orderBy: { createdAt: 'desc' as const },
      },
      classTeacherSections: {
        select: {
          id: true,
          name: true,
          classId: true,
          schoolClass: { select: { id: true, name: true, displayOrder: true } },
        },
      },
    };
  }

  private mapStaffRecord(s: any, includeVisiblePassword = false) {
    const rawUser = s?.user ? { ...s.user } : undefined;
    const encrypted = rawUser?.pinOrPasswordEncrypted;
    if (rawUser && 'pinOrPasswordEncrypted' in rawUser) {
      delete rawUser.pinOrPasswordEncrypted;
    }
    if (rawUser && includeVisiblePassword) {
      rawUser.visiblePassword = decryptCredentialSecret(encrypted);
    }
    return {
      ...s,
      ...(rawUser ? { user: rawUser } : {}),
      roleCode: s.user?.role?.code ?? (s.isTeacher ? RoleCode.TEACHER : RoleCode.SCHOOL_ADMIN),
      assignedClasses: (s.secretaryClassAssignments ?? []).map((a: any) => a.schoolClass),
    };
  }

  private async resolveParentOrStudentSectionIds(user: AuthUser, studentId?: string): Promise<string[]> {
    if (studentId) {
      const student = await assertStudentAccess(this.prisma, user, studentId);
      return [student.sectionId];
    }
    return getStudentOrParentSectionIds(this.prisma, user);
  }

  private filterAssignmentsToSections(staff: any, sectionIds: string[]) {
    const allowed = new Set(sectionIds);
    return {
      ...staff,
      staffAssignments: (staff.staffAssignments ?? []).filter((a: any) =>
        allowed.has(a.sectionId ?? a.section?.id),
      ),
      classTeacherSections: (staff.classTeacherSections ?? []).filter((sec: any) =>
        allowed.has(sec.id),
      ),
    };
  }

  private isStaffVisibleToCaller(staff: any, user: AuthUser, parentOrStudentSectionIds?: string[]): boolean {
    if (isFullSchoolAdmin(user)) return true;

    const targetRole: RoleCode = staff.user?.role?.code ?? RoleCode.TEACHER;

    if (user.role === RoleCode.VICE_PRINCIPAL) {
      if (
        targetRole === RoleCode.PRINCIPAL ||
        targetRole === RoleCode.SCHOOL_ADMIN ||
        targetRole === RoleCode.SUPER_ADMIN
      ) {
        return false;
      }
      if (targetRole === RoleCode.SECRETARY) {
        const classes = (staff.secretaryClassAssignments ?? []).map((a: any) => a.schoolClass);
        return classes.length > 0 && classes.every((c: any) => isVicePrincipalAllowedClass(c));
      }
      if (targetRole === RoleCode.TEACHER) {
        const assignedClasses: Array<{ name: string; displayOrder?: number }> = [
          ...(staff.staffAssignments ?? []).map((a: any) => a.section?.schoolClass).filter(Boolean),
          ...(staff.classTeacherSections ?? []).map((sec: any) => sec.schoolClass).filter(Boolean),
        ];
        if (assignedClasses.length === 0) return true;
        return assignedClasses.some((c) => isVicePrincipalAllowedClass(c));
      }
      return staff.userId === user.userId;
    }

    if (user.role === RoleCode.SECRETARY) {
      if (targetRole !== RoleCode.TEACHER || !staff.isTeacher) {
        return false;
      }
      const allowedClassIds = new Set(user.assignedClassIds ?? []);
      const teacherClassIds: string[] = [
        ...(staff.staffAssignments ?? []).map((a: any) => a.section?.classId).filter(Boolean),
        ...(staff.classTeacherSections ?? []).map((sec: any) => sec.classId).filter(Boolean),
      ];
      return teacherClassIds.some((cid) => allowedClassIds.has(cid));
    }

    if (user.role === RoleCode.TEACHER) {
      if (targetRole !== RoleCode.TEACHER || !staff.isTeacher) {
        return false;
      }
      const allowedSectionIds = new Set(user.assignedSectionIds ?? []);
      if (allowedSectionIds.size === 0) {
        return staff.userId === user.userId;
      }
      const teacherSectionIds: string[] = [
        ...(staff.staffAssignments ?? []).map((a: any) => a.sectionId ?? a.section?.id).filter(Boolean),
        ...(staff.classTeacherSections ?? []).map((sec: any) => sec.id).filter(Boolean),
      ];
      return staff.userId === user.userId || teacherSectionIds.some((sid) => allowedSectionIds.has(sid));
    }

    // PARENT / STUDENT only see active teachers handling their (or their child's) class & section
    if (targetRole !== RoleCode.TEACHER || staff.isTeacher !== true) {
      return false;
    }
    const allowed = new Set(parentOrStudentSectionIds ?? []);
    if (allowed.size === 0) {
      return false;
    }
    const teacherSectionIds: string[] = [
      ...(staff.staffAssignments ?? []).map((a: any) => a.sectionId ?? a.section?.id).filter(Boolean),
      ...(staff.classTeacherSections ?? []).map((sec: any) => sec.id).filter(Boolean),
    ];
    return teacherSectionIds.some((sid) => allowed.has(sid));
  }

  private assertCanMutateTargetStaff(target: any, user: AuthUser) {
    const targetRole: RoleCode = target.user?.role?.code ?? RoleCode.TEACHER;

    if (targetRole === RoleCode.SUPER_ADMIN && user.role !== RoleCode.SUPER_ADMIN) {
      throw new ForbiddenException('Cannot modify Platform Super Admin.');
    }

    if (
      (targetRole === RoleCode.PRINCIPAL ||
        targetRole === RoleCode.SCHOOL_ADMIN ||
        targetRole === RoleCode.VICE_PRINCIPAL) &&
      user.role !== RoleCode.SUPER_ADMIN
    ) {
      throw new ForbiddenException('Only Platform Super Admin can manage Principal and Vice Principal accounts.');
    }

    if (!isFullSchoolAdmin(user)) {
      throw new ForbiddenException(
        'Only Principal / School Admin is allowed to create or modify Teacher and Staff accounts and PINs.',
      );
    }
  }

  async findAll(query: StaffQueryDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user, query.schoolId);
    const { page, limit, skip } = normalizePagination(query.page, query.limit ?? 50);

    const isParentOrStudent = user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT;
    const parentOrStudentSectionIds = isParentOrStudent
      ? await this.resolveParentOrStudentSectionIds(user, query.studentId)
      : undefined;
    const trimmedSearch = query.search?.trim();

    const where: Prisma.StaffProfileWhereInput = {
      schoolId,
      isActive: true,
      user: { isActive: true, ...(query.roleCode ? { role: { code: query.roleCode } } : {}) },
      ...(query.teachersOnly ? { isTeacher: true } : {}),
      ...(trimmedSearch
        ? {
            OR: [
              { employeeCode: { contains: trimmedSearch, mode: 'insensitive' } },
              { designation: { contains: trimmedSearch, mode: 'insensitive' } },
              { user: { fullName: { contains: trimmedSearch, mode: 'insensitive' } } },
              {
                staffAssignments: {
                  some: {
                    OR: [
                      { section: { name: { contains: trimmedSearch, mode: 'insensitive' } } },
                      { section: { schoolClass: { name: { contains: trimmedSearch, mode: 'insensitive' } } } },
                      ...parseClassSectionSplit(trimmedSearch).map((s) => ({
                        section: {
                          schoolClass: { name: { contains: s.classQuery, mode: 'insensitive' as const } },
                          name: { contains: s.sectionQuery, mode: 'insensitive' as const },
                        },
                      })),
                    ],
                  },
                },
              },
              {
                classTeacherSections: {
                  some: {
                    OR: [
                      { name: { contains: trimmedSearch, mode: 'insensitive' } },
                      { schoolClass: { name: { contains: trimmedSearch, mode: 'insensitive' } } },
                      ...parseClassSectionSplit(trimmedSearch).map((s) => ({
                        schoolClass: { name: { contains: s.classQuery, mode: 'insensitive' as const } },
                        name: { contains: s.sectionQuery, mode: 'insensitive' as const },
                      })),
                    ],
                  },
                },
              },
              {
                secretaryClassAssignments: {
                  some: { schoolClass: { name: { contains: trimmedSearch, mode: 'insensitive' } } },
                },
              },
            ],
          }
        : {}),
    };

    const includeEncryptedSecret = user.role === RoleCode.SUPER_ADMIN;
    const allActive = await withDbConnectionRetry(() =>
      this.prisma.staffProfile.findMany({
        where,
        include: this.staffInclude(isParentOrStudent, includeEncryptedSecret),
        orderBy: [{ isTeacher: 'asc' }, { createdAt: 'desc' }],
      }),
    );

    const scopedSectionIds = isParentOrStudent
      ? parentOrStudentSectionIds
      : user.role === RoleCode.TEACHER
        ? user.assignedSectionIds
        : undefined;

    const visible = sortBySearchPrefix(
      allActive
        .filter((s) => this.isStaffVisibleToCaller(s, user, parentOrStudentSectionIds))
        .map((s) =>
          this.mapStaffRecord(
            scopedSectionIds ? this.filterAssignmentsToSections(s, scopedSectionIds) : s,
            includeEncryptedSecret,
          ),
        ),
      trimmedSearch,
      (s) => [
        s.user?.fullName,
        s.employeeCode,
        s.designation,
        ...(s.staffAssignments ?? []).flatMap((a: any) =>
          buildClassSectionSearchTokens(a.section?.schoolClass?.name, a.section?.name),
        ),
        ...(s.classTeacherSections ?? []).flatMap((sec: any) =>
          buildClassSectionSearchTokens(sec.schoolClass?.name, sec.name),
        ),
        ...(s.assignedClasses ?? []).map((c: any) => c?.name),
      ],
    );

    const total = visible.length;
    const items = visible.slice(skip, skip + limit);
    return buildPaginatedResult(items, total, page, limit);
  }

  async getHierarchy(user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);
    const fullAdmin = isFullSchoolAdmin(user);
    const includeEncryptedSecret = user.role === RoleCode.SUPER_ADMIN;

    const [allStaff, principalUsers, directPrincipalClasses] = await Promise.all([
      this.prisma.staffProfile.findMany({
        where: { schoolId, isActive: true, user: { isActive: true } },
        include: this.staffInclude(false, includeEncryptedSecret),
        orderBy: { createdAt: 'asc' },
      }),
      user.role === RoleCode.SECRETARY
        ? Promise.resolve([])
        : this.prisma.user.findMany({
            where: {
              schoolId,
              isActive: true,
              role: { code: { in: [RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN] } },
            },
            select: {
              id: true,
              fullName: true,
              phone: true,
              email: true,
              ...(includeEncryptedSecret ? { pinOrPasswordEncrypted: true } : {}),
              role: { select: { code: true, name: true } },
              staffProfile: { select: { id: true, employeeCode: true, designation: true } },
            },
            orderBy: { createdAt: 'asc' },
          }),
      fullAdmin
        ? this.prisma.schoolClass.findMany({
            where: {
              schoolId,
              isActive: true,
              secretaryAssignments: { none: {} },
            },
            orderBy: { displayOrder: 'asc' },
            select: { id: true, name: true, displayOrder: true },
          })
        : Promise.resolve([]),
    ]);

    const mapped = allStaff.map((s) => this.mapStaffRecord(s, includeEncryptedSecret));
    const principalRecord =
      mapped.find((s) => s.roleCode === RoleCode.PRINCIPAL || s.roleCode === RoleCode.SCHOOL_ADMIN) ??
      (principalUsers[0]
        ? {
            id: principalUsers[0].staffProfile?.id ?? principalUsers[0].id,
            employeeCode: principalUsers[0].staffProfile?.employeeCode ?? 'PRIN-001',
            designation: principalUsers[0].staffProfile?.designation ?? 'Principal',
            roleCode: principalUsers[0].role.code,
            isTeacher: false,
            isActive: true,
            user: {
              id: principalUsers[0].id,
              fullName: principalUsers[0].fullName,
              phone: principalUsers[0].phone,
              email: principalUsers[0].email,
              ...(includeEncryptedSecret
                ? { visiblePassword: decryptCredentialSecret((principalUsers[0] as any).pinOrPasswordEncrypted) }
                : {}),
            },
          }
        : null);

    const vicePrincipal =
      user.role === RoleCode.SECRETARY
        ? null
        : mapped.find((s) => s.roleCode === RoleCode.VICE_PRINCIPAL) ?? null;

    const allSecretaries = mapped.filter((s) => s.roleCode === RoleCode.SECRETARY);
    const secretaries =
      fullAdmin
        ? allSecretaries
        : user.role === RoleCode.VICE_PRINCIPAL
          ? allSecretaries.filter((s) => {
              const cls = s.assignedClasses ?? [];
              return cls.length > 0 && cls.every((c: any) => isVicePrincipalAllowedClass(c));
            })
          : allSecretaries.filter((s) => s.userId === user.userId);

    const teachers = mapped.filter(
      (s) => s.roleCode === RoleCode.TEACHER && this.isStaffVisibleToCaller(s, user),
    );

    return {
      principal: user.role === RoleCode.SECRETARY ? null : principalRecord,
      vicePrincipal,
      secretaries,
      teachers,
      principalDirectClasses: directPrincipalClasses,
    };
  }

  async findOne(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const isParentOrStudent = user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT;
    const parentOrStudentSectionIds = isParentOrStudent
      ? await this.resolveParentOrStudentSectionIds(user)
      : undefined;

    const includeEncryptedSecret = user.role === RoleCode.SUPER_ADMIN;
    const staff = await this.prisma.staffProfile.findFirst({
      where: { id, schoolId, isActive: true },
      include: this.staffInclude(isParentOrStudent, includeEncryptedSecret),
    });
    if (!staff) throw new NotFoundException('Staff profile not found.');

    if (!this.isStaffVisibleToCaller(staff, user, parentOrStudentSectionIds)) {
      throw new ForbiddenException('You do not have access to view this staff profile.');
    }

    const scopedSectionIds = isParentOrStudent
      ? parentOrStudentSectionIds
      : user.role === RoleCode.TEACHER
        ? user.assignedSectionIds
        : undefined;

    return this.mapStaffRecord(
      scopedSectionIds ? this.filterAssignmentsToSections(staff, scopedSectionIds) : staff,
      includeEncryptedSecret,
    );
  }

  async create(dto: CreateStaffDto, user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);
    const targetRoleCode = dto.roleCode ?? RoleCode.TEACHER;

    if (targetRoleCode === RoleCode.SUPER_ADMIN || targetRoleCode === RoleCode.PARENT || targetRoleCode === RoleCode.STUDENT) {
      throw new BadRequestException(`Invalid role "${targetRoleCode}" for staff creation.`);
    }

    if (!isFullSchoolAdmin(user)) {
      throw new ForbiddenException(
        'Only Principal / School Admin is allowed to create Teacher and Staff accounts and PINs.',
      );
    }

    if (
      (targetRoleCode === RoleCode.PRINCIPAL ||
        targetRoleCode === RoleCode.SCHOOL_ADMIN ||
        targetRoleCode === RoleCode.VICE_PRINCIPAL) &&
      user.role !== RoleCode.SUPER_ADMIN
    ) {
      throw new ForbiddenException('Only Platform Super Admin can create or assign Principal and Vice Principal accounts.');
    }

    const rawSecret = dto.pinOrPassword?.trim();
    if (!rawSecret || rawSecret.length < 4) {
      throw new BadRequestException('Login PIN / Password is required (minimum 4 characters).');
    }

    const cleanPhone = dto.phone.replace(/[\s\-+]/g, '');
    const assignedClassIds = Array.from(new Set(dto.assignedClassIds ?? []));

    if (assignedClassIds.length > 0 && targetRoleCode !== RoleCode.SECRETARY) {
      throw new BadRequestException('assignedClassIds is only valid for Coordinator accounts.');
    }

    const [existingPhone, existingCode, roleRecord, classes] = await Promise.all([
      this.prisma.user.findFirst({ where: { schoolId, phone: cleanPhone } }),
      this.prisma.staffProfile.findUnique({
        where: { schoolId_employeeCode: { schoolId, employeeCode: dto.employeeCode.trim() } },
      }),
      this.prisma.role.findUnique({ where: { code: targetRoleCode } }),
      assignedClassIds.length > 0
        ? this.prisma.schoolClass.findMany({ where: { schoolId, id: { in: assignedClassIds } } })
        : Promise.resolve([]),
    ]);

    if (existingPhone) throw new ConflictException('A user with this mobile number already exists in this school.');
    if (existingCode) throw new ConflictException('Employee code already exists in this school.');
    if (!roleRecord) throw new BadRequestException(`Role "${targetRoleCode}" is not configured.`);

    if (assignedClassIds.length !== classes.length) {
      throw new BadRequestException('One or more selected classes were not found in this school.');
    }
    for (const c of classes) {
      if (!isSecretaryAllowedClass(c)) {
        throw new BadRequestException(
          `Class "${c.name}" (Classes 11 and 12) must be managed directly by the Principal and cannot be assigned to a Coordinator.`,
        );
      }
    }

    let reportsToId = dto.reportsToId ?? null;
    if (!reportsToId && targetRoleCode !== RoleCode.PRINCIPAL && targetRoleCode !== RoleCode.SCHOOL_ADMIN) {
      const principalProfile = await this.prisma.staffProfile.findFirst({
        where: {
          schoolId,
          isActive: true,
          user: { role: { code: { in: [RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN] } } },
        },
        select: { id: true },
      });
      reportsToId = principalProfile?.id ?? null;
    }

    const includeEncryptedSecret = user.role === RoleCode.SUPER_ADMIN;
    const pinHash = await hashSecret(rawSecret);
    const pinEncrypted = encryptCredentialSecret(rawSecret);
    const isTeacher = targetRoleCode === RoleCode.TEACHER ? (dto.isTeacher ?? true) : false;

    const created = await this.prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          schoolId,
          roleId: roleRecord.id,
          phone: cleanPhone,
          fullName: dto.fullName.trim(),
          email: dto.email?.trim() || null,
          pinOrPasswordHash: pinHash,
          pinOrPasswordEncrypted: pinEncrypted,
          isPreRegistered: true,
          isActive: true,
        },
      });

      const staffProfile = await tx.staffProfile.create({
        data: {
          schoolId,
          userId: createdUser.id,
          employeeCode: dto.employeeCode.trim(),
          designation: dto.designation.trim(),
          qualification: dto.qualification?.trim() || null,
          isTeacher,
          reportsToId,
        },
      });

      if (targetRoleCode === RoleCode.SECRETARY && assignedClassIds.length > 0) {
        for (const classId of assignedClassIds) {
          await tx.secretaryClassAssignment.upsert({
            where: { schoolId_classId: { schoolId, classId } },
            update: { staffId: staffProfile.id },
            create: { schoolId, staffId: staffProfile.id, classId },
          });
        }
      }

      return tx.staffProfile.findUnique({
        where: { id: staffProfile.id },
        include: this.staffInclude(false, includeEncryptedSecret),
      });
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'STAFF_CREATE',
      entityType: 'STAFF',
      entityId: created?.id ?? null,
      description: `Created ${targetRoleCode} profile for ${dto.fullName.trim()} (${dto.employeeCode.trim()}).`,
      metadata: { roleCode: targetRoleCode, assignedClassIds },
    });

    return this.mapStaffRecord(created, includeEncryptedSecret);
  }

  async update(id: string, dto: UpdateStaffDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.staffProfile.findFirst({
      where: { id, schoolId },
      include: this.staffInclude(false),
    });
    if (!existing) throw new NotFoundException('Staff profile not found.');

    this.assertCanMutateTargetStaff(existing, user);

    const existingRoleCode = (existing.user?.role?.code ?? RoleCode.TEACHER) as RoleCode;
    const nextRoleCode = dto.roleCode ?? existingRoleCode;

    if (dto.roleCode !== undefined) {
      if (user.role !== RoleCode.SUPER_ADMIN) {
        throw new ForbiddenException('Only Platform Super Admin can assign or change staff roles.');
      }
      if (
        dto.roleCode === RoleCode.SUPER_ADMIN ||
        dto.roleCode === RoleCode.PARENT ||
        dto.roleCode === RoleCode.STUDENT
      ) {
        throw new BadRequestException(`Invalid role "${dto.roleCode}" for staff profile assignment.`);
      }
    }

    if (
      (dto.assignedClassIds !== undefined || dto.reportsToId !== undefined) &&
      !isFullSchoolAdmin(user)
    ) {
      throw new ForbiddenException('Only the Principal may change hierarchy reporting or Coordinator class assignments.');
    }

    const nextCode = dto.employeeCode !== undefined ? dto.employeeCode.trim() : undefined;
    const nextPhone = dto.phone !== undefined ? dto.phone.replace(/[\s\-+]/g, '') : undefined;

    if (nextCode && nextCode !== existing.employeeCode) {
      const duplicateCode = await this.prisma.staffProfile.findFirst({
        where: { schoolId, employeeCode: nextCode, id: { not: id } },
        select: { id: true },
      });
      if (duplicateCode) {
        throw new ConflictException('Employee code already exists in this school.');
      }
    }

    if (nextPhone && nextPhone !== existing.user.phone) {
      const duplicatePhone = await this.prisma.user.findFirst({
        where: { schoolId, phone: nextPhone, id: { not: existing.userId } },
        select: { id: true },
      });
      if (duplicatePhone) {
        throw new ConflictException('A user with this mobile number already exists in this school.');
      }
    }

    const nextRoleRecord =
      dto.roleCode !== undefined && dto.roleCode !== existingRoleCode
        ? await this.prisma.role.findUnique({ where: { code: dto.roleCode } })
        : null;
    if (dto.roleCode !== undefined && dto.roleCode !== existingRoleCode && !nextRoleRecord) {
      throw new BadRequestException(`Role "${dto.roleCode}" is not configured.`);
    }

    if (dto.assignedClassIds !== undefined) {
      if (nextRoleCode !== RoleCode.SECRETARY) {
        throw new BadRequestException('Only Coordinator profiles may be assigned classes.');
      }
      if (dto.assignedClassIds.length > 0) {
        const targetClasses = await this.prisma.schoolClass.findMany({
          where: { schoolId, id: { in: dto.assignedClassIds } },
        });
        if (targetClasses.length !== new Set(dto.assignedClassIds).size) {
          throw new BadRequestException('One or more selected classes were not found in this school.');
        }
        for (const c of targetClasses) {
          if (!isSecretaryAllowedClass(c)) {
            throw new BadRequestException(
              `Class "${c.name}" (Classes 11 and 12) must be managed directly by the Principal.`,
            );
          }
        }
      }
    }

    if (existing.userId === user.userId && dto.isActive === false) {
      throw new ForbiddenException('You cannot deactivate your own active account.');
    }

    let nextReportsToId = dto.reportsToId;
    if (dto.roleCode !== undefined && dto.roleCode !== existingRoleCode) {
      if (nextRoleCode === RoleCode.PRINCIPAL || nextRoleCode === RoleCode.SCHOOL_ADMIN) {
        nextReportsToId = null;
      } else if (nextRoleCode === RoleCode.VICE_PRINCIPAL && dto.reportsToId === undefined) {
        const principalProfile = await this.prisma.staffProfile.findFirst({
          where: {
            schoolId,
            isActive: true,
            id: { not: id },
            user: { isActive: true, role: { code: { in: [RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN] } } },
          },
          select: { id: true },
        });
        nextReportsToId = principalProfile?.id ?? null;
      }
    }

    const nextIsTeacher =
      dto.isTeacher !== undefined
        ? dto.isTeacher
        : dto.roleCode !== undefined && dto.roleCode !== existingRoleCode
          ? nextRoleCode === RoleCode.TEACHER
          : undefined;

    const includeEncryptedSecret = user.role === RoleCode.SUPER_ADMIN;
    const trimmedNewPin = dto.newPinOrPassword?.trim();
    const newPinHash = trimmedNewPin ? await hashSecret(trimmedNewPin) : undefined;
    const newPinEncrypted = trimmedNewPin ? encryptCredentialSecret(trimmedNewPin) : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (
        dto.fullName !== undefined ||
        nextPhone !== undefined ||
        dto.email !== undefined ||
        dto.isActive !== undefined ||
        nextRoleRecord !== null ||
        newPinHash !== undefined
      ) {
        await tx.user.update({
          where: { id: existing.userId },
          data: {
            ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
            ...(nextPhone !== undefined ? { phone: nextPhone } : {}),
            ...(dto.email !== undefined ? { email: dto.email.trim() || null } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
            ...(nextRoleRecord ? { roleId: nextRoleRecord.id } : {}),
            ...(newPinHash ? { pinOrPasswordHash: newPinHash } : {}),
            ...(newPinEncrypted ? { pinOrPasswordEncrypted: newPinEncrypted } : {}),
          },
        });
      }

      if (existingRoleCode === RoleCode.SECRETARY && nextRoleCode !== RoleCode.SECRETARY) {
        await tx.secretaryClassAssignment.deleteMany({
          where: { schoolId, staffId: id },
        });
      }

      if (dto.assignedClassIds !== undefined) {
        await tx.secretaryClassAssignment.deleteMany({
          where: { schoolId, staffId: id },
        });
        for (const classId of Array.from(new Set(dto.assignedClassIds))) {
          await tx.secretaryClassAssignment.upsert({
            where: { schoolId_classId: { schoolId, classId } },
            update: { staffId: id },
            create: { schoolId, staffId: id, classId },
          });
        }
      }

      return tx.staffProfile.update({
        where: { id },
        data: {
          ...(nextCode !== undefined ? { employeeCode: nextCode } : {}),
          ...(dto.designation !== undefined ? { designation: dto.designation.trim() } : {}),
          ...(dto.qualification !== undefined ? { qualification: dto.qualification.trim() || null } : {}),
          ...(nextIsTeacher !== undefined ? { isTeacher: nextIsTeacher } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(nextReportsToId !== undefined ? { reportsToId: nextReportsToId } : {}),
        },
        include: this.staffInclude(false, includeEncryptedSecret),
      });
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: dto.isActive === false ? 'STAFF_DEACTIVATE' : 'STAFF_UPDATE',
      entityType: 'STAFF',
      entityId: updated.id,
      description: `Updated staff profile ${updated.user.fullName} (${updated.employeeCode}).`,
    });

    return this.mapStaffRecord(updated, includeEncryptedSecret);
  }

  async remove(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.staffProfile.findFirst({
      where: { id, schoolId },
      include: this.staffInclude(false),
    });
    if (!existing) throw new NotFoundException('Staff profile not found.');
    if (existing.userId === user.userId) {
      throw new ForbiddenException('You cannot delete your own active account.');
    }

    this.assertCanMutateTargetStaff(existing, user);

    await this.prisma.$transaction(async (tx) => {
      await tx.section.updateMany({
        where: { schoolId, classTeacherId: id },
        data: { classTeacherId: null },
      });
      await tx.staffAssignment.deleteMany({
        where: { schoolId, staffId: id },
      });
      await tx.secretaryClassAssignment.deleteMany({
        where: { schoolId, staffId: id },
      });
      await tx.staffProfile.update({
        where: { id },
        data: { isActive: false },
      });
      await tx.user.update({
        where: { id: existing.userId },
        data: { isActive: false },
      });
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'STAFF_DEACTIVATE',
      entityType: 'STAFF',
      entityId: id,
      description: `Deactivated staff profile ${existing.user.fullName} (${existing.employeeCode}).`,
    });

    return { deleted: true, id };
  }
}
