import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@config/prisma.service';
import { clearJwtAuthCache } from '@core/auth/jwt.strategy';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { RelationshipType, RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  assertClassAccess,
  assertSectionAccess,
  assertStudentAccess,
  buildClassSectionSearchTokens,
  buildPaginatedResult,
  decryptCredentialSecret,
  encryptCredentialSecret,
  generateTemporaryPin,
  hashSecret,
  isFullSchoolAdmin,
  normalizePagination,
  parseClassSectionSplit,
  resolveEffectiveSchoolId,
  sortBySearchPrefix,
} from '@shared/utils';
import { CreateParentDto, ParentsQueryDto, UpdateParentDto } from './parents.dto';

@Injectable()
export class ParentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  private buildAllowedSectionFilterForParentQuery(user: AuthUser): string[] | null {
    if (isFullSchoolAdmin(user)) return null;
    if (user.role === RoleCode.VICE_PRINCIPAL || user.role === RoleCode.SECRETARY) {
      return user.assignedSectionIds;
    }
    return [];
  }

  private mapParentRecord<T extends Record<string, any> | null>(
    record: T,
    includeVisiblePassword: boolean,
  ): T {
    if (!record) return record;
    const { pinOrPasswordEncrypted, ...rest } = record;
    return (
      includeVisiblePassword
        ? { ...rest, visiblePassword: decryptCredentialSecret(pinOrPasswordEncrypted) }
        : rest
    ) as T;
  }

  async findAll(query: ParentsQueryDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user, query.schoolId);
    const { page, limit, skip } = normalizePagination(query.page, query.limit ?? 25);

    if (query.classId) {
      await assertClassAccess(this.prisma, user, query.classId);
    }
    if (query.sectionId) {
      await assertSectionAccess(this.prisma, user, query.sectionId);
    }

    const allowedSectionIds = this.buildAllowedSectionFilterForParentQuery(user);
    if (allowedSectionIds !== null && allowedSectionIds.length === 0) {
      return buildPaginatedResult([], 0, page, limit);
    }

    const linkSectionFilter: Prisma.ParentStudentLinkWhereInput = {
      student: {
        isActive: true,
        ...(query.sectionId ? { sectionId: query.sectionId } : {}),
        ...(query.classId ? { section: { classId: query.classId } } : {}),
        ...(allowedSectionIds !== null ? { sectionId: { in: allowedSectionIds } } : {}),
      },
    };

    const trimmedSearch = query.search?.trim();
    const where: Prisma.UserWhereInput = {
      schoolId,
      role: { code: RoleCode.PARENT },
      ...(query.includeInactive ? {} : { isActive: true }),
      ...(trimmedSearch
        ? {
            OR: [
              { fullName: { contains: trimmedSearch, mode: 'insensitive' } },
              { phone: { contains: trimmedSearch } },
              { email: { contains: trimmedSearch, mode: 'insensitive' } },
              {
                parentLinks: {
                  some: {
                    student: {
                      OR: [
                        { fullName: { contains: trimmedSearch, mode: 'insensitive' } },
                        { admissionNo: { contains: trimmedSearch, mode: 'insensitive' } },
                        { section: { name: { contains: trimmedSearch, mode: 'insensitive' } } },
                        { section: { schoolClass: { name: { contains: trimmedSearch, mode: 'insensitive' } } } },
                        ...parseClassSectionSplit(trimmedSearch).map((s) => ({
                          section: {
                            AND: [
                              { schoolClass: { name: { contains: s.classQuery, mode: 'insensitive' as const } } },
                              { name: { contains: s.sectionQuery, mode: 'insensitive' as const } },
                            ],
                          },
                        })),
                      ],
                    },
                  },
                },
              },
            ],
          }
        : {}),
      ...(allowedSectionIds !== null || query.classId || query.sectionId
        ? { parentLinks: { some: linkSectionFilter } }
        : {}),
    };

    const includeEncryptedSecret = user.role === RoleCode.SUPER_ADMIN;
    const selectParent = {
      id: true,
      schoolId: true,
      phone: true,
      fullName: true,
      email: true,
      ...(includeEncryptedSecret ? { pinOrPasswordEncrypted: true } : {}),
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
      updatedAt: true,
      parentLinks: {
        where:
          allowedSectionIds !== null
            ? { student: { isActive: true, sectionId: { in: allowedSectionIds } } }
            : { student: { isActive: true } },
        include: {
          student: {
            select: {
              id: true,
              admissionNo: true,
              fullName: true,
              rollNo: true,
              status: true,
              isActive: true,
              sectionId: true,
              section: {
                select: {
                  id: true,
                  name: true,
                  classId: true,
                  schoolClass: { select: { id: true, name: true, displayOrder: true } },
                },
              },
            },
          },
        },
        orderBy: [{ isPrimary: 'desc' as const }, { createdAt: 'asc' as const }],
      },
    };

    if (trimmedSearch) {
      const matched = await this.prisma.user.findMany({
        where,
        select: selectParent,
        orderBy: { fullName: 'asc' },
      });
      const sorted = sortBySearchPrefix(matched, trimmedSearch, (p) => [
        p.fullName,
        p.phone,
        p.email,
        ...p.parentLinks.map((l) => l.student.fullName),
        ...p.parentLinks.map((l) => l.student.admissionNo),
        ...p.parentLinks.flatMap((l) =>
          buildClassSectionSearchTokens(l.student.section?.schoolClass?.name, l.student.section?.name),
        ),
      ]);
      const mapped = sorted.slice(skip, skip + limit).map((p) => this.mapParentRecord(p, includeEncryptedSecret));
      return buildPaginatedResult(mapped, sorted.length, page, limit);
    }

    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: selectParent,
        orderBy: { fullName: 'asc' },
        skip,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return buildPaginatedResult(
      items.map((p) => this.mapParentRecord(p, includeEncryptedSecret)),
      total,
      page,
      limit,
    );
  }

  async findOne(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const includeEncryptedSecret = user.role === RoleCode.SUPER_ADMIN;
    const parent = await this.prisma.user.findFirst({
      where: { id, schoolId, role: { code: RoleCode.PARENT } },
      select: {
        id: true,
        schoolId: true,
        phone: true,
        fullName: true,
        email: true,
        ...(includeEncryptedSecret ? { pinOrPasswordEncrypted: true } : {}),
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        parentLinks: {
          include: {
            student: {
              select: {
                id: true,
                admissionNo: true,
                fullName: true,
                rollNo: true,
                status: true,
                isActive: true,
                sectionId: true,
                section: {
                  select: {
                    id: true,
                    name: true,
                    classId: true,
                    schoolClass: { select: { id: true, name: true, displayOrder: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!parent) throw new NotFoundException('Parent account not found.');

    const allowedSections = this.buildAllowedSectionFilterForParentQuery(user);
    if (allowedSections !== null) {
      const visibleLinks = parent.parentLinks.filter((l) => allowedSections.includes(l.student.sectionId));
      if (visibleLinks.length === 0) {
        throw new ForbiddenException('You do not have access to this parent record.');
      }
      return { ...this.mapParentRecord(parent, includeEncryptedSecret), parentLinks: visibleLinks };
    }

    return this.mapParentRecord(parent, includeEncryptedSecret);
  }

  async create(dto: CreateParentDto, user: AuthUser) {
    if (!isFullSchoolAdmin(user)) {
      throw new ForbiddenException(
        'Only Principal / School Admin is allowed to create Parent user names and PINs.',
      );
    }
    const schoolId = resolveEffectiveSchoolId(user);
    const cleanPhone = dto.phone.replace(/[\s\-+]/g, '');

    const studentAccessChecks = await Promise.all(
      dto.studentIds.map((studentId) =>
        assertStudentAccess(this.prisma, user, studentId, { allowInactiveForStaff: true }),
      ),
    );

    const parentRole = await this.prisma.role.findUnique({ where: { code: RoleCode.PARENT } });
    if (!parentRole) throw new BadRequestException('PARENT role is not initialized.');

    const existingUser = await this.prisma.user.findFirst({
      where: { schoolId, phone: cleanPhone },
      include: { role: { select: { code: true } } },
    });
    if (existingUser && existingUser.role.code !== RoleCode.PARENT) {
      throw new ConflictException(`Mobile number is already registered to a ${existingUser.role.code} account.`);
    }

    const includeEncryptedSecret = user.role === RoleCode.SUPER_ADMIN;
    const explicitPin = dto.pinOrPassword?.trim();
    const generatedTemporaryPin = !existingUser && !explicitPin ? generateTemporaryPin(6) : null;
    const rawSecret = explicitPin ?? generatedTemporaryPin;
    const hashedSecret = rawSecret ? await hashSecret(rawSecret) : null;
    const encryptedSecret = rawSecret ? encryptCredentialSecret(rawSecret) : null;

    const parent = await this.prisma.$transaction(async (tx) => {
      let targetParent = existingUser;
      if (!targetParent) {
        targetParent = await tx.user.create({
          data: {
            schoolId,
            roleId: parentRole.id,
            phone: cleanPhone,
            fullName: dto.fullName.trim(),
            email: dto.email?.trim() || null,
            pinOrPasswordHash: hashedSecret!,
            pinOrPasswordEncrypted: encryptedSecret,
            isPreRegistered: true,
            isActive: true,
          },
          include: { role: { select: { code: true } } },
        });
      } else {
        targetParent = await tx.user.update({
          where: { id: targetParent.id },
          data: {
            fullName: dto.fullName.trim(),
            ...(dto.email !== undefined ? { email: dto.email.trim() || null } : {}),
            ...(hashedSecret ? { pinOrPasswordHash: hashedSecret } : {}),
            ...(encryptedSecret ? { pinOrPasswordEncrypted: encryptedSecret } : {}),
            isActive: true,
          },
          include: { role: { select: { code: true } } },
        });
      }

      for (const stu of studentAccessChecks) {
        await tx.parentStudentLink.upsert({
          where: {
            parentUserId_studentId: { parentUserId: targetParent.id, studentId: stu.id },
          },
          update: {
            relationship: dto.relationship ?? RelationshipType.GUARDIAN,
            isPrimary: true,
          },
          create: {
            schoolId,
            parentUserId: targetParent.id,
            studentId: stu.id,
            relationship: dto.relationship ?? RelationshipType.GUARDIAN,
            isPrimary: true,
          },
        });
        await tx.studentProfile.update({
          where: { id: stu.id },
          data: { guardianPhone: cleanPhone },
        });
      }

      return tx.user.findUnique({
        where: { id: targetParent.id },
        select: {
          id: true,
          schoolId: true,
          phone: true,
          fullName: true,
          email: true,
          ...(includeEncryptedSecret ? { pinOrPasswordEncrypted: true } : {}),
          isActive: true,
          parentLinks: {
            include: {
              student: {
                select: {
                  id: true,
                  admissionNo: true,
                  fullName: true,
                  section: { include: { schoolClass: true } },
                },
              },
            },
          },
        },
      });
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: existingUser ? 'PARENT_LINK_UPDATE' : 'PARENT_CREATE',
      entityType: 'PARENT',
      entityId: parent?.id ?? null,
      classId: studentAccessChecks[0]?.classId ?? null,
      sectionId: studentAccessChecks[0]?.sectionId ?? null,
      description: `${existingUser ? 'Updated' : 'Created'} parent account for ${dto.fullName.trim()} (${dto.studentIds.length} child(ren) linked).`,
      metadata: { studentIds: dto.studentIds },
    });

    return {
      parent: this.mapParentRecord(parent, includeEncryptedSecret),
      temporaryPin: generatedTemporaryPin,
    };
  }

  async update(id: string, dto: UpdateParentDto, user: AuthUser) {
    if (
      !isFullSchoolAdmin(user) &&
      (dto.fullName !== undefined ||
        dto.phone !== undefined ||
        dto.email !== undefined ||
        dto.newPinOrPassword !== undefined ||
        dto.isActive !== undefined)
    ) {
      throw new ForbiddenException(
        'Only Principal / School Admin is allowed to edit Parent user name, mobile login, PIN, or account status.',
      );
    }
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.user.findFirst({
      where: { id, schoolId, role: { code: RoleCode.PARENT } },
      include: {
        parentLinks: {
          include: {
            student: {
              select: {
                id: true,
                sectionId: true,
                section: { select: { classId: true, schoolClass: { select: { name: true, displayOrder: true } } } },
              },
            },
          },
        },
      },
    });
    if (!existing) throw new NotFoundException('Parent account not found.');

    const allowedSections = this.buildAllowedSectionFilterForParentQuery(user);
    if (allowedSections !== null) {
      const hasAccessToAnyLinked = existing.parentLinks.some((l) =>
        allowedSections.includes(l.student.sectionId),
      );
      if (!hasAccessToAnyLinked && (!dto.addStudentIds || dto.addStudentIds.length === 0)) {
        throw new ForbiddenException('You do not have access to modify this parent account.');
      }
    }

    if (dto.addStudentIds?.length) {
      await Promise.all(
        dto.addStudentIds.map((stuId) =>
          assertStudentAccess(this.prisma, user, stuId, { allowInactiveForStaff: true }),
        ),
      );
    }
    if (dto.removeStudentIds?.length) {
      await Promise.all(
        dto.removeStudentIds.map((stuId) =>
          assertStudentAccess(this.prisma, user, stuId, { allowInactiveForStaff: true }),
        ),
      );
    }

    const nextPhone = dto.phone !== undefined ? dto.phone.replace(/[\s\-+]/g, '') : undefined;
    if (nextPhone && nextPhone !== existing.phone) {
      const dup = await this.prisma.user.findFirst({
        where: { schoolId, phone: nextPhone, id: { not: id } },
        select: { id: true },
      });
      if (dup) {
        throw new ConflictException('Another account with this mobile number already exists in this school.');
      }
    }

    const includeEncryptedSecret = user.role === RoleCode.SUPER_ADMIN;
    const trimmedNewPin = dto.newPinOrPassword?.trim();
    const newPinHash = trimmedNewPin ? await hashSecret(trimmedNewPin) : undefined;
    const newPinEncrypted = trimmedNewPin ? encryptCredentialSecret(trimmedNewPin) : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: {
          ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
          ...(nextPhone !== undefined ? { phone: nextPhone } : {}),
          ...(dto.email !== undefined ? { email: dto.email.trim() || null } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(newPinHash ? { pinOrPasswordHash: newPinHash } : {}),
          ...(newPinEncrypted ? { pinOrPasswordEncrypted: newPinEncrypted } : {}),
        },
      });

      if (dto.removeStudentIds?.length) {
        await tx.parentStudentLink.deleteMany({
          where: {
            schoolId,
            parentUserId: id,
            studentId: { in: dto.removeStudentIds },
          },
        });
      }

      if (dto.addStudentIds?.length) {
        for (const studentId of dto.addStudentIds) {
          await tx.parentStudentLink.upsert({
            where: { parentUserId_studentId: { parentUserId: id, studentId } },
            update: {
              ...(dto.relationship ? { relationship: dto.relationship } : {}),
            },
            create: {
              schoolId,
              parentUserId: id,
              studentId,
              relationship: dto.relationship ?? RelationshipType.GUARDIAN,
              isPrimary: true,
            },
          });
        }
      }

      if (nextPhone) {
        const linkedIds = existing.parentLinks.map((l) => l.studentId);
        if (linkedIds.length > 0) {
          await tx.studentProfile.updateMany({
            where: { schoolId, id: { in: linkedIds } },
            data: { guardianPhone: nextPhone },
          });
        }
      }

      return tx.user.findUnique({
        where: { id },
        select: {
          id: true,
          schoolId: true,
          phone: true,
          fullName: true,
          email: true,
          ...(includeEncryptedSecret ? { pinOrPasswordEncrypted: true } : {}),
          isActive: true,
          parentLinks: {
            include: {
              student: {
                select: {
                  id: true,
                  admissionNo: true,
                  fullName: true,
                  sectionId: true,
                  section: { include: { schoolClass: true } },
                },
              },
            },
          },
        },
      });
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: dto.isActive === false ? 'PARENT_DEACTIVATE' : 'PARENT_UPDATE',
      entityType: 'PARENT',
      entityId: id,
      classId: existing.parentLinks[0]?.student.section.classId ?? null,
      description: `Updated parent profile ${updated?.fullName ?? existing.fullName}.`,
    });

    clearJwtAuthCache(id);

    return this.mapParentRecord(updated, includeEncryptedSecret);
  }
}
