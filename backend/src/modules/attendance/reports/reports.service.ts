import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { AttendanceStatus, RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { assertSectionAccess, getMonthRange, resolveEffectiveSchoolId, toDateOnly } from '@shared/utils';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getAttendanceReport(user: AuthUser, sectionId?: string, month?: string, date?: string) {
    const schoolId = resolveEffectiveSchoolId(user);

    let dateFilter: Record<string, unknown>;
    let reportPeriodLabel: string;

    if (date) {
      const targetDate = toDateOnly(date);
      dateFilter = { equals: targetDate };
      reportPeriodLabel = date;
    } else {
      const { start, end } = getMonthRange(month);
      dateFilter = { gte: start, lte: end };
      reportPeriodLabel = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
    }

    if (sectionId) {
      if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
        throw new ForbiddenException('Parents and students cannot view class-wide attendance reports.');
      }
      await assertSectionAccess(this.prisma, user, sectionId);
    }

    const where: Record<string, unknown> = {
      schoolId,
      date: dateFilter,
      student: { isActive: true },
      ...(sectionId ? { sectionId } : {}),
    };

    if (
      !sectionId &&
      (user.role === RoleCode.TEACHER ||
        user.role === RoleCode.VICE_PRINCIPAL ||
        user.role === RoleCode.SECRETARY)
    ) {
      where.sectionId = { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] };
    } else if (!sectionId && (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT)) {
      where.studentId = { in: user.linkedStudentIds.length ? user.linkedStudentIds : ['__none__'] };
    }

    const records = await this.prisma.attendanceRecord.findMany({
      where,
      include: {
        student: { select: { id: true, fullName: true, admissionNo: true, rollNo: true } },
        section: { include: { schoolClass: true } },
      },
      orderBy: [{ date: 'asc' }, { updatedAt: 'asc' }],
    });

    // Ensure strictly one record per student per calendar day (keep latest updated record if duplicates exist)
    const dailyStudentMap = new Map<string, (typeof records)[0]>();
    for (const r of records) {
      const dateStr = r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date).slice(0, 10);
      const key = `${r.studentId}_${dateStr}`;
      const prev = dailyStudentMap.get(key);
      if (!prev || (r.updatedAt && prev.updatedAt && r.updatedAt >= prev.updatedAt)) {
        dailyStudentMap.set(key, r);
      }
    }
    const deduplicatedRecords = Array.from(dailyStudentMap.values());

    const totals = { present: 0, absent: 0, late: 0, leave: 0, halfDay: 0, total: deduplicatedRecords.length };
    const byStudentMap = new Map<
      string,
      {
        studentId: string;
        fullName: string;
        admissionNo: string;
        sectionName: string;
        present: number;
        absent: number;
        late: number;
        leave: number;
        halfDay: number;
        total: number;
        absentDates: string[];
        halfDayDates: string[];
      }
    >();

    for (const r of deduplicatedRecords) {
      const dateStr = r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date).slice(0, 10);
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

      if (isHalfDay) totals.halfDay += 1;
      else if (r.status === AttendanceStatus.PRESENT) totals.present += 1;
      else if (r.status === AttendanceStatus.ABSENT) totals.absent += 1;
      else if (r.status === AttendanceStatus.LATE) totals.late += 1;
      else if (r.status === AttendanceStatus.LEAVE) totals.leave += 1;

      const existing = byStudentMap.get(r.studentId) ?? {
        studentId: r.studentId,
        fullName: r.student.fullName,
        admissionNo: r.student.admissionNo,
        sectionName: `${r.section.schoolClass.name} - ${r.section.name}`,
        present: 0,
        absent: 0,
        late: 0,
        leave: 0,
        halfDay: 0,
        total: 0,
        absentDates: [],
        halfDayDates: [],
      };
      existing.total += 1;
      if (isHalfDay) {
        existing.halfDay += 1;
        existing.halfDayDates.push(dateStr);
      } else if (r.status === AttendanceStatus.PRESENT) {
        existing.present += 1;
      } else if (r.status === AttendanceStatus.ABSENT) {
        existing.absent += 1;
        existing.absentDates.push(dateStr);
      } else if (r.status === AttendanceStatus.LATE) {
        existing.late += 1;
      } else if (r.status === AttendanceStatus.LEAVE) {
        existing.leave += 1;
      }
      byStudentMap.set(r.studentId, existing);
    }

    const overallAttended = totals.present + totals.late + totals.halfDay * 0.5;
    const overallPercentage =
      totals.total > 0 ? Number(((overallAttended / totals.total) * 100).toFixed(1)) : 100;

    return {
      month: reportPeriodLabel,
      date: date || undefined,
      overallPercentage,
      totals,
      students: Array.from(byStudentMap.values()).map((s) => {
        const studentAttended = s.present + s.late + s.halfDay * 0.5;
        return {
          ...s,
          percentage: s.total > 0 ? Number(((studentAttended / s.total) * 100).toFixed(1)) : 100,
        };
      }),
    };
  }
}
