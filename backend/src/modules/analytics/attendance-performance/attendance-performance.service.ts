import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { AttendanceStatus, RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { getMonthRange, resolveEffectiveSchoolId } from '@shared/utils';

@Injectable()
export class AttendancePerformanceService {
  constructor(private readonly prisma: PrismaService) {}

  async getAnalytics(user: AuthUser, month?: string) {
    const schoolId = resolveEffectiveSchoolId(user);
    const { start, end } = getMonthRange(month);
    const monthLabel = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;

    let roleClause = Prisma.empty;
    if (
      user.role === RoleCode.TEACHER ||
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.SECRETARY
    ) {
      if (user.assignedSectionIds.length === 0) {
        return { month: monthLabel, bySection: [], dailyTrend: [] };
      }
      roleClause = Prisma.sql`AND ar.section_id IN (${Prisma.join(user.assignedSectionIds)})`;
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      if (user.linkedStudentIds.length === 0) {
        return { month: monthLabel, bySection: [], dailyTrend: [] };
      }
      roleClause = Prisma.sql`AND ar.student_id IN (${Prisma.join(user.linkedStudentIds)})`;
    }

    const startIso = start.toISOString().split('T')[0];
    const endIso = end.toISOString().split('T')[0];

    const records = await withDbConnectionRetry(() =>
      this.prisma.$queryRaw<
        Array<{
          studentId: string;
          sectionId: string;
          className: string;
          dateKey: string;
          status: AttendanceStatus;
        }>
      >(Prisma.sql`
        SELECT DISTINCT ON (ar.student_id, ar.date)
          ar.student_id AS "studentId",
          ar.section_id AS "sectionId",
          (sc.name || ' - ' || sec.name) AS "className",
          TO_CHAR(ar.date, 'YYYY-MM-DD') AS "dateKey",
          ar.status::text AS "status"
        FROM attendance_records ar
        INNER JOIN student_profiles stu ON stu.id = ar.student_id
        INNER JOIN sections sec ON sec.id = ar.section_id
        INNER JOIN school_classes sc ON sc.id = sec.class_id
        WHERE ar.school_id = ${schoolId}
          AND ar.date >= ${startIso}::date
          AND ar.date <= ${endIso}::date
          AND stu.is_active = true
          ${roleClause}
        ORDER BY ar.student_id, ar.date ASC, ar.updated_at DESC
      `),
    );

    records.sort((a, b) => a.dateKey.localeCompare(b.dateKey));

    const sectionStats = new Map<
      string,
      { sectionId: string; className: string; present: number; absent: number; late: number; leave: number; total: number }
    >();
    const dailyStats = new Map<string, { date: string; present: number; absent: number; late: number; leave: number }>();

    for (const r of records) {
      const secBucket = sectionStats.get(r.sectionId) ?? {
        sectionId: r.sectionId,
        className: r.className,
        present: 0,
        absent: 0,
        late: 0,
        leave: 0,
        total: 0,
      };
      secBucket.total += 1;
      if (r.status === AttendanceStatus.PRESENT) secBucket.present += 1;
      else if (r.status === AttendanceStatus.ABSENT) secBucket.absent += 1;
      else if (r.status === AttendanceStatus.LATE) secBucket.late += 1;
      else if (r.status === AttendanceStatus.LEAVE) secBucket.leave += 1;
      sectionStats.set(r.sectionId, secBucket);

      const dayBucket = dailyStats.get(r.dateKey) ?? { date: r.dateKey, present: 0, absent: 0, late: 0, leave: 0 };
      if (r.status === AttendanceStatus.PRESENT) dayBucket.present += 1;
      else if (r.status === AttendanceStatus.ABSENT) dayBucket.absent += 1;
      else if (r.status === AttendanceStatus.LATE) dayBucket.late += 1;
      else if (r.status === AttendanceStatus.LEAVE) dayBucket.leave += 1;
      dailyStats.set(r.dateKey, dayBucket);
    }

    return {
      month: monthLabel,
      bySection: Array.from(sectionStats.values()).map((s) => ({
        ...s,
        attendanceRate: s.total > 0 ? Number((((s.present + s.late) / s.total) * 100).toFixed(1)) : 100,
      })),
      dailyTrend: Array.from(dailyStats.values()),
    };
  }
}
