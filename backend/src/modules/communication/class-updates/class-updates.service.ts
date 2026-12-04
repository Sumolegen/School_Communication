import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { CoreNotificationsService } from '@core/notifications/notifications.service';
import { NotificationCategory, PriorityLevel, RoleCode, TargetScope } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  assertSectionAccess,
  assertStudentAccess,
  buildPaginatedResult,
  getStudentOrParentSectionIds,
  normalizePagination,
  resolveEffectiveSchoolId,
} from '@shared/utils';
import { ClassUpdatesQueryDto, CreateClassUpdateDto, UpdateClassUpdateDto } from './class-updates.dto';

@Injectable()
export class ClassUpdatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: CoreNotificationsService,
  ) {}

  async list(query: ClassUpdatesQueryDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const { page, limit, skip } = normalizePagination(query.page, query.limit);

    let sectionId = query.sectionId;
    if (query.studentId) {
      const stu = await assertStudentAccess(this.prisma, user, query.studentId);
      sectionId = stu.sectionId;
    }

    const where: Record<string, unknown> = { schoolId };
    if (sectionId) {
      await assertSectionAccess(this.prisma, user, sectionId);
      where.sectionId = sectionId;
    } else if (
      user.role === RoleCode.TEACHER ||
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.SECRETARY
    ) {
      where.sectionId = { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] };
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      const allowed = await getStudentOrParentSectionIds(this.prisma, user);
      where.sectionId = { in: allowed.length ? allowed : ['__none__'] };
    }

    const [items, total] = await Promise.all([
      this.prisma.classUpdate.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          section: { include: { schoolClass: true } },
          teacher: { include: { user: { select: { id: true, fullName: true } } } },
          attachmentFile: { select: { id: true, originalName: true, mimeType: true, publicUrl: true } },
        },
      }),
      this.prisma.classUpdate.count({ where }),
    ]);

    return buildPaginatedResult(items, total, page, limit);
  }

  private async assertAssignedClassTeacher(sectionId: string, user: AuthUser): Promise<void> {
    if (user.role !== RoleCode.TEACHER) {
      return;
    }
    if (!user.staffId) {
      throw new ForbiddenException('Only an assigned Class Teacher is allowed to send class updates.');
    }

    const section = await this.prisma.section.findUnique({
      where: { id: sectionId },
      select: { classTeacherId: true },
    });

    if (section?.classTeacherId) {
      if (section.classTeacherId !== user.staffId) {
        throw new ForbiddenException(
          'Only the assigned Class Teacher for this class section is allowed to send class updates.',
        );
      }
      return;
    }

    const classTeacherAssignment = await this.prisma.staffAssignment.findFirst({
      where: {
        staffId: user.staffId,
        sectionId,
        isClassTeacher: true,
      },
      select: { id: true },
    });

    if (!classTeacherAssignment) {
      throw new ForbiddenException(
        'Only the assigned Class Teacher for this class section is allowed to send class updates.',
      );
    }
  }

  async create(dto: CreateClassUpdateDto, user: AuthUser) {
    const section = await assertSectionAccess(this.prisma, user, dto.sectionId);
    await this.assertAssignedClassTeacher(section.id, user);

    let teacherId = user.staffId;
    if (!teacherId) {
      const fallback = await this.prisma.staffProfile.findFirst({
        where: { schoolId: section.schoolId, isTeacher: true },
        select: { id: true },
      });
      if (!fallback) throw new BadRequestException('No staff profile available for class update.');
      teacherId = fallback.id;
    }

    const created = await this.prisma.classUpdate.create({
      data: {
        schoolId: section.schoolId,
        academicYearId: section.academicYearId,
        sectionId: section.id,
        teacherId,
        title: dto.title.trim(),
        content: dto.content.trim(),
        attachmentFileId: dto.attachmentFileId ?? null,
      },
      include: {
        section: { include: { schoolClass: true } },
        teacher: { include: { user: { select: { id: true, fullName: true } } } },
        attachmentFile: { select: { id: true, originalName: true, mimeType: true, publicUrl: true } },
      },
    });

    await this.notificationsService.dispatchToScope({
      schoolId: section.schoolId,
      targetScope: TargetScope.CLASS_SECTION,
      sectionIds: [section.id],
      excludeUserId: user.userId,
      title: `Class Update: ${created.title}`,
      body: created.content,
      category: NotificationCategory.CLASS_UPDATE,
      priority: PriorityLevel.NORMAL,
      referenceType: 'CLASS_UPDATE',
      referenceId: created.id,
    });

    return created;
  }

  async update(id: string, dto: UpdateClassUpdateDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.classUpdate.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Class update not found.');
    if (user.role === RoleCode.TEACHER && existing.teacherId !== user.staffId) {
      throw new ForbiddenException('Teachers may only edit class updates they created.');
    }

    const nextSectionId = dto.sectionId ?? existing.sectionId;
    const section = await assertSectionAccess(this.prisma, user, nextSectionId);
    await this.assertAssignedClassTeacher(section.id, user);

    return this.prisma.classUpdate.update({
      where: { id },
      data: {
        ...(dto.sectionId !== undefined ? { sectionId: section.id, academicYearId: section.academicYearId } : {}),
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.content !== undefined ? { content: dto.content.trim() } : {}),
        ...(dto.attachmentFileId !== undefined ? { attachmentFileId: dto.attachmentFileId } : {}),
      },
      include: {
        section: { include: { schoolClass: true } },
        teacher: { include: { user: { select: { id: true, fullName: true } } } },
        attachmentFile: { select: { id: true, originalName: true, mimeType: true, publicUrl: true } },
      },
    });
  }

  async remove(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.classUpdate.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Class update not found.');
    if (user.role === RoleCode.TEACHER && existing.teacherId !== user.staffId) {
      throw new ForbiddenException('Teachers may only delete class updates they created.');
    }
    await this.assertAssignedClassTeacher(existing.sectionId, user);
    await this.prisma.classUpdate.delete({ where: { id } });
    return { deleted: true, id };
  }
}
