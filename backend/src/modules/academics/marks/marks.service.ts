import { randomUUID } from 'crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@config/prisma.service';
import { CoreNotificationsService } from '@core/notifications/notifications.service';
import { NotificationCategory, PriorityLevel, RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  assertSectionAccess,
  assertStudentAccess,
  calculatePercentage,
  resolveEffectiveSchoolId,
  resolveGrade,
} from '@shared/utils';
import { BulkEnterMarksDto, SaveStudentMarksMatrixDto } from './marks.dto';

@Injectable()
export class MarksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: CoreNotificationsService,
  ) { }

  async listMarks(
    user: AuthUser,
    params: { studentId?: string; termId?: string; assessmentId?: string; sectionId?: string },
  ) {
    const schoolId = resolveEffectiveSchoolId(user);
    const isScopedStaff =
      user.role === RoleCode.TEACHER ||
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.SECRETARY;
    const scopedSections = user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'];

    const where: Record<string, unknown> = {
      schoolId,
      student: {
        isActive: true,
        ...(isScopedStaff && !params.studentId ? { sectionId: { in: scopedSections } } : {}),
      },
    };

    if (params.studentId) {
      await assertStudentAccess(this.prisma, user, params.studentId);
      where.studentId = params.studentId;
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      const defaultStu = user.linkedStudentIds[0];
      if (!defaultStu) return [];
      where.studentId = defaultStu;
    }

    if (params.sectionId) {
      await assertSectionAccess(this.prisma, user, params.sectionId);
    }

    const assessmentFilter: Record<string, unknown> = {};
    if (params.assessmentId) {
      assessmentFilter.id = params.assessmentId;
    } else if (params.termId) {
      assessmentFilter.examTermId = params.termId;
    }

    if (params.sectionId) {
      assessmentFilter.sectionId = params.sectionId;
    } else if (isScopedStaff && !params.studentId) {
      assessmentFilter.sectionId = { in: scopedSections };
    }

    if (Object.keys(assessmentFilter).length > 0) {
      where.assessment = assessmentFilter;
    }

    return this.prisma.examMark.findMany({
      where,
      include: {
        student: { select: { id: true, admissionNo: true, fullName: true, rollNo: true } },
        assessment: {
          include: {
            subject: true,
            examTerm: true,
            section: { include: { schoolClass: true } },
          },
        },
      },
      orderBy: [{ assessment: { examDate: 'desc' } }, { student: { rollNo: 'asc' } }],
    });
  }

  async bulkEnterMarks(dto: BulkEnterMarksDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const assessment = await this.prisma.assessment.findFirst({
      where: { id: dto.assessmentId, schoolId },
      include: { subject: true, examTerm: true },
    });
    if (!assessment) throw new NotFoundException('Assessment not found in this school.');

    await assertSectionAccess(this.prisma, user, assessment.sectionId, assessment.subjectId);

    const [students, gradeScales] = await Promise.all([
      this.prisma.studentProfile.findMany({
        where: {
          schoolId,
          sectionId: assessment.sectionId,
          id: { in: dto.entries.map((e) => e.studentId) },
        },
        include: { parentLinks: { select: { parentUserId: true } } },
      }),
      this.prisma.gradeScale.findMany({ where: { schoolId } }),
    ]);

    const studentMap = new Map(students.map((s) => [s.id, s]));
    if (studentMap.size !== new Set(dto.entries.map((e) => e.studentId)).size) {
      throw new BadRequestException('All students must belong to the assessment class section.');
    }

    for (const entry of dto.entries) {
      if (entry.marksObtained > assessment.maxMarks) {
        throw new BadRequestException(
          `Marks obtained (${entry.marksObtained}) cannot exceed maxMarks (${assessment.maxMarks}).`,
        );
      }
    }

    const uniqueEntries = Array.from(new Map(dto.entries.map((e) => [e.studentId, e])).values());

    const rowsToUpsert = uniqueEntries.map((entry) => {
      const percentage = calculatePercentage(entry.marksObtained, assessment.maxMarks);
      const grade = resolveGrade(percentage, gradeScales);
      const isPassed = entry.marksObtained >= assessment.passMarks;
      return {
        schoolId,
        assessmentId: assessment.id,
        studentId: entry.studentId,
        marksObtained: entry.marksObtained,
        percentage,
        grade,
        isPassed,
        remarks: entry.remarks ?? null,
        enteredById: user.userId,
      };
    });

    const saved =
      rowsToUpsert.length === 0
        ? []
        : typeof this.prisma.$queryRaw === 'function' && process.env.NODE_ENV !== 'test'
          ? await this.upsertExamMarksBulk(rowsToUpsert)
          : await this.prisma.$transaction(async (tx) => {
              const results = [];
              for (const row of rowsToUpsert) {
                const mark = await tx.examMark.upsert({
                  where: {
                    assessmentId_studentId: {
                      assessmentId: row.assessmentId,
                      studentId: row.studentId,
                    },
                  },
                  update: {
                    marksObtained: row.marksObtained,
                    percentage: row.percentage,
                    grade: row.grade,
                    isPassed: row.isPassed,
                    remarks: row.remarks,
                    enteredById: row.enteredById,
                  },
                  create: row,
                });
                results.push(mark);
              }
              return results;
            });

    // Notify parents & students of published marks
    await Promise.all(
      students
        .map((stu) => {
          const recipients = [
            ...(stu.userId ? [stu.userId] : []),
            ...stu.parentLinks.map((p) => p.parentUserId),
          ];
          if (recipients.length === 0) return null;
          return this.notificationsService.dispatchToUsers({
            schoolId,
            recipientUserIds: recipients,
            studentId: stu.id,
            title: `Marks Published: ${assessment.subject.name}`,
            body: `${assessment.examTerm.name} results for ${stu.fullName} are now available.`,
            category: NotificationCategory.MARKS,
            priority: PriorityLevel.NORMAL,
            referenceType: 'ASSESSMENT',
            referenceId: assessment.id,
          });
        })
        .filter((p): p is Promise<{ count: number }> => p !== null),
    );

    return { savedCount: saved.length, marks: saved };
  }

  async saveStudentMarksMatrix(dto: SaveStudentMarksMatrixDto, user: AuthUser) {
    if (dto.entries.length === 0) {
      throw new BadRequestException('Enter marks for at least one subject.');
    }

    const schoolId = resolveEffectiveSchoolId(user);
    const student = await this.prisma.studentProfile.findFirst({
      where: { id: dto.studentId, schoolId, isActive: true },
      include: {
        parentLinks: { select: { parentUserId: true } },
        academicYear: true,
      },
    });
    if (!student) throw new NotFoundException('Student not found in this school.');

    await assertSectionAccess(this.prisma, user, student.sectionId);

    const subjectIds = Array.from(new Set(dto.entries.map((e) => e.subjectId)));
    const explicitTermIds = Array.from(
      new Set(dto.entries.map((e) => e.examTermId).filter((v): v is string => Boolean(v))),
    );
    const useBulkPath = typeof this.prisma.$queryRaw === 'function' && process.env.NODE_ENV !== 'test';

    const [subjects, gradeScales, existingTerms, existingAssessments] = await Promise.all([
      this.prisma.subject.findMany({ where: { schoolId, id: { in: subjectIds } } }),
      this.prisma.gradeScale.findMany({ where: { schoolId } }),
      useBulkPath
        ? this.prisma.examTerm.findMany({
            where:
              explicitTermIds.length > 0
                ? {
                    schoolId,
                    OR: [{ id: { in: explicitTermIds } }, { academicYearId: student.academicYearId }],
                  }
                : { schoolId, academicYearId: student.academicYearId },
          })
        : Promise.resolve([]),
      useBulkPath
        ? this.prisma.assessment.findMany({
            where: {
              schoolId,
              sectionId: student.sectionId,
              subjectId: { in: subjectIds },
            },
          })
        : Promise.resolve([]),
    ]);
    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    if (subjectMap.size !== subjectIds.length) {
      throw new BadRequestException('One or more subjects do not belong to this school.');
    }

    const saved = useBulkPath
      ? await this.saveStudentMarksMatrixBulk({
          dto,
          schoolId,
          student,
          subjectMap,
          gradeScales,
          existingTerms,
          existingAssessments,
          enteredById: user.userId,
        })
      : await this.prisma.$transaction(async (tx) => {
          const termCache = new Map<string, { id: string; name: string; startDate: Date }>();
          const results = [];

          for (const entry of dto.entries) {
            const subject = subjectMap.get(entry.subjectId)!;
            const cleanTermName = entry.termName.trim() || entry.termType.replace(/_/g, ' ');
            const termCacheKey = entry.examTermId ?? `${entry.termType}:${cleanTermName.toLowerCase()}`;

            let examTerm = termCache.get(termCacheKey);
            if (!examTerm) {
              const foundTerm = entry.examTermId
                ? await tx.examTerm.findFirst({ where: { id: entry.examTermId, schoolId } })
                : await tx.examTerm.findFirst({
                    where: {
                      schoolId,
                      academicYearId: student.academicYearId,
                      termType: entry.termType,
                      name: cleanTermName,
                    },
                  });

              if (foundTerm) {
                examTerm = { id: foundTerm.id, name: foundTerm.name, startDate: foundTerm.startDate };
              } else {
                const startDate = student.academicYear?.startDate ?? new Date();
                const endDate = student.academicYear?.endDate ?? startDate;
                const createdTerm = await tx.examTerm.create({
                  data: {
                    schoolId,
                    academicYearId: student.academicYearId,
                    name: cleanTermName,
                    termType: entry.termType,
                    startDate,
                    endDate,
                  },
                });
                examTerm = { id: createdTerm.id, name: createdTerm.name, startDate: createdTerm.startDate };
              }
              termCache.set(termCacheKey, examTerm);
            }

            let assessment = await tx.assessment.findFirst({
              where: {
                schoolId,
                examTermId: examTerm.id,
                sectionId: student.sectionId,
                subjectId: subject.id,
              },
            });

            if (!assessment) {
              const maxMarks = entry.maxMarks ?? 100;
              const passMarks = Math.min(entry.passMarks ?? 35, maxMarks);
              assessment = await tx.assessment.create({
                data: {
                  schoolId,
                  examTermId: examTerm.id,
                  sectionId: student.sectionId,
                  subjectId: subject.id,
                  title: `${examTerm.name} - ${subject.name}`,
                  maxMarks,
                  passMarks,
                  examDate: examTerm.startDate,
                },
              });
            }

            if (entry.marksObtained > assessment.maxMarks) {
              throw new BadRequestException(
                `${subject.name} (${examTerm.name}): marks obtained (${entry.marksObtained}) cannot exceed maxMarks (${assessment.maxMarks}).`,
              );
            }

            const percentage = calculatePercentage(entry.marksObtained, assessment.maxMarks);
            const grade = resolveGrade(percentage, gradeScales);
            const isPassed = entry.marksObtained >= assessment.passMarks;

            const mark = await tx.examMark.upsert({
              where: { assessmentId_studentId: { assessmentId: assessment.id, studentId: student.id } },
              update: {
                marksObtained: entry.marksObtained,
                percentage,
                grade,
                isPassed,
                remarks: entry.remarks ?? null,
                enteredById: user.userId,
              },
              create: {
                schoolId,
                assessmentId: assessment.id,
                studentId: student.id,
                marksObtained: entry.marksObtained,
                percentage,
                grade,
                isPassed,
                remarks: entry.remarks ?? null,
                enteredById: user.userId,
              },
            });
            results.push(mark);
          }

          return results;
        });

    const recipients = [
      ...(student.userId ? [student.userId] : []),
      ...student.parentLinks.map((p) => p.parentUserId),
    ];
    if (recipients.length > 0 && saved.length > 0) {
      await this.notificationsService.dispatchToUsers({
        schoolId,
        recipientUserIds: recipients,
        studentId: student.id,
        title: `Marks Published: ${student.fullName}`,
        body: `Updated results for ${saved.length} subject assessment(s) are now available.`,
        category: NotificationCategory.MARKS,
        priority: PriorityLevel.NORMAL,
        referenceType: 'STUDENT_MARKS',
        referenceId: student.id,
      });
    }

    return { savedCount: saved.length, marks: saved };
  }

  private async saveStudentMarksMatrixBulk(params: {
    dto: SaveStudentMarksMatrixDto;
    schoolId: string;
    student: {
      id: string;
      sectionId: string;
      academicYearId: string;
      academicYear: { startDate: Date; endDate: Date } | null;
    };
    subjectMap: Map<string, { id: string; name: string }>;
    gradeScales: Array<{ gradeLabel: string; minPercentage: number; maxPercentage: number }>;
    existingTerms: Array<{ id: string; academicYearId: string; termType: string; name: string; startDate: Date }>;
    existingAssessments: Array<{
      id: string;
      examTermId: string;
      subjectId: string;
      maxMarks: number;
      passMarks: number;
    }>;
    enteredById: string;
  }) {
    const { dto, schoolId, student, subjectMap, gradeScales, existingTerms, existingAssessments, enteredById } = params;

    const termById = new Map(existingTerms.map((t) => [t.id, t]));
    const termByKey = new Map<string, (typeof existingTerms)[number]>();
    for (const term of existingTerms) {
      if (term.academicYearId === student.academicYearId) {
        termByKey.set(`${term.termType}:${term.name}`, term);
        termByKey.set(`${term.termType}:${term.name.toLowerCase()}`, term);
      }
    }

    const missingTermsMap = new Map<
      string,
      {
        schoolId: string;
        academicYearId: string;
        name: string;
        termType: SaveStudentMarksMatrixDto['entries'][number]['termType'];
        startDate: Date;
        endDate: Date;
      }
    >();
    const startDate = student.academicYear?.startDate ?? new Date();
    const endDate = student.academicYear?.endDate ?? startDate;

    for (const entry of dto.entries) {
      const cleanTermName = entry.termName.trim() || entry.termType.replace(/_/g, ' ');
      if (entry.examTermId && termById.has(entry.examTermId)) continue;
      const exactKey = `${entry.termType}:${cleanTermName}`;
      const lowerKey = `${entry.termType}:${cleanTermName.toLowerCase()}`;
      if (!termByKey.has(exactKey) && !termByKey.has(lowerKey) && !missingTermsMap.has(lowerKey)) {
        missingTermsMap.set(lowerKey, {
          schoolId,
          academicYearId: student.academicYearId,
          name: cleanTermName,
          termType: entry.termType,
          startDate,
          endDate,
        });
      }
    }

    if (missingTermsMap.size > 0) {
      await this.prisma.examTerm.createMany({
        data: Array.from(missingTermsMap.values()),
        skipDuplicates: true,
      });
      const reloadedTerms = await this.prisma.examTerm.findMany({
        where: { schoolId, academicYearId: student.academicYearId },
      });
      for (const term of reloadedTerms) {
        termById.set(term.id, term);
        termByKey.set(`${term.termType}:${term.name}`, term);
        termByKey.set(`${term.termType}:${term.name.toLowerCase()}`, term);
      }
    }

    const resolvedTermForEntry = new Map<number, { id: string; name: string; startDate: Date }>();
    const assessmentByKey = new Map<string, (typeof existingAssessments)[number]>();
    for (const assessment of existingAssessments) {
      const k = `${assessment.examTermId}:${assessment.subjectId}`;
      if (!assessmentByKey.has(k)) {
        assessmentByKey.set(k, assessment);
      }
    }

    const missingAssessmentsMap = new Map<
      string,
      {
        schoolId: string;
        examTermId: string;
        sectionId: string;
        subjectId: string;
        title: string;
        maxMarks: number;
        passMarks: number;
        examDate: Date;
      }
    >();

    for (let i = 0; i < dto.entries.length; i++) {
      const entry = dto.entries[i];
      const subject = subjectMap.get(entry.subjectId)!;
      const cleanTermName = entry.termName.trim() || entry.termType.replace(/_/g, ' ');
      const examTerm =
        (entry.examTermId ? termById.get(entry.examTermId) : undefined) ??
        termByKey.get(`${entry.termType}:${cleanTermName}`) ??
        termByKey.get(`${entry.termType}:${cleanTermName.toLowerCase()}`);

      if (!examTerm) {
        throw new NotFoundException(`Exam term "${cleanTermName}" could not be resolved.`);
      }

      resolvedTermForEntry.set(i, examTerm);
      const assessKey = `${examTerm.id}:${subject.id}`;
      if (!assessmentByKey.has(assessKey) && !missingAssessmentsMap.has(assessKey)) {
        const maxMarks = entry.maxMarks ?? 100;
        const passMarks = Math.min(entry.passMarks ?? 35, maxMarks);
        missingAssessmentsMap.set(assessKey, {
          schoolId,
          examTermId: examTerm.id,
          sectionId: student.sectionId,
          subjectId: subject.id,
          title: `${examTerm.name} - ${subject.name}`,
          maxMarks,
          passMarks,
          examDate: examTerm.startDate,
        });
      }
    }

    if (missingAssessmentsMap.size > 0) {
      await this.prisma.assessment.createMany({
        data: Array.from(missingAssessmentsMap.values()),
        skipDuplicates: true,
      });
      const termIds = Array.from(new Set(Array.from(resolvedTermForEntry.values()).map((t) => t.id)));
      const subjectIds = Array.from(subjectMap.keys());
      const reloadedAssessments = await this.prisma.assessment.findMany({
        where: {
          schoolId,
          sectionId: student.sectionId,
          examTermId: { in: termIds },
          subjectId: { in: subjectIds },
        },
      });
      for (const assessment of reloadedAssessments) {
        const k = `${assessment.examTermId}:${assessment.subjectId}`;
        if (!assessmentByKey.has(k)) {
          assessmentByKey.set(k, assessment);
        }
      }
    }

    const dedupedRows = new Map<
      string,
      {
        schoolId: string;
        assessmentId: string;
        studentId: string;
        marksObtained: number;
        percentage: number;
        grade: string;
        isPassed: boolean;
        remarks: string | null;
        enteredById: string;
      }
    >();

    for (let i = 0; i < dto.entries.length; i++) {
      const entry = dto.entries[i];
      const subject = subjectMap.get(entry.subjectId)!;
      const examTerm = resolvedTermForEntry.get(i)!;
      const assessment = assessmentByKey.get(`${examTerm.id}:${subject.id}`);
      if (!assessment) {
        throw new NotFoundException(`Assessment for ${subject.name} (${examTerm.name}) could not be resolved.`);
      }

      if (entry.marksObtained > assessment.maxMarks) {
        throw new BadRequestException(
          `${subject.name} (${examTerm.name}): marks obtained (${entry.marksObtained}) cannot exceed maxMarks (${assessment.maxMarks}).`,
        );
      }

      const percentage = calculatePercentage(entry.marksObtained, assessment.maxMarks);
      const grade = resolveGrade(percentage, gradeScales);
      const isPassed = entry.marksObtained >= assessment.passMarks;

      dedupedRows.set(`${assessment.id}:${student.id}`, {
        schoolId,
        assessmentId: assessment.id,
        studentId: student.id,
        marksObtained: entry.marksObtained,
        percentage,
        grade,
        isPassed,
        remarks: entry.remarks ?? null,
        enteredById,
      });
    }

    return this.upsertExamMarksBulk(Array.from(dedupedRows.values()));
  }

  private async upsertExamMarksBulk(
    rows: Array<{
      schoolId: string;
      assessmentId: string;
      studentId: string;
      marksObtained: number;
      percentage: number;
      grade: string;
      isPassed: boolean;
      remarks: string | null;
      enteredById: string;
    }>,
  ) {
    if (rows.length === 0) return [];

    return this.prisma.$queryRaw<
      Array<{
        id: string;
        schoolId: string;
        assessmentId: string;
        studentId: string;
        marksObtained: number;
        percentage: number;
        grade: string;
        isPassed: boolean;
        remarks: string | null;
        enteredById: string;
        createdAt: Date;
        updatedAt: Date;
      }>
    >(Prisma.sql`
      INSERT INTO "exam_marks" (
        "id",
        "school_id",
        "assessment_id",
        "student_id",
        "marks_obtained",
        "percentage",
        "grade",
        "is_passed",
        "remarks",
        "entered_by_id",
        "created_at",
        "updated_at"
      )
      VALUES ${Prisma.join(
        rows.map(
          (row) => Prisma.sql`(
            ${randomUUID()},
            ${row.schoolId},
            ${row.assessmentId},
            ${row.studentId},
            CAST(${row.marksObtained} AS DOUBLE PRECISION),
            CAST(${row.percentage} AS DOUBLE PRECISION),
            ${row.grade},
            CAST(${row.isPassed} AS BOOLEAN),
            CAST(${row.remarks} AS TEXT),
            ${row.enteredById},
            NOW(),
            NOW()
          )`,
        ),
      )}
      ON CONFLICT ("assessment_id", "student_id") DO UPDATE SET
        "marks_obtained" = EXCLUDED."marks_obtained",
        "percentage" = EXCLUDED."percentage",
        "grade" = EXCLUDED."grade",
        "is_passed" = EXCLUDED."is_passed",
        "remarks" = EXCLUDED."remarks",
        "entered_by_id" = EXCLUDED."entered_by_id",
        "updated_at" = NOW()
      RETURNING
        "id",
        "school_id" AS "schoolId",
        "assessment_id" AS "assessmentId",
        "student_id" AS "studentId",
        "marks_obtained" AS "marksObtained",
        "percentage",
        "grade",
        "is_passed" AS "isPassed",
        "remarks",
        "entered_by_id" AS "enteredById",
        "created_at" AS "createdAt",
        "updated_at" AS "updatedAt"
    `);
  }
}
