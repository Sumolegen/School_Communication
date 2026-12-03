import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { getStudentOrParentSectionIds, resolveEffectiveSchoolId } from '@shared/utils';

@Injectable()
export class ClassPerformanceService {
  constructor(private readonly prisma: PrismaService) {}

  async getAnalytics(user: AuthUser, examTermId?: string) {
    const schoolId = resolveEffectiveSchoolId(user);

    let allowedSections: string[] | null = null;
    if (
      user.role === RoleCode.TEACHER ||
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.SECRETARY
    ) {
      if (user.assignedSectionIds.length === 0) return [];
      allowedSections = user.assignedSectionIds;
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      allowedSections = await withDbConnectionRetry(() => getStudentOrParentSectionIds(this.prisma, user));
      if (allowedSections.length === 0) return [];
    }

    const termClause = examTermId ? Prisma.sql`AND a.exam_term_id = ${examTermId}` : Prisma.empty;
    const sectionClause = allowedSections
      ? Prisma.sql`AND a.section_id IN (${Prisma.join(allowedSections)})`
      : Prisma.empty;

    return withDbConnectionRetry(() =>
      this.prisma.$queryRaw<
        Array<{
          sectionId: string;
          className: string;
          assessmentsEvaluated: number;
          averagePercentage: number;
          passRate: number;
        }>
      >(Prisma.sql`
        SELECT
          sec.id AS "sectionId",
          (sc.name || ' - ' || sec.name) AS "className",
          COUNT(*)::int AS "assessmentsEvaluated",
          ROUND(AVG(em.percentage)::numeric, 1)::float AS "averagePercentage",
          ROUND((SUM(CASE WHEN em.is_passed THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 1)::float AS "passRate"
        FROM exam_marks em
        INNER JOIN assessments a ON a.id = em.assessment_id
        INNER JOIN sections sec ON sec.id = a.section_id
        INNER JOIN school_classes sc ON sc.id = sec.class_id
        INNER JOIN student_profiles stu ON stu.id = em.student_id
        WHERE em.school_id = ${schoolId}
          AND stu.is_active = true
          ${termClause}
          ${sectionClause}
        GROUP BY sec.id, sc.name, sec.name, sc.display_order
        ORDER BY sc.display_order ASC, sec.name ASC
      `),
    );
  }
}
