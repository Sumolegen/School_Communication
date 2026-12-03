import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { AuthUser } from '@shared/interfaces';
import { assertStudentAccess, calculatePercentage } from '@shared/utils';

@Injectable()
export class StudentPerformanceService {
  constructor(private readonly prisma: PrismaService) {}

  async getAnalytics(studentIdParam: string | undefined, user: AuthUser) {
    const studentId = studentIdParam ?? user.linkedStudentIds[0];
    if (!studentId) throw new BadRequestException('studentId is required.');

    const student = await withDbConnectionRetry(() => assertStudentAccess(this.prisma, user, studentId));

    const marks = await withDbConnectionRetry(() =>
      this.prisma.$queryRaw<
        Array<{
          marksObtained: number;
          maxMarks: number;
          subjectName: string;
          termName: string;
        }>
      >(Prisma.sql`
        SELECT
          em.marks_obtained::float AS "marksObtained",
          a.max_marks::float AS "maxMarks",
          sub.name AS "subjectName",
          et.name AS "termName"
        FROM exam_marks em
        INNER JOIN assessments a ON a.id = em.assessment_id
        INNER JOIN subjects sub ON sub.id = a.subject_id
        INNER JOIN exam_terms et ON et.id = a.exam_term_id
        WHERE em.school_id = ${student.schoolId}
          AND em.student_id = ${student.id}
        ORDER BY a.exam_date ASC
      `),
    );

    const subjectAveragesMap = new Map<string, { subjectName: string; obtained: number; max: number; count: number }>();
    const termTrendsMap = new Map<string, { termName: string; obtained: number; max: number }>();

    for (const m of marks) {
      const sBucket = subjectAveragesMap.get(m.subjectName) ?? {
        subjectName: m.subjectName,
        obtained: 0,
        max: 0,
        count: 0,
      };
      sBucket.obtained += Number(m.marksObtained);
      sBucket.max += Number(m.maxMarks);
      sBucket.count += 1;
      subjectAveragesMap.set(m.subjectName, sBucket);

      const tBucket = termTrendsMap.get(m.termName) ?? { termName: m.termName, obtained: 0, max: 0 };
      tBucket.obtained += Number(m.marksObtained);
      tBucket.max += Number(m.maxMarks);
      termTrendsMap.set(m.termName, tBucket);
    }

    return {
      studentId: student.id,
      studentName: student.fullName,
      subjectBreakdown: Array.from(subjectAveragesMap.values()).map((s) => ({
        subjectName: s.subjectName,
        assessmentsCount: s.count,
        averagePercentage: calculatePercentage(s.obtained, s.max),
      })),
      termTrend: Array.from(termTrendsMap.values()).map((t) => ({
        termName: t.termName,
        percentage: calculatePercentage(t.obtained, t.max),
      })),
    };
  }
}
