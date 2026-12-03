import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { assertSectionAccess, getStudentOrParentSectionIds, resolveEffectiveSchoolId } from '@shared/utils';

@Injectable()
export class SubjectPerformanceService {
  constructor(private readonly prisma: PrismaService) {}

  async getAnalytics(user: AuthUser, sectionId?: string) {
    const schoolId = resolveEffectiveSchoolId(user);
    if (sectionId) {
      await withDbConnectionRetry(() => assertSectionAccess(this.prisma, user, sectionId));
    }

    let sectionIdsFilter: string[] | null = null;
    let studentIdsFilter: string[] | null = null;

    if (sectionId) {
      sectionIdsFilter = [sectionId];
    } else if (
      user.role === RoleCode.TEACHER ||
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.SECRETARY
    ) {
      if (user.assignedSectionIds.length === 0) return [];
      sectionIdsFilter = user.assignedSectionIds;
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      const allowed = await withDbConnectionRetry(() => getStudentOrParentSectionIds(this.prisma, user));
      if (allowed.length === 0 || user.linkedStudentIds.length === 0) return [];
      sectionIdsFilter = allowed;
      studentIdsFilter = user.linkedStudentIds;
    }

    if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      if (user.linkedStudentIds.length === 0) return [];
      studentIdsFilter = user.linkedStudentIds;
    }

    const sectionClause = sectionIdsFilter
      ? Prisma.sql`AND a.section_id IN (${Prisma.join(sectionIdsFilter)})`
      : Prisma.empty;
    const studentClause = studentIdsFilter
      ? Prisma.sql`AND em.student_id IN (${Prisma.join(studentIdsFilter)})`
      : Prisma.empty;

    return withDbConnectionRetry(() =>
      this.prisma.$queryRaw<
        Array<{
          subjectId: string;
          subjectName: string;
          entriesCount: number;
          averagePercentage: number;
          passRate: number;
          highestPercentage: number;
        }>
      >(Prisma.sql`
        SELECT
          sub.id AS "subjectId",
          sub.name AS "subjectName",
          COUNT(*)::int AS "entriesCount",
          ROUND(AVG(em.percentage)::numeric, 1)::float AS "averagePercentage",
          ROUND((SUM(CASE WHEN em.is_passed THEN 1 ELSE 0 END)::numeric / NULLIF(COUNT(*), 0)) * 100, 1)::float AS "passRate",
          MAX(em.percentage)::float AS "highestPercentage"
        FROM exam_marks em
        INNER JOIN assessments a ON a.id = em.assessment_id
        INNER JOIN subjects sub ON sub.id = a.subject_id
        INNER JOIN student_profiles stu ON stu.id = em.student_id
        WHERE em.school_id = ${schoolId}
          AND a.school_id = ${schoolId}
          AND stu.is_active = true
          ${sectionClause}
          ${studentClause}
        GROUP BY sub.id, sub.name
        ORDER BY sub.name ASC
      `),
    );
  }
}
