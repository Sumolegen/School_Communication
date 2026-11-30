import { Injectable } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { AttendanceStatus, RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { assertSectionAccess, getMonthRange, resolveEffectiveSchoolId } from '@shared/utils';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getAttendanceReport(user: AuthUser, sectionId?: string, month?: string) {
    const schoolId = resolveEffectiveSchoolId(user);
    const { start, end } = getMonthRange(month);

    if (sectionId) {
      await assertSectionAccess(this.prisma, user, sectionId);
    }

    const where: Record<string, unknown> = {
      schoolId,
      date: { gte: start, lte: end },
      ...(sectionId ? { sectionId } : {}),
    };

    if (!sectionId && user.role === RoleCode.TEACHER) {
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
      orderBy: { date: 'asc' },
    });

    const totals = { present: 0, absent: 0, late: 0, leave: 0, halfDay: 0, total: records.length };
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
      }
    >();

    for (const r of records) {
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
      };
      existing.total += 1;
      if (isHalfDay) existing.halfDay += 1;
      else if (r.status === AttendanceStatus.PRESENT) existing.present += 1;
      else if (r.status === AttendanceStatus.ABSENT) existing.absent += 1;
      else if (r.status === AttendanceStatus.LATE) existing.late += 1;
      else if (r.status === AttendanceStatus.LEAVE) existing.leave += 1;
      byStudentMap.set(r.studentId, existing);
    }

    const overallAttended = totals.present + totals.late + totals.halfDay * 0.5;
    const overallPercentage =
      totals.total > 0 ? Number(((overallAttended / totals.total) * 100).toFixed(1)) : 100;

    return {
      month: `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`,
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
