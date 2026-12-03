import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { assertSectionAccess, getStudentOrParentSectionIds, resolveEffectiveSchoolId } from '@shared/utils';
import { BulkUpsertTimetableDto, CreateTimetableEntryDto } from './schedules.dto';

@Injectable()
export class SchedulesService {
  constructor(private readonly prisma: PrismaService) {}

  async getSchedule(user: AuthUser, sectionId?: string, teacherStaffId?: string, scope?: string) {
    const schoolId = resolveEffectiveSchoolId(user);
    const where: Record<string, unknown> = { schoolId };

    if (user.role === RoleCode.TEACHER) {
      if (teacherStaffId && teacherStaffId !== user.staffId) {
        throw new ForbiddenException('Teachers can only view their own teaching timetable.');
      }
      if (scope === 'MY_SCHEDULE') {
        where.teacherStaffId = user.staffId ?? '__none__';
      } else if (sectionId) {
        await assertSectionAccess(this.prisma, user, sectionId);
        where.sectionId = sectionId;
      } else {
        where.sectionId = { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] };
      }
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      if (sectionId) {
        await assertSectionAccess(this.prisma, user, sectionId);
        where.sectionId = sectionId;
      } else {
        const allowedSections = await getStudentOrParentSectionIds(this.prisma, user);
        where.sectionId = { in: allowedSections.length ? allowedSections : ['__none__'] };
      }
    } else if (user.role === RoleCode.VICE_PRINCIPAL || user.role === RoleCode.SECRETARY) {
      if (sectionId) {
        await assertSectionAccess(this.prisma, user, sectionId);
        where.sectionId = sectionId;
      } else {
        where.sectionId = { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] };
      }
      if (teacherStaffId) {
        where.teacherStaffId = teacherStaffId;
      }
    } else {
      if (sectionId) {
        await assertSectionAccess(this.prisma, user, sectionId);
        where.sectionId = sectionId;
      }
      if (teacherStaffId) {
        where.teacherStaffId = teacherStaffId;
      }
    }

    return this.prisma.timetableEntry.findMany({
      where,
      include: {
        section: { include: { schoolClass: true } },
        subject: true,
        teacher: {
          include: { user: { select: { id: true, fullName: true } } },
        },
      },
      orderBy: [{ dayOfWeek: 'asc' }, { periodNo: 'asc' }],
    });
  }

  async createOrUpsertEntry(dto: CreateTimetableEntryDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const section = await assertSectionAccess(this.prisma, user, dto.sectionId);

    const [subject, teacher] = await Promise.all([
      this.prisma.subject.findFirst({ where: { id: dto.subjectId, schoolId } }),
      this.prisma.staffProfile.findFirst({ where: { id: dto.teacherStaffId, schoolId } }),
    ]);

    if (!subject) throw new BadRequestException('Subject not found in this school.');
    if (!teacher) throw new BadRequestException('Teacher not found in this school.');

    const academicYearId = dto.academicYearId ?? section.academicYearId;

    return this.prisma.timetableEntry.upsert({
      where: {
        academicYearId_sectionId_dayOfWeek_periodNo: {
          academicYearId,
          sectionId: section.id,
          dayOfWeek: dto.dayOfWeek,
          periodNo: dto.periodNo,
        },
      },
      update: {
        startTime: dto.startTime,
        endTime: dto.endTime,
        subjectId: subject.id,
        teacherStaffId: teacher.id,
      },
      create: {
        schoolId,
        academicYearId,
        sectionId: section.id,
        dayOfWeek: dto.dayOfWeek,
        periodNo: dto.periodNo,
        startTime: dto.startTime,
        endTime: dto.endTime,
        subjectId: subject.id,
        teacherStaffId: teacher.id,
      },
      include: {
        subject: true,
        teacher: { include: { user: { select: { id: true, fullName: true } } } },
      },
    });
  }

  async bulkUpsert(dto: BulkUpsertTimetableDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const section = await assertSectionAccess(this.prisma, user, dto.sectionId);

    const academicYearId = dto.academicYearId ?? section.academicYearId;

    return this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const item of dto.entries) {
        const saved = await tx.timetableEntry.upsert({
          where: {
            academicYearId_sectionId_dayOfWeek_periodNo: {
              academicYearId,
              sectionId: section.id,
              dayOfWeek: item.dayOfWeek,
              periodNo: item.periodNo,
            },
          },
          update: {
            startTime: item.startTime,
            endTime: item.endTime,
            subjectId: item.subjectId,
            teacherStaffId: item.teacherStaffId,
          },
          create: {
            schoolId,
            academicYearId,
            sectionId: section.id,
            dayOfWeek: item.dayOfWeek,
            periodNo: item.periodNo,
            startTime: item.startTime,
            endTime: item.endTime,
            subjectId: item.subjectId,
            teacherStaffId: item.teacherStaffId,
          },
        });
        results.push(saved);
      }
      return results;
    });
  }

  async remove(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.timetableEntry.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Timetable entry not found.');
    await assertSectionAccess(this.prisma, user, existing.sectionId);
    await this.prisma.timetableEntry.delete({ where: { id } });
    return { deleted: true, id };
  }
}
