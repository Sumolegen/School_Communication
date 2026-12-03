import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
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
  ) {}

  async listMarks(
    user: AuthUser,
    params: { studentId?: string; termId?: string; assessmentId?: string; sectionId?: string },
  ) {
    const schoolId = resolveEffectiveSchoolId(user);
    const teacherSections = user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'];
    const where: Record<string, unknown> = {
      schoolId,
      student: {
        isActive: true,
        ...(user.role === RoleCode.TEACHER && !params.studentId
          ? { sectionId: { in: teacherSections } }
          : {}),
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
<<<<<<< HEAD
      assessmentFilter.id = params.assessmentId;
    } else {
      if (params.termId) assessmentFilter.examTermId = params.termId;
      if (params.sectionId) assessmentFilter.sectionId = params.sectionId;
    }

    if (user.role === RoleCode.TEACHER && !params.studentId && !params.sectionId) {
      assessmentFilter.sectionId = { in: teacherSections };
    }

    if (Object.keys(assessmentFilter).length > 0) {
      where.assessment = assessmentFilter;
=======
      where.assessmentId = params.assessmentId;
    }

    if (params.sectionId) {
      await assertSectionAccess(this.prisma, user, params.sectionId);
    }

    const isScopedStaff =
      user.role === RoleCode.TEACHER ||
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.SECRETARY;

    if (params.termId || params.sectionId || (isScopedStaff && !params.studentId)) {
      where.assessment = {
        ...(params.termId ? { examTermId: params.termId } : {}),
        ...(params.sectionId
          ? { sectionId: params.sectionId }
          : isScopedStaff
            ? { sectionId: { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] } }
            : {}),
      };
>>>>>>> origin/sumathi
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

    const saved = await this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const entry of dto.entries) {
        const percentage = calculatePercentage(entry.marksObtained, assessment.maxMarks);
        const grade = resolveGrade(percentage, gradeScales);
        const isPassed = entry.marksObtained >= assessment.passMarks;

        const mark = await tx.examMark.upsert({
          where: { assessmentId_studentId: { assessmentId: assessment.id, studentId: entry.studentId } },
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
            studentId: entry.studentId,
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

    // Notify parents & students of published marks
    for (const stu of students) {
      const recipients = [
        ...(stu.userId ? [stu.userId] : []),
        ...stu.parentLinks.map((p) => p.parentUserId),
      ];
      if (recipients.length > 0) {
        await this.notificationsService.dispatchToUsers({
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
      }
    }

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
    const [subjects, gradeScales] = await Promise.all([
      this.prisma.subject.findMany({ where: { schoolId, id: { in: subjectIds } } }),
      this.prisma.gradeScale.findMany({ where: { schoolId } }),
    ]);
    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    if (subjectMap.size !== subjectIds.length) {
      throw new BadRequestException('One or more subjects do not belong to this school.');
    }

    const saved = await this.prisma.$transaction(async (tx) => {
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
}
