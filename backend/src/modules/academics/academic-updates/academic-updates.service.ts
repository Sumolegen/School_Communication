import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { CoreNotificationsService } from '@core/notifications/notifications.service';
import { NotificationCategory, PriorityLevel, RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { assertStudentAccess, resolveEffectiveSchoolId } from '@shared/utils';
import { CreateAcademicUpdateDto, UpdateAcademicUpdateDto } from './academic-updates.dto';

@Injectable()
export class AcademicUpdatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: CoreNotificationsService,
  ) {}

  async list(user: AuthUser, studentId?: string) {
    const schoolId = resolveEffectiveSchoolId(user);
    const where: Record<string, unknown> = { schoolId, student: { isActive: true } };

    if (studentId) {
      await assertStudentAccess(this.prisma, user, studentId);
      where.studentId = studentId;
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      where.studentId = { in: user.linkedStudentIds.length ? user.linkedStudentIds : ['__none__'] };
    } else if (
      user.role === RoleCode.TEACHER ||
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.SECRETARY
    ) {
      where.student = {
        isActive: true,
        sectionId: { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] },
      };
    }

    return this.prisma.academicUpdate.findMany({
      where,
      include: {
        student: {
          select: {
            id: true,
            fullName: true,
            admissionNo: true,
            section: { include: { schoolClass: true } },
          },
        },
        examTerm: { select: { id: true, name: true, termType: true } },
        teacher: { include: { user: { select: { id: true, fullName: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(dto: CreateAcademicUpdateDto, user: AuthUser) {
    const student = await assertStudentAccess(this.prisma, user, dto.studentId);

    let teacherId = user.staffId;
    if (!teacherId) {
      const fallback = await this.prisma.staffProfile.findFirst({
        where: { schoolId: student.schoolId, isTeacher: true },
        select: { id: true },
      });
      if (!fallback) throw new BadRequestException('No teacher profile available to create academic update.');
      teacherId = fallback.id;
    }

    const update = await this.prisma.$transaction(async (tx) => {
      // Keep only the latest academic update per student & exam term
      await tx.academicUpdate.deleteMany({
        where: {
          schoolId: student.schoolId,
          studentId: student.id,
          examTermId: dto.examTermId ?? null,
        },
      });

      return tx.academicUpdate.create({
        data: {
          schoolId: student.schoolId,
          academicYearId: student.academicYearId,
          studentId: student.id,
          examTermId: dto.examTermId ?? null,
          teacherId,
          title: dto.title.trim(),
          summary: dto.summary.trim(),
          remarks: dto.remarks?.trim() || null,
        },
        include: {
          student: { select: { id: true, fullName: true, userId: true, parentLinks: true } },
          examTerm: true,
          teacher: { include: { user: { select: { id: true, fullName: true } } } },
        },
      });
    });

    const recipients = [
      ...(update.student.userId ? [update.student.userId] : []),
      ...update.student.parentLinks.map((p) => p.parentUserId),
    ];

    await this.notificationsService.dispatchToUsers({
      schoolId: student.schoolId,
      recipientUserIds: recipients,
      studentId: student.id,
      title: `Academic Update: ${update.title}`,
      body: update.summary,
      category: NotificationCategory.MARKS,
      priority: PriorityLevel.NORMAL,
      referenceType: 'ACADEMIC_UPDATE',
      referenceId: update.id,
    });

    return update;
  }

  async update(id: string, dto: UpdateAcademicUpdateDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.academicUpdate.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Academic update not found.');
    await assertStudentAccess(this.prisma, user, existing.studentId);

    return this.prisma.academicUpdate.update({
      where: { id },
      data: {
        ...(dto.examTermId !== undefined ? { examTermId: dto.examTermId } : {}),
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.summary !== undefined ? { summary: dto.summary.trim() } : {}),
        ...(dto.remarks !== undefined ? { remarks: dto.remarks.trim() || null } : {}),
      },
      include: {
        student: {
          select: {
            id: true,
            fullName: true,
            admissionNo: true,
            section: { include: { schoolClass: true } },
          },
        },
        examTerm: { select: { id: true, name: true, termType: true } },
        teacher: { include: { user: { select: { id: true, fullName: true } } } },
      },
    });
  }

  async remove(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.academicUpdate.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Academic update not found.');
    await assertStudentAccess(this.prisma, user, existing.studentId);
    await this.prisma.academicUpdate.delete({ where: { id } });
    return { deleted: true, id };
  }
}
