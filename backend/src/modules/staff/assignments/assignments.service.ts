import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { clearJwtAuthCache } from '@core/auth/jwt.strategy';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { assertSectionAccess, getStudentOrParentSectionIds, isFullSchoolAdmin, resolveEffectiveSchoolId } from '@shared/utils';
import { CreateStaffAssignmentDto } from './assignments.dto';

@Injectable()
export class AssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async listAssignments(user: AuthUser, staffId?: string, sectionId?: string) {
    const schoolId = resolveEffectiveSchoolId(user);

    if (sectionId) {
      await assertSectionAccess(this.prisma, user, sectionId);
    }

    const where: Record<string, unknown> = {
      schoolId,
      staff: { isActive: true },
      ...(staffId ? { staffId } : {}),
      ...(sectionId ? { sectionId } : {}),
    };

    if (user.role === RoleCode.TEACHER) {
      where.staffId = user.staffId ?? '__none__';
    } else if (user.role === RoleCode.VICE_PRINCIPAL || user.role === RoleCode.SECRETARY) {
      if (!sectionId) {
        where.sectionId = { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] };
      }
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      const allowed = await getStudentOrParentSectionIds(this.prisma, user);
      if (!sectionId) {
        where.sectionId = { in: allowed.length ? allowed : ['__none__'] };
      }
    } else if (!isFullSchoolAdmin(user)) {
      where.id = '__none__';
    }

    return this.prisma.staffAssignment.findMany({
      where,
      include: {
        staff: { include: { user: { select: { id: true, fullName: true } } } },
        section: { include: { schoolClass: true } },
        subject: true,
        academicYear: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getMyAssignments(user: AuthUser) {
    if (!user.staffId) {
      return [];
    }
    return this.listAssignments(user, user.staffId);
  }

  async create(dto: CreateStaffAssignmentDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const section = await assertSectionAccess(this.prisma, user, dto.sectionId);

    const staff = await this.prisma.staffProfile.findFirst({
      where: { id: dto.staffId, schoolId, isActive: true },
      include: {
        user: { select: { fullName: true, role: { select: { code: true } } } },
      },
    });
    if (!staff) throw new NotFoundException('Staff member not found in this school.');
    if (!staff.isTeacher || staff.user.role.code !== RoleCode.TEACHER) {
      throw new ForbiddenException('Only active Teachers can be assigned to classes and subjects.');
    }

    if (dto.subjectId) {
      const subject = await this.prisma.subject.findFirst({ where: { id: dto.subjectId, schoolId, isActive: true } });
      if (!subject) throw new BadRequestException('Subject not found in this school.');
    }

    const academicYearId = dto.academicYearId ?? section.academicYearId;

    if (dto.isClassTeacher) {
      const [otherSection, otherAssignment] = await Promise.all([
        this.prisma.section.findFirst({
          where: {
            schoolId,
            academicYearId,
            classTeacherId: staff.id,
            id: { not: section.id },
          },
          include: { schoolClass: { select: { name: true } } },
        }),
        this.prisma.staffAssignment.findFirst({
          where: {
            schoolId,
            academicYearId,
            staffId: staff.id,
            isClassTeacher: true,
            sectionId: { not: section.id },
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
          `${staff.user.fullName} is already the Class Teacher for ${conflictLabel}. A teacher can only be Class Teacher for one class.`,
        );
      }
    }

    const saved = await this.prisma.$transaction(async (tx) => {
      if (dto.isClassTeacher) {
        await tx.section.update({
          where: { id: section.id },
          data: { classTeacherId: staff.id },
        });
        await tx.staffAssignment.updateMany({
          where: {
            schoolId,
            academicYearId,
            sectionId: section.id,
            staffId: { not: staff.id },
            isClassTeacher: true,
          },
          data: { isClassTeacher: false },
        });
      }

      const existing = await tx.staffAssignment.findFirst({
        where: {
          schoolId,
          academicYearId,
          staffId: staff.id,
          sectionId: section.id,
          subjectId: dto.subjectId ?? null,
        },
      });

      if (existing) {
        const updatedAssignment = await tx.staffAssignment.update({
          where: { id: existing.id },
          data: { isClassTeacher: dto.isClassTeacher ?? existing.isClassTeacher },
          include: {
            staff: { include: { user: { select: { id: true, fullName: true } } } },
            section: { include: { schoolClass: true } },
            subject: true,
          },
        });

        if (dto.isClassTeacher === false) {
          const remainingCt = await tx.staffAssignment.count({
            where: {
              schoolId,
              academicYearId,
              staffId: staff.id,
              sectionId: section.id,
              isClassTeacher: true,
            },
          });
          if (remainingCt === 0) {
            await tx.section.updateMany({
              where: { id: section.id, schoolId, classTeacherId: staff.id },
              data: { classTeacherId: null },
            });
          }
        }

        return updatedAssignment;
      }

      return tx.staffAssignment.create({
        data: {
          schoolId,
          academicYearId,
          staffId: staff.id,
          sectionId: section.id,
          subjectId: dto.subjectId ?? null,
          isClassTeacher: dto.isClassTeacher ?? false,
        },
        include: {
          staff: { include: { user: { select: { id: true, fullName: true } } } },
          section: { include: { schoolClass: true } },
          subject: true,
        },
      });
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'TEACHER_ASSIGN',
      entityType: 'STAFF_ASSIGNMENT',
      entityId: saved.id,
      classId: section.classId,
      sectionId: section.id,
      description: `Assigned ${staff.user.fullName} to ${saved.section.schoolClass.name} - ${saved.section.name}${saved.subject ? ` (${saved.subject.name})` : ''}.`,
    });

    clearJwtAuthCache(staff.userId);

    return saved;
  }

  async remove(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.staffAssignment.findFirst({
      where: { id, schoolId },
      include: { section: { include: { schoolClass: true } } },
    });
    if (!existing) throw new NotFoundException('Assignment not found.');

    await assertSectionAccess(this.prisma, user, existing.sectionId);

    await this.prisma.$transaction(async (tx) => {
      await tx.staffAssignment.delete({ where: { id } });
      await tx.section.updateMany({
        where: { id: existing.sectionId, schoolId, classTeacherId: existing.staffId },
        data: { classTeacherId: null },
      });
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'TEACHER_UNASSIGN',
      entityType: 'STAFF_ASSIGNMENT',
      entityId: id,
      classId: existing.section.classId,
      sectionId: existing.sectionId,
      description: `Removed teacher assignment in ${existing.section.schoolClass.name} - ${existing.section.name}.`,
    });

    clearJwtAuthCache();

    return { deleted: true, id };
  }
}
