import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { RoleCode, StudentStatus } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  assertSectionAccess,
  assertStudentAccess,
  getStudentOrParentSectionIds,
  inferClassDisplayOrder,
  isFullSchoolAdmin,
  isSecretaryAllowedClass,
  isVicePrincipalAllowedClass,
  normalizeClassKey,
  resolveEffectiveSchoolId,
} from '@shared/utils';
import { CreateClassDto, CreateSectionDto, PromoteStudentsDto, UpdateClassDto, UpdateSectionDto } from './classes.dto';

@Injectable()
export class ClassesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async listClasses(user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);

    let sectionIdFilterClause = Prisma.empty;
    let classFilterClause = Prisma.empty;

    if (isFullSchoolAdmin(user)) {
      // Full school access: return both active and inactive classes for admin management
    } else if (user.role === RoleCode.VICE_PRINCIPAL) {
      const vpClassIds = user.assignedClassIds ?? [];
      classFilterClause = vpClassIds.length
        ? Prisma.sql`AND sc.is_active = true AND sc.id IN (${Prisma.join(vpClassIds)})`
        : Prisma.sql`AND 1 = 0`;
    } else if (user.role === RoleCode.SECRETARY) {
      const secClassIds = user.assignedClassIds ?? [];
      classFilterClause = secClassIds.length
        ? Prisma.sql`AND sc.is_active = true AND sc.id IN (${Prisma.join(secClassIds)})`
        : Prisma.sql`AND 1 = 0`;
    } else if (user.role === RoleCode.TEACHER) {
      if (user.assignedSectionIds.length === 0) {
        return [];
      }
      sectionIdFilterClause = Prisma.sql`AND sec.id IN (${Prisma.join(user.assignedSectionIds)})`;
      classFilterClause = Prisma.sql`AND sc.is_active = true AND EXISTS (
        SELECT 1 FROM sections s2
        WHERE s2.class_id = sc.id AND s2.school_id = ${schoolId} AND s2.id IN (${Prisma.join(user.assignedSectionIds)})
      )`;
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      const ids = await withDbConnectionRetry(() => getStudentOrParentSectionIds(this.prisma, user));
      if (ids.length === 0) {
        return [];
      }
      sectionIdFilterClause = Prisma.sql`AND sec.id IN (${Prisma.join(ids)})`;
      classFilterClause = Prisma.sql`AND sc.is_active = true AND EXISTS (
        SELECT 1 FROM sections s2
        WHERE s2.class_id = sc.id AND s2.school_id = ${schoolId} AND s2.id IN (${Prisma.join(ids)})
      )`;
    }

    const rows = await withDbConnectionRetry(() =>
      this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
        SELECT
          sc.id,
          sc.school_id AS "schoolId",
          sc.name,
          sc.display_order AS "displayOrder",
          sc.is_active AS "isActive",
          sc.created_at AS "createdAt",
          sc.updated_at AS "updatedAt",
          (
            SELECT json_build_object(
              'id', sca.id,
              'staffId', sca.staff_id,
              'employeeCode', secsp.employee_code,
              'fullName', secu.full_name,
              'userId', secu.id
            )
            FROM secretary_class_assignments sca
            INNER JOIN staff_profiles secsp ON secsp.id = sca.staff_id
            INNER JOIN users secu ON secu.id = secsp.user_id
            WHERE sca.class_id = sc.id AND sca.school_id = ${schoolId} AND secsp.is_active = true
            LIMIT 1
          ) AS "secretaryAssignment",
          COALESCE(
            (
              SELECT json_agg(
                json_build_object(
                  'id', sec.id,
                  'schoolId', sec.school_id,
                  'classId', sec.class_id,
                  'academicYearId', sec.academic_year_id,
                  'name', sec.name,
                  'classTeacherId', sec.class_teacher_id,
                  'academicYear', json_build_object(
                    'id', ay.id,
                    'name', ay.name,
                    'isCurrent', ay.is_current
                  ),
                  'classTeacher', CASE
                    WHEN sp.id IS NOT NULL THEN json_build_object(
                      'id', sp.id,
                      'user', json_build_object('id', u.id, 'fullName', u.full_name)
                    )
                    ELSE NULL
                  END,
                  '_count', json_build_object(
                    'students', (
                      SELECT COUNT(*)::int
                      FROM student_profiles stu
                      WHERE stu.section_id = sec.id AND stu.is_active = true
                    )
                  )
                )
                ORDER BY sec.name ASC
              )
              FROM sections sec
              INNER JOIN academic_years ay ON ay.id = sec.academic_year_id
              LEFT JOIN staff_profiles sp ON sp.id = sec.class_teacher_id
              LEFT JOIN users u ON u.id = sp.user_id
              WHERE sec.class_id = sc.id
                AND sec.school_id = ${schoolId}
                ${sectionIdFilterClause}
            ),
            '[]'::json
          ) AS "sections"
        FROM school_classes sc
        WHERE sc.school_id = ${schoolId}
          ${classFilterClause}
        ORDER BY sc.display_order ASC, sc.name ASC
      `),
    );

    if (user.role === RoleCode.VICE_PRINCIPAL) {
      return rows.filter((c) =>
        isVicePrincipalAllowedClass({
          name: String(c.name ?? ''),
          displayOrder: typeof c.displayOrder === 'number' ? c.displayOrder : undefined,
        }),
      );
    }

    return rows;
  }

  async listSections(user: AuthUser, academicYearId?: string, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);

    const where: Record<string, unknown> = {
      schoolId,
      schoolClass: { isActive: true },
      ...(academicYearId ? { academicYearId } : {}),
    };

    if (user.role === RoleCode.VICE_PRINCIPAL || user.role === RoleCode.SECRETARY) {
      const allowedClassIds = user.assignedClassIds ?? [];
      where.classId = { in: allowedClassIds.length ? allowedClassIds : ['__none__'] };
    } else if (user.role === RoleCode.TEACHER) {
      where.id = { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] };
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      const ids = await getStudentOrParentSectionIds(this.prisma, user);
      where.id = { in: ids.length ? ids : ['__none__'] };
    }

    const sections = await withDbConnectionRetry(() =>
      this.prisma.section.findMany({
        where,
        include: {
          schoolClass: true,
          academicYear: { select: { id: true, name: true, isCurrent: true } },
          classTeacher: {
            include: { user: { select: { id: true, fullName: true } } },
          },
          _count: { select: { students: { where: { isActive: true } } } },
        },
        orderBy: [{ schoolClass: { displayOrder: 'asc' } }, { name: 'asc' }],
      }),
    );

    if (user.role === RoleCode.VICE_PRINCIPAL) {
      return sections.filter((s) => isVicePrincipalAllowedClass(s.schoolClass));
    }
    return sections;
  }

  async createClass(dto: CreateClassDto, user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);
    const trimmedName = dto.name.trim();
    if (!trimmedName) {
      throw new BadRequestException('Class name cannot be empty.');
    }

    const targetKey = normalizeClassKey(trimmedName);
    const existingClasses = await this.prisma.schoolClass.findMany({
      where: { schoolId },
      select: { id: true, name: true },
    });
    const duplicate = existingClasses.find((c) => normalizeClassKey(c.name) === targetKey);
    if (duplicate) {
      throw new ConflictException(`Class "${duplicate.name}" already exists (duplicate classes are not allowed).`);
    }

    const displayOrder = dto.displayOrder ?? inferClassDisplayOrder(trimmedName);
    const created = await this.prisma.schoolClass.create({
      data: {
        schoolId,
        name: trimmedName,
        displayOrder,
        isActive: true,
      },
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'CLASS_CREATE',
      entityType: 'CLASS',
      entityId: created.id,
      classId: created.id,
      description: `Created class "${created.name}".`,
    });

    return created;
  }

  private async assertSingleClassTeacherAssignment(
    schoolId: string,
    academicYearId: string,
    classTeacherId: string,
    excludeSectionId?: string,
  ): Promise<void> {
    const teacher = await this.prisma.staffProfile.findFirst({
      where: { id: classTeacherId, schoolId, isActive: true },
      include: { user: { select: { fullName: true } } },
    });
    if (!teacher) throw new BadRequestException('Class teacher does not belong to this school.');
    if (!teacher.isTeacher) {
      throw new BadRequestException('Only active teachers can be assigned as Class Teacher.');
    }

    const [otherSection, otherAssignment] = await Promise.all([
      this.prisma.section.findFirst({
        where: {
          schoolId,
          academicYearId,
          classTeacherId,
          ...(excludeSectionId ? { id: { not: excludeSectionId } } : {}),
        },
        include: { schoolClass: { select: { name: true } } },
      }),
      this.prisma.staffAssignment.findFirst({
        where: {
          schoolId,
          academicYearId,
          staffId: classTeacherId,
          isClassTeacher: true,
          ...(excludeSectionId ? { sectionId: { not: excludeSectionId } } : {}),
        },
        include: { section: { include: { schoolClass: { select: { name: true } } } } },
      }),
    ]);

    const conflictLabel = otherSection
      ? `${otherSection.schoolClass.name} - ${otherSection.name}`
      : otherAssignment
        ? `${otherAssignment.section.schoolClass.name} - ${otherAssignment.section.name}`
        : null;

    if (conflictLabel) {
      throw new ConflictException(
        `${teacher.user.fullName} is already the Class Teacher for ${conflictLabel}. A teacher can only be Class Teacher for one class.`,
      );
    }
  }

  async createSection(dto: CreateSectionDto, user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);
    const schoolClass = await this.prisma.schoolClass.findFirst({
      where: { id: dto.classId, schoolId },
    });
    if (!schoolClass) throw new NotFoundException('Class not found in this school.');

    let academicYearId = dto.academicYearId;
    if (!academicYearId) {
      const currentYear = await this.prisma.academicYear.findFirst({
        where: { schoolId, isCurrent: true },
      });
      if (!currentYear) {
        throw new BadRequestException('No active academic year found for this school.');
      }
      academicYearId = currentYear.id;
    } else {
      const year = await this.prisma.academicYear.findFirst({
        where: { id: academicYearId, schoolId },
      });
      if (!year) throw new BadRequestException('Academic year does not belong to this school.');
    }

    if (dto.classTeacherId) {
      await this.assertSingleClassTeacherAssignment(schoolId, academicYearId, dto.classTeacherId);
    }

    const section = await this.prisma.section.create({
      data: {
        schoolId,
        classId: dto.classId,
        academicYearId,
        name: dto.name.trim(),
        classTeacherId: dto.classTeacherId ?? null,
      },
      include: { schoolClass: true, academicYear: true },
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'SECTION_CREATE',
      entityType: 'SECTION',
      entityId: section.id,
      classId: section.classId,
      sectionId: section.id,
      description: `Created section ${section.schoolClass.name} - ${section.name}.`,
    });

    return section;
  }

  async updateClass(id: string, dto: UpdateClassDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.schoolClass.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Class not found.');

    const trimmedName = dto.name !== undefined ? dto.name.trim() : undefined;
    if (trimmedName !== undefined && !trimmedName) {
      throw new BadRequestException('Class name cannot be empty.');
    }

    if (trimmedName && trimmedName !== existing.name) {
      const targetKey = normalizeClassKey(trimmedName);
      const others = await this.prisma.schoolClass.findMany({
        where: { schoolId, id: { not: id } },
        select: { id: true, name: true },
      });
      const duplicate = others.find((c) => normalizeClassKey(c.name) === targetKey);
      if (duplicate) {
        throw new ConflictException(`Class "${duplicate.name}" already exists.`);
      }
    }

    const updated = await this.prisma.schoolClass.update({
      where: { id },
      data: {
        ...(trimmedName !== undefined ? { name: trimmedName } : {}),
        ...(dto.displayOrder !== undefined ? { displayOrder: dto.displayOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: dto.isActive === false ? 'CLASS_DEACTIVATE' : dto.isActive === true ? 'CLASS_ACTIVATE' : 'CLASS_UPDATE',
      entityType: 'CLASS',
      entityId: updated.id,
      classId: updated.id,
      description: `Updated class "${updated.name}"${dto.isActive !== undefined ? ` (active=${dto.isActive})` : ''}.`,
    });

    return updated;
  }

  async assignSecretary(classId: string, staffId: string | null, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const schoolClass = await this.prisma.schoolClass.findFirst({
      where: { id: classId, schoolId },
    });
    if (!schoolClass) throw new NotFoundException('Class not found in this school.');

    if (staffId && !isSecretaryAllowedClass(schoolClass)) {
      throw new BadRequestException(
        `Class "${schoolClass.name}" (Classes 11 and 12) must be managed directly by the Principal and cannot be assigned to Secretary Staff.`,
      );
    }

    if (!staffId) {
      await this.prisma.secretaryClassAssignment.deleteMany({
        where: { schoolId, classId },
      });
      await this.auditLogs.log({
        schoolId,
        actorUserId: user.userId,
        actorRole: user.role,
        action: 'CLASS_SECRETARY_UNASSIGN',
        entityType: 'CLASS',
        entityId: classId,
        classId,
        description: `Unassigned Secretary Staff from class "${schoolClass.name}".`,
      });
      return { classId, secretaryAssignment: null };
    }

    const staff = await this.prisma.staffProfile.findFirst({
      where: { id: staffId, schoolId, isActive: true },
      include: {
        user: { select: { id: true, fullName: true, role: { select: { code: true } } } },
      },
    });
    if (!staff) throw new NotFoundException('Staff profile not found in this school.');
    if (staff.user.role.code !== RoleCode.SECRETARY) {
      throw new BadRequestException('Selected staff member must hold the SECRETARY role.');
    }

    const assignment = await this.prisma.secretaryClassAssignment.upsert({
      where: { schoolId_classId: { schoolId, classId } },
      update: { staffId: staff.id },
      create: { schoolId, staffId: staff.id, classId },
      include: {
        staff: {
          include: { user: { select: { id: true, fullName: true } } },
        },
        schoolClass: true,
      },
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'CLASS_SECRETARY_ASSIGN',
      entityType: 'CLASS',
      entityId: classId,
      classId,
      description: `Assigned ${staff.user.fullName} (${staff.employeeCode}) to class "${schoolClass.name}".`,
      metadata: { staffId: staff.id },
    });

    return assignment;
  }

  async promoteStudents(dto: PromoteStudentsDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const targetSection = await this.prisma.section.findFirst({
      where: { id: dto.targetSectionId, schoolId },
      include: { schoolClass: true, academicYear: true },
    });
    if (!targetSection) {
      throw new NotFoundException('Target section not found in this school.');
    }
    if (!targetSection.schoolClass.isActive) {
      throw new BadRequestException('Cannot promote students into an inactive class.');
    }

    await assertSectionAccess(this.prisma, user, targetSection.id);

    const students = await Promise.all(
      dto.studentIds.map((studentId) =>
        assertStudentAccess(this.prisma, user, studentId, { allowInactiveForStaff: true }),
      ),
    );

    const updatedCount = await this.prisma.$transaction(async (tx) => {
      const res = await tx.studentProfile.updateMany({
        where: { schoolId, id: { in: students.map((s) => s.id) } },
        data: {
          sectionId: targetSection.id,
          academicYearId: targetSection.academicYearId,
          status: StudentStatus.ACTIVE,
          isActive: true,
        },
      });
      return res.count;
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'STUDENT_PROMOTE',
      entityType: 'STUDENT',
      classId: targetSection.classId,
      sectionId: targetSection.id,
      description: `Promoted ${updatedCount} student(s) to ${targetSection.schoolClass.name} - ${targetSection.name} (${targetSection.academicYear.name}).`,
      metadata: { studentIds: dto.studentIds, targetSectionId: targetSection.id },
    });

    return {
      promotedCount: updatedCount,
      targetSection: {
        id: targetSection.id,
        name: targetSection.name,
        className: targetSection.schoolClass.name,
        academicYearName: targetSection.academicYear.name,
      },
    };
  }

  async updateSection(id: string, dto: UpdateSectionDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const section = await this.prisma.section.findFirst({
      where: { id, schoolId },
      include: { schoolClass: true },
    });
    if (!section) throw new NotFoundException('Section not found.');

    const trimmedSectionName = dto.name !== undefined ? dto.name.trim() : undefined;
    if (trimmedSectionName !== undefined && !trimmedSectionName) {
      throw new BadRequestException('Section name cannot be empty.');
    }

    const trimmedClassName = dto.className !== undefined ? dto.className.trim() : undefined;
    if (trimmedClassName !== undefined && !trimmedClassName) {
      throw new BadRequestException('Class name cannot be empty.');
    }

    if (dto.classTeacherId) {
      await this.assertSingleClassTeacherAssignment(schoolId, section.academicYearId, dto.classTeacherId, id);
    }

    const nextSectionName = trimmedSectionName ?? section.name;
    const isClassNameChanging = trimmedClassName !== undefined && trimmedClassName !== section.schoolClass.name;

    const existingTargetClass = isClassNameChanging
      ? await this.prisma.schoolClass.findFirst({
          where: { schoolId, name: trimmedClassName },
        })
      : null;

    const targetClassIdForDuplicateCheck = existingTargetClass
      ? existingTargetClass.id
      : isClassNameChanging
        ? null
        : section.classId;

    if (targetClassIdForDuplicateCheck) {
      const duplicateSection = await this.prisma.section.findFirst({
        where: {
          schoolId,
          classId: targetClassIdForDuplicateCheck,
          academicYearId: section.academicYearId,
          name: nextSectionName,
          id: { not: id },
        },
      });
      if (duplicateSection) {
        throw new BadRequestException(
          `Section "${nextSectionName}" already exists in ${trimmedClassName ?? section.schoolClass.name}.`,
        );
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      let nextClassId = section.classId;

      if (isClassNameChanging && trimmedClassName) {
        if (existingTargetClass) {
          nextClassId = existingTargetClass.id;
        } else {
          const siblingCount = await tx.section.count({
            where: { schoolId, classId: section.classId, id: { not: id } },
          });
          if (siblingCount === 0) {
            await tx.schoolClass.update({
              where: { id: section.classId },
              data: { name: trimmedClassName },
            });
          } else {
            const createdClass = await tx.schoolClass.create({
              data: {
                schoolId,
                name: trimmedClassName,
                displayOrder: inferClassDisplayOrder(trimmedClassName),
                isActive: true,
              },
            });
            nextClassId = createdClass.id;
          }
        }
      }

      const saved = await tx.section.update({
        where: { id },
        data: {
          ...(nextClassId !== section.classId ? { classId: nextClassId } : {}),
          ...(trimmedSectionName !== undefined ? { name: trimmedSectionName } : {}),
          ...(dto.classTeacherId !== undefined ? { classTeacherId: dto.classTeacherId } : {}),
        },
        include: { schoolClass: true, academicYear: true },
      });

      if (dto.classTeacherId !== undefined) {
        await tx.staffAssignment.updateMany({
          where: {
            schoolId,
            academicYearId: section.academicYearId,
            sectionId: id,
            isClassTeacher: true,
            ...(dto.classTeacherId ? { staffId: { not: dto.classTeacherId } } : {}),
          },
          data: { isClassTeacher: false },
        });
      }

      if (nextClassId !== section.classId) {
        const remainingInOldClass = await tx.section.count({
          where: { schoolId, classId: section.classId },
        });
        if (remainingInOldClass === 0) {
          await tx.schoolClass.delete({ where: { id: section.classId } });
        }
      }

      return saved;
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'SECTION_UPDATE',
      entityType: 'SECTION',
      entityId: updated.id,
      classId: updated.classId,
      sectionId: updated.id,
      description: `Updated section ${updated.schoolClass.name} - ${updated.name}.`,
    });

    return updated;
  }
}
