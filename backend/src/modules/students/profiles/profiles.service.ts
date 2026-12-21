import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { clearJwtAuthCache } from '@core/auth/jwt.strategy';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { RelationshipType, RoleCode, StudentStatus } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  assertClassAccess,
  assertSectionAccess,
  assertStudentAccess,
  buildPaginatedResult,
  encryptCredentialSecret,
  generateTemporaryPin,
  hashSecret,
  isFullSchoolAdmin,
  normalizePagination,
  parseClassSectionSplit,
  resolveEffectiveSchoolId,
  toDateOnly,
} from '@shared/utils';
import { CreateStudentDto, LinkParentDto, StudentsQueryDto, UpdateStudentDto } from './profiles.dto';

@Injectable()
export class ProfilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  private async generateAdmissionNumberForSchool(schoolId: string): Promise<string> {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { schoolCode: true },
    });
    const prefixLetters = (school?.schoolCode?.replace(/[^A-Z]/gi, '').slice(0, 2) || 'SC').toUpperCase();
    const year = new Date().getUTCFullYear();
    const count = await this.prisma.studentProfile.count({ where: { schoolId } });

    for (let seq = count + 1; seq < count + 500; seq += 1) {
      const candidate = `${prefixLetters}${year}-${String(seq).padStart(3, '0')}`;
      const exists = await this.prisma.studentProfile.findUnique({
        where: { schoolId_admissionNo: { schoolId, admissionNo: candidate } },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    return `${prefixLetters}${year}-${Date.now().toString().slice(-5)}`;
  }

  async getNextAdmissionNo(user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);
    const admissionNo = await this.generateAdmissionNumberForSchool(schoolId);
    return { admissionNo };
  }

  async findAll(query: StudentsQueryDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user, query.schoolId);
    const { page, limit, skip } = normalizePagination(query.page, query.limit);

    if (query.classId) {
      await assertClassAccess(this.prisma, user, query.classId);
    }
    if (query.sectionId) {
      await assertSectionAccess(this.prisma, user, query.sectionId);
    }

    let sectionIdsClause = Prisma.empty;
    let classIdsClause = Prisma.empty;
    let studentIdsClause = Prisma.empty;

    if (user.role === RoleCode.VICE_PRINCIPAL || user.role === RoleCode.SECRETARY) {
      const allowedClassIds = user.assignedClassIds ?? [];
      if (allowedClassIds.length === 0) {
        return buildPaginatedResult([], 0, page, limit);
      }
      classIdsClause = Prisma.sql`AND sc.id IN (${Prisma.join(allowedClassIds)})`;
    } else if (user.role === RoleCode.TEACHER) {
      if (user.assignedSectionIds.length === 0) {
        return buildPaginatedResult([], 0, page, limit);
      }
      sectionIdsClause = Prisma.sql`AND sp.section_id IN (${Prisma.join(user.assignedSectionIds)})`;
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      if (user.linkedStudentIds.length === 0) {
        return buildPaginatedResult([], 0, page, limit);
      }
      studentIdsClause = Prisma.sql`AND sp.id IN (${Prisma.join(user.linkedStudentIds)})`;
    }

    if (query.classId) {
      classIdsClause = Prisma.sql`AND sc.id = ${query.classId}`;
    }
    if (query.sectionId) {
      sectionIdsClause = Prisma.sql`AND sp.section_id = ${query.sectionId}`;
    }

    const canManageStatuses =
      isFullSchoolAdmin(user) || user.role === RoleCode.VICE_PRINCIPAL || user.role === RoleCode.SECRETARY;
    const requestedStatus = query.status?.toUpperCase();

    let statusClause = Prisma.sql`AND sp.is_active = true`;
    let countStatusWhere: Record<string, unknown> = { isActive: true };

    if (canManageStatuses) {
      if (requestedStatus === 'ALL') {
        statusClause = Prisma.empty;
        countStatusWhere = {};
      } else if (
        requestedStatus === StudentStatus.ACTIVE ||
        requestedStatus === StudentStatus.INACTIVE ||
        requestedStatus === StudentStatus.TRANSFERRED
      ) {
        statusClause = Prisma.sql`AND sp.status::text = ${requestedStatus}`;
        countStatusWhere = { status: requestedStatus };
      }
    }

    const academicYearClause = query.academicYearId
      ? Prisma.sql`AND sp.academic_year_id = ${query.academicYearId}`
      : Prisma.empty;

    const trimmedSearch = query.search?.trim();
    const searchPattern = trimmedSearch ? `%${trimmedSearch}%` : null;
    const prefixPattern = trimmedSearch ? `${trimmedSearch}%` : null;
    const wordPrefixPattern = trimmedSearch ? `% ${trimmedSearch}%` : null;
    const prefixOrderClause = prefixPattern
      ? Prisma.sql`CASE WHEN sp.full_name ILIKE ${prefixPattern} THEN 0 WHEN sp.full_name ILIKE ${wordPrefixPattern} OR sp.admission_no ILIKE ${prefixPattern} OR COALESCE(sp.roll_no, '') ILIKE ${prefixPattern} OR sc.name ILIKE ${prefixPattern} OR sec.name ILIKE ${prefixPattern} THEN 1 ELSE 2 END ASC, sp.full_name ASC,`
      : Prisma.empty;
    const searchClause = searchPattern
      ? Prisma.sql`AND (
          sp.full_name ILIKE ${searchPattern}
          OR sp.admission_no ILIKE ${searchPattern}
          OR sp.roll_no ILIKE ${searchPattern}
          OR sc.name ILIKE ${searchPattern}
          OR sec.name ILIKE ${searchPattern}
          OR (sc.name || ' ' || sec.name) ILIKE ${searchPattern}
          OR (sc.name || '-' || sec.name) ILIKE ${searchPattern}
          OR (sc.name || ' - ' || sec.name) ILIKE ${searchPattern}
        )`
      : Prisma.empty;

    const items = await withDbConnectionRetry(() =>
      this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
        SELECT
          sp.id,
          sp.school_id AS "schoolId",
          sp.user_id AS "userId",
          sp.admission_no AS "admissionNo",
          sp.full_name AS "fullName",
          sp.date_of_birth AS "dateOfBirth",
          sp.gender,
          sp.blood_group AS "bloodGroup",
          sp.roll_no AS "rollNo",
          sp.section_id AS "sectionId",
          sp.academic_year_id AS "academicYearId",
          sp.guardian_phone AS "guardianPhone",
          sp.address,
          sp.status::text AS "status",
          sp.is_active AS "isActive",
          sp.created_at AS "createdAt",
          sp.updated_at AS "updatedAt",
          json_build_object(
            'id', sec.id,
            'name', sec.name,
            'classId', sec.class_id,
            'academicYearId', sec.academic_year_id,
            'schoolClass', json_build_object(
              'id', sc.id,
              'name', sc.name,
              'displayOrder', sc.display_order
            )
          ) AS "section",
          json_build_object(
            'id', ay.id,
            'name', ay.name
          ) AS "academicYear",
          COALESCE(
            (
              SELECT json_agg(
                json_build_object(
                  'id', psl.id,
                  'parentUserId', psl.parent_user_id,
                  'studentId', psl.student_id,
                  'relationship', psl.relationship,
                  'isPrimary', psl.is_primary,
                  'createdAt', psl.created_at,
                  'updatedAt', psl.updated_at,
                  'parentUser', json_build_object(
                    'id', pu.id,
                    'fullName', pu.full_name,
                    'phone', pu.phone,
                    'email', pu.email
                  )
                )
              )
              FROM parent_student_links psl
              INNER JOIN users pu ON pu.id = psl.parent_user_id
              WHERE psl.student_id = sp.id
            ),
            '[]'::json
          ) AS "parentLinks"
        FROM student_profiles sp
        INNER JOIN sections sec ON sec.id = sp.section_id
        INNER JOIN school_classes sc ON sc.id = sec.class_id
        INNER JOIN academic_years ay ON ay.id = sp.academic_year_id
        WHERE sp.school_id = ${schoolId}
          ${statusClause}
          ${classIdsClause}
          ${sectionIdsClause}
          ${studentIdsClause}
          ${academicYearClause}
          ${searchClause}
        ORDER BY ${prefixOrderClause} sc.display_order ASC, sec.name ASC, sp.roll_no ASC NULLS LAST, sp.full_name ASC
        LIMIT ${limit}
        OFFSET ${skip}
      `),
    );

    const where: Record<string, unknown> = {
      schoolId,
      ...countStatusWhere,
      ...(query.sectionId ? { sectionId: query.sectionId } : {}),
      ...(query.classId ? { section: { classId: query.classId } } : {}),
      ...(query.academicYearId ? { academicYearId: query.academicYearId } : {}),
      ...(trimmedSearch
        ? {
            OR: [
              { fullName: { contains: trimmedSearch, mode: 'insensitive' } },
              { admissionNo: { contains: trimmedSearch, mode: 'insensitive' } },
              { rollNo: { contains: trimmedSearch, mode: 'insensitive' } },
              { section: { name: { contains: trimmedSearch, mode: 'insensitive' } } },
              { section: { schoolClass: { name: { contains: trimmedSearch, mode: 'insensitive' } } } },
              ...parseClassSectionSplit(trimmedSearch).map((s) => ({
                section: {
                  AND: [
                    { schoolClass: { name: { contains: s.classQuery, mode: 'insensitive' } } },
                    { name: { contains: s.sectionQuery, mode: 'insensitive' } },
                  ],
                },
              })),
            ],
          }
        : {}),
    };

    if ((user.role === RoleCode.VICE_PRINCIPAL || user.role === RoleCode.SECRETARY) && !query.classId) {
      where.section = { classId: { in: user.assignedClassIds ?? [] } };
    } else if (user.role === RoleCode.TEACHER) {
      where.sectionId = query.sectionId ?? { in: user.assignedSectionIds };
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      where.id = { in: user.linkedStudentIds };
    }

    const total =
      skip === 0 && items.length < limit
        ? items.length
        : await withDbConnectionRetry(() => this.prisma.studentProfile.count({ where }));

    return buildPaginatedResult(items, total, page, limit);
  }

  async findOne(id: string, user: AuthUser) {
    const canViewInactive =
      isFullSchoolAdmin(user) || user.role === RoleCode.VICE_PRINCIPAL || user.role === RoleCode.SECRETARY;
    await assertStudentAccess(this.prisma, user, id, { allowInactiveForStaff: canViewInactive });
    const student = await this.prisma.studentProfile.findUnique({
      where: { id },
      include: {
        section: {
          include: {
            schoolClass: true,
            classTeacher: { include: { user: { select: { id: true, fullName: true } } } },
          },
        },
        academicYear: { select: { id: true, name: true } },
        parentLinks: {
          include: {
            parentUser: { select: { id: true, fullName: true, phone: true, email: true } },
          },
        },
      },
    });
    if (!student) throw new NotFoundException('Student not found.');
    return student;
  }

  async create(dto: CreateStudentDto, user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);
    const isAdmin = isFullSchoolAdmin(user);

    if (!isAdmin && (dto.studentLoginPhone?.trim() || dto.studentPin?.trim() || dto.parentPin?.trim())) {
      throw new ForbiddenException(
        'Only Principal / School Admin is allowed to create user logins and PINs for parents or students.',
      );
    }

    const section = await assertSectionAccess(this.prisma, user, dto.sectionId);
    const academicYearId = dto.academicYearId ?? section.academicYearId;

    const admissionNo = dto.admissionNo?.trim() || (await this.generateAdmissionNumberForSchool(schoolId));
    const existingAdm = await this.prisma.studentProfile.findUnique({
      where: { schoolId_admissionNo: { schoolId, admissionNo } },
    });
    if (existingAdm) {
      throw new ConflictException(`Admission number "${admissionNo}" already exists.`);
    }

    const status = dto.status ?? StudentStatus.ACTIVE;
    const isActive = status === StudentStatus.ACTIVE;

    const parentRole = await this.prisma.role.findUnique({ where: { code: RoleCode.PARENT } });
    const studentRole = await this.prisma.role.findUnique({ where: { code: RoleCode.STUDENT } });
    const generatedParentPin = dto.parentPin?.trim() || generateTemporaryPin(6);
    const defaultPinHash = await hashSecret(generatedParentPin);
    const defaultPinEncrypted = encryptCredentialSecret(generatedParentPin);
    const studentPlainPin = dto.studentPin?.trim() || generatedParentPin;
    const studentPinHash = dto.studentPin ? await hashSecret(dto.studentPin) : defaultPinHash;
    const studentPinEncrypted = encryptCredentialSecret(studentPlainPin);

    let createdParentCredentials: { phone: string; temporaryPin: string } | null = null;

    const created = await this.prisma.$transaction(async (tx) => {
      let studentUserId: string | null = null;
      if (dto.studentLoginPhone && studentRole) {
        const cleanStudentPhone = dto.studentLoginPhone.replace(/[\s\-+]/g, '');
        const existingStudentUser = await tx.user.findFirst({
          where: { schoolId, phone: cleanStudentPhone },
        });
        if (existingStudentUser) {
          throw new BadRequestException('Student login mobile number is already in use.');
        }
        const createdStuUser = await tx.user.create({
          data: {
            schoolId,
            roleId: studentRole.id,
            phone: cleanStudentPhone,
            fullName: dto.fullName.trim(),
            pinOrPasswordHash: studentPinHash,
            pinOrPasswordEncrypted: studentPinEncrypted,
            isPreRegistered: true,
            isActive,
          },
        });
        studentUserId = createdStuUser.id;
      }

      const cleanGuardianPhone = dto.guardianPhone?.replace(/[\s\-+]/g, '');
      if (dto.parentFullName?.trim() && !cleanGuardianPhone) {
        throw new BadRequestException(
          'Parent mobile number (guardianPhone) is required when parentFullName is provided.',
        );
      }

      const student = await tx.studentProfile.create({
        data: {
          schoolId,
          userId: studentUserId,
          admissionNo,
          fullName: dto.fullName.trim(),
          sectionId: section.id,
          academicYearId,
          dateOfBirth: dto.dateOfBirth ? toDateOnly(dto.dateOfBirth) : null,
          gender: dto.gender ?? null,
          bloodGroup: dto.bloodGroup ?? null,
          rollNo: dto.rollNo ?? null,
          guardianPhone: cleanGuardianPhone ?? null,
          address: dto.address ?? null,
          status,
          isActive,
        },
      });

      if (cleanGuardianPhone && parentRole) {
        let parentUser = await tx.user.findFirst({
          where: { schoolId, phone: cleanGuardianPhone },
        });
        if (!parentUser) {
          if (isAdmin) {
            parentUser = await tx.user.create({
              data: {
                schoolId,
                roleId: parentRole.id,
                phone: cleanGuardianPhone,
                fullName: dto.parentFullName?.trim() || `Parent of ${dto.fullName.trim()}`,
                pinOrPasswordHash: defaultPinHash,
                pinOrPasswordEncrypted: defaultPinEncrypted,
                isPreRegistered: true,
                isActive: true,
              },
            });
            if (!dto.parentPin) {
              createdParentCredentials = { phone: cleanGuardianPhone, temporaryPin: generatedParentPin };
            }
          }
        } else if (isAdmin && dto.parentFullName?.trim() && parentUser.fullName.startsWith('Parent of ')) {
          parentUser = await tx.user.update({
            where: { id: parentUser.id },
            data: { fullName: dto.parentFullName.trim() },
          });
        }
        if (parentUser) {
          await tx.parentStudentLink.upsert({
            where: { parentUserId_studentId: { parentUserId: parentUser.id, studentId: student.id } },
            update: {},
            create: {
              schoolId,
              parentUserId: parentUser.id,
              studentId: student.id,
              relationship: dto.parentRelationship ?? RelationshipType.GUARDIAN,
              isPrimary: true,
            },
          });
        }
      }

      return tx.studentProfile.findUnique({
        where: { id: student.id },
        include: {
          section: { include: { schoolClass: true } },
          parentLinks: { include: { parentUser: { select: { id: true, fullName: true, phone: true } } } },
        },
      });
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'STUDENT_CREATE',
      entityType: 'STUDENT',
      entityId: created?.id ?? null,
      classId: section.classId,
      sectionId: section.id,
      description: `Created student ${dto.fullName.trim()} (${admissionNo}).`,
    });

    return {
      ...created,
      generatedParentCredentials: createdParentCredentials,
    };
  }

  async update(id: string, dto: UpdateStudentDto, user: AuthUser) {
    const existingAccess = await assertStudentAccess(this.prisma, user, id, { allowInactiveForStaff: true });
    const existing = await this.prisma.studentProfile.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Student not found.');

    let nextClassId = existingAccess.classId;
    if (dto.sectionId && dto.sectionId !== existing.sectionId) {
      const targetSection = await assertSectionAccess(this.prisma, user, dto.sectionId);
      nextClassId = targetSection.classId;
    }

    let nextStatus = dto.status;
    let nextIsActive = dto.isActive;
    if (nextStatus !== undefined) {
      nextIsActive = nextStatus === StudentStatus.ACTIVE;
    } else if (nextIsActive !== undefined) {
      nextStatus = nextIsActive ? StudentStatus.ACTIVE : StudentStatus.INACTIVE;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (existing.userId && (dto.fullName !== undefined || nextIsActive !== undefined)) {
        await tx.user.update({
          where: { id: existing.userId },
          data: {
            ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
            ...(nextIsActive !== undefined ? { isActive: nextIsActive } : {}),
          },
        });
      }

      return tx.studentProfile.update({
        where: { id },
        data: {
          ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
          ...(dto.sectionId !== undefined ? { sectionId: dto.sectionId } : {}),
          ...(dto.dateOfBirth !== undefined ? { dateOfBirth: toDateOnly(dto.dateOfBirth) } : {}),
          ...(dto.gender !== undefined ? { gender: dto.gender } : {}),
          ...(dto.bloodGroup !== undefined ? { bloodGroup: dto.bloodGroup } : {}),
          ...(dto.rollNo !== undefined ? { rollNo: dto.rollNo } : {}),
          ...(dto.guardianPhone !== undefined
            ? { guardianPhone: dto.guardianPhone.replace(/[\s\-+]/g, '') }
            : {}),
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(nextStatus !== undefined ? { status: nextStatus } : {}),
          ...(nextIsActive !== undefined ? { isActive: nextIsActive } : {}),
        },
        include: {
          section: { include: { schoolClass: true } },
          parentLinks: { include: { parentUser: { select: { id: true, fullName: true, phone: true } } } },
        },
      });
    });

    await this.auditLogs.log({
      schoolId: existing.schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: nextStatus !== undefined && nextStatus !== existing.status ? 'STUDENT_STATUS_CHANGE' : 'STUDENT_UPDATE',
      entityType: 'STUDENT',
      entityId: updated.id,
      classId: nextClassId,
      sectionId: updated.sectionId,
      description: `Updated student ${updated.fullName} (${updated.admissionNo})${nextStatus ? ` [status=${nextStatus}]` : ''}.`,
    });

    return updated;
  }

  async linkParent(studentId: string, dto: LinkParentDto, user: AuthUser) {
    const stuAccess = await assertStudentAccess(this.prisma, user, studentId, { allowInactiveForStaff: true });
    const schoolId = stuAccess.schoolId;
    const isAdmin = isFullSchoolAdmin(user);

    if (!isAdmin && dto.parentPin?.trim()) {
      throw new ForbiddenException('Only Principal / School Admin is allowed to set Parent PINs.');
    }

    const parentRole = await this.prisma.role.findUnique({ where: { code: RoleCode.PARENT } });
    if (!parentRole) throw new BadRequestException('Parent role not initialized.');

    const cleanPhone = dto.parentPhone.replace(/[\s\-+]/g, '');
    const generatedTempPin = dto.parentPin?.trim() || generateTemporaryPin(6);
    const pinHash = await hashSecret(generatedTempPin);
    const pinEncrypted = encryptCredentialSecret(generatedTempPin);
    let createdNewParent = false;

    const result = await this.prisma.$transaction(async (tx) => {
      let parentUser = await tx.user.findFirst({ where: { schoolId, phone: cleanPhone } });
      if (!parentUser) {
        if (!isAdmin) {
          throw new ForbiddenException(
            'Parent account does not exist for this mobile number. Only Principal / School Admin can create Parent user names and PINs.',
          );
        }
        parentUser = await tx.user.create({
          data: {
            schoolId,
            roleId: parentRole.id,
            phone: cleanPhone,
            fullName: dto.parentFullName.trim(),
            pinOrPasswordHash: pinHash,
            pinOrPasswordEncrypted: pinEncrypted,
            isPreRegistered: true,
            isActive: true,
          },
        });
        createdNewParent = !dto.parentPin;
      } else if (isAdmin && dto.parentFullName?.trim() && parentUser.fullName !== dto.parentFullName.trim()) {
        parentUser = await tx.user.update({
          where: { id: parentUser.id },
          data: { fullName: dto.parentFullName.trim() },
        });
      }

      // Replace any previous parent links for THIS student while preserving other siblings on the parent account
      await tx.parentStudentLink.deleteMany({
        where: {
          schoolId,
          studentId,
          parentUserId: { not: parentUser.id },
        },
      });

      await tx.studentProfile.update({
        where: { id: studentId },
        data: { guardianPhone: cleanPhone },
      });

      return tx.parentStudentLink.upsert({
        where: { parentUserId_studentId: { parentUserId: parentUser.id, studentId } },
        update: {
          relationship: dto.relationship ?? RelationshipType.GUARDIAN,
          isPrimary: dto.isPrimary ?? true,
        },
        create: {
          schoolId,
          parentUserId: parentUser.id,
          studentId,
          relationship: dto.relationship ?? RelationshipType.GUARDIAN,
          isPrimary: dto.isPrimary ?? true,
        },
        include: {
          parentUser: { select: { id: true, fullName: true, phone: true } },
        },
      });
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'PARENT_LINK',
      entityType: 'PARENT',
      entityId: result.parentUserId,
      classId: stuAccess.classId,
      sectionId: stuAccess.sectionId,
      description: `Linked parent ${result.parentUser.fullName} to student ${stuAccess.fullName}.`,
    });

    clearJwtAuthCache(result.parentUserId);

    return {
      ...result,
      temporaryPin: createdNewParent ? generatedTempPin : null,
    };
  }
}
