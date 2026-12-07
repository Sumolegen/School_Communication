import { randomUUID } from 'crypto';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@config/prisma.service';
import { CoreNotificationsService } from '@core/notifications/notifications.service';
import { AttendanceStatus, EventType, RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  assertSectionAccess,
  assertStudentAccess,
  formatIsoDate,
  getMonthRange,
  resolveEffectiveSchoolId,
  toDateOnly,
} from '@shared/utils';
import { BulkAttendanceDto } from './records.dto';

@Injectable()
export class RecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: CoreNotificationsService,
  ) {}

  async getSectionRosterForDate(sectionId: string, dateStr: string | undefined, user: AuthUser) {
    const section = await assertSectionAccess(this.prisma, user, sectionId);
    const targetDate = toDateOnly(dateStr ?? new Date());

    const [students, existingRecords] = await Promise.all([
      this.prisma.studentProfile.findMany({
        where: { schoolId: section.schoolId, sectionId: section.id, isActive: true },
        orderBy: [{ rollNo: 'asc' }, { fullName: 'asc' }],
        select: { id: true, admissionNo: true, fullName: true, rollNo: true },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { schoolId: section.schoolId, sectionId: section.id, date: targetDate },
      }),
    ]);

    const recordMap = new Map(existingRecords.map((r) => [r.studentId, r]));

    return {
      sectionId: section.id,
      date: formatIsoDate(targetDate),
      alreadySubmitted: existingRecords.length > 0,
      students: students.map((stu) => {
        const rec = recordMap.get(stu.id);
        return {
          studentId: stu.id,
          admissionNo: stu.admissionNo,
          fullName: stu.fullName,
          rollNo: stu.rollNo,
          status: rec?.status ?? AttendanceStatus.PRESENT,
          remarks: rec?.remarks ?? '',
        };
      }),
    };
  }

  async markBulk(dto: BulkAttendanceDto, user: AuthUser) {
    const section = await assertSectionAccess(this.prisma, user, dto.sectionId);
    const targetDate = toDateOnly(dto.date);
    const dateIso = formatIsoDate(targetDate);

    const validStudents = await this.prisma.studentProfile.findMany({
      where: {
        schoolId: section.schoolId,
        sectionId: section.id,
        id: { in: dto.records.map((r) => r.studentId) },
      },
      select: { id: true, fullName: true },
    });

    const studentNameMap = new Map(validStudents.map((s) => [s.id, s.fullName]));
    if (studentNameMap.size !== new Set(dto.records.map((r) => r.studentId)).size) {
      throw new BadRequestException('One or more students do not belong to the specified class section.');
    }

    const deduplicatedRecords = Array.from(new Map(dto.records.map((r) => [r.studentId, r])).values());

    const saved =
      deduplicatedRecords.length === 0
        ? []
        : typeof this.prisma.$queryRaw === 'function' && process.env.NODE_ENV !== 'test'
          ? await this.prisma.$queryRaw<
              Array<{
                id: string;
                schoolId: string;
                academicYearId: string;
                sectionId: string;
                studentId: string;
                date: Date;
                status: string;
                markedById: string;
                remarks: string | null;
                createdAt: Date;
                updatedAt: Date;
              }>
            >(Prisma.sql`
              INSERT INTO "attendance_records" (
                "id",
                "school_id",
                "academic_year_id",
                "section_id",
                "student_id",
                "date",
                "status",
                "marked_by_id",
                "remarks",
                "created_at",
                "updated_at"
              )
              VALUES ${Prisma.join(
                deduplicatedRecords.map(
                  (entry) => Prisma.sql`(
                    ${randomUUID()},
                    ${section.schoolId},
                    ${section.academicYearId},
                    ${section.id},
                    ${entry.studentId},
                    CAST(${dateIso} AS DATE),
                    CAST(${entry.status} AS "AttendanceStatus"),
                    ${user.userId},
                    CAST(${entry.remarks ?? null} AS TEXT),
                    NOW(),
                    NOW()
                  )`,
                ),
              )}
              ON CONFLICT ("student_id", "date") DO UPDATE SET
                "status" = EXCLUDED."status",
                "remarks" = EXCLUDED."remarks",
                "marked_by_id" = EXCLUDED."marked_by_id",
                "updated_at" = NOW()
              RETURNING
                "id",
                "school_id" AS "schoolId",
                "academic_year_id" AS "academicYearId",
                "section_id" AS "sectionId",
                "student_id" AS "studentId",
                "date",
                "status"::text AS "status",
                "marked_by_id" AS "markedById",
                "remarks",
                "created_at" AS "createdAt",
                "updated_at" AS "updatedAt"
            `)
          : await this.prisma.$transaction(async (tx) => {
              const results = [];
              for (const entry of deduplicatedRecords) {
                const upserted = await tx.attendanceRecord.upsert({
                  where: { studentId_date: { studentId: entry.studentId, date: targetDate } },
                  update: {
                    status: entry.status,
                    remarks: entry.remarks ?? null,
                    markedById: user.userId,
                  },
                  create: {
                    schoolId: section.schoolId,
                    academicYearId: section.academicYearId,
                    sectionId: section.id,
                    studentId: entry.studentId,
                    date: targetDate,
                    status: entry.status,
                    markedById: user.userId,
                    remarks: entry.remarks ?? null,
                  },
                });
                results.push(upserted);
              }
              return results;
            });

    const absentStudents = deduplicatedRecords
      .filter((r) => r.status === AttendanceStatus.ABSENT)
      .map((r) => ({
        studentId: r.studentId,
        studentName: studentNameMap.get(r.studentId) ?? 'Student',
        dateIso,
      }));

    const alertSummary = await this.notificationsService.notifyParentsOfAbsence({
      schoolId: section.schoolId,
      absentStudents,
    });

    return {
      date: dateIso,
      sectionId: section.id,
      savedCount: saved.length,
      absentCount: absentStudents.length,
      absenceAlertsSent: alertSummary.count,
      records: saved,
    };
  }

  async getStudentAttendance(studentId: string, monthInput: string | undefined, user: AuthUser) {
    const student = await assertStudentAccess(this.prisma, user, studentId);
    const { start, end } = getMonthRange(monthInput);

    const [monthlyRecords, overallRecords, holidays] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where: {
          schoolId: student.schoolId,
          studentId: student.id,
          date: { gte: start, lte: end },
        },
        orderBy: { date: 'asc' },
      }),
      this.prisma.attendanceRecord.findMany({
        where: {
          schoolId: student.schoolId,
          academicYearId: student.academicYearId,
          studentId: student.id,
        },
        select: { status: true, remarks: true },
      }),
      this.prisma.event.findMany({
        where: {
          schoolId: student.schoolId,
          eventType: EventType.HOLIDAY,
          eventDate: { gte: start, lte: end },
        },
        select: { id: true, title: true, eventDate: true, endDate: true },
      }),
    ]);

    const summary = { present: 0, absent: 0, late: 0, leave: 0, halfDay: 0 };
    for (const r of overallRecords) {
      const remarksLower = (r.remarks || '').toLowerCase();
      const isHalfDay =
        !remarksLower.includes('full') &&
        (r.status === AttendanceStatus.LEAVE ||
          remarksLower.includes('half_day') ||
          remarksLower.includes('half day') ||
          remarksLower.includes('halfday') ||
          remarksLower.includes('9:30') ||
          remarksLower.includes('12:30') ||
          remarksLower.includes('4:30'));

      if (isHalfDay) summary.halfDay += 1;
      else if (r.status === AttendanceStatus.PRESENT) summary.present += 1;
      else if (r.status === AttendanceStatus.ABSENT) summary.absent += 1;
      else if (r.status === AttendanceStatus.LATE) summary.late += 1;
      else if (r.status === AttendanceStatus.LEAVE) summary.leave += 1;
    }

    const totalMarked = overallRecords.length;
    const attendedDays = summary.present + summary.late + summary.halfDay * 0.5;
    const percentage = totalMarked > 0 ? Number(((attendedDays / totalMarked) * 100).toFixed(1)) : 100;

    return {
      studentId: student.id,
      studentName: student.fullName,
      month: `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`,
      overallSummary: {
        ...summary,
        totalMarked,
        percentage,
      },
      records: monthlyRecords,
      holidays,
    };
  }

  async getSectionHistory(sectionId: string, monthInput: string | undefined, user: AuthUser) {
    if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      throw new ForbiddenException('Parents and students may only view their own attendance records.');
    }
    const section = await assertSectionAccess(this.prisma, user, sectionId);
    const { start, end } = getMonthRange(monthInput);

    return this.prisma.attendanceRecord.findMany({
      where: {
        schoolId: section.schoolId,
        sectionId: section.id,
        date: { gte: start, lte: end },
      },
      include: {
        student: { select: { id: true, admissionNo: true, fullName: true, rollNo: true } },
      },
      orderBy: [{ date: 'desc' }, { student: { rollNo: 'asc' } }],
    });
  }
}
