import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  assertSectionAccess,
  calculatePercentage,
  getStudentOrParentSectionIds,
  resolveEffectiveSchoolId,
  resolveGrade,
  toDateOnly,
} from '@shared/utils';
import { AssessmentsQueryDto, CreateAssessmentDto, UpdateAssessmentDto } from './assessments.dto';

@Injectable()
export class AssessmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: AssessmentsQueryDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const where: Record<string, unknown> = {
      schoolId,
      ...(query.examTermId ? { examTermId: query.examTermId } : {}),
      ...(query.subjectId ? { subjectId: query.subjectId } : {}),
    };

    if (query.sectionId) {
      await assertSectionAccess(this.prisma, user, query.sectionId);
      where.sectionId = query.sectionId;
    } else if (
      user.role === RoleCode.TEACHER ||
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.SECRETARY
    ) {
      where.sectionId = { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] };
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      const allowed = await getStudentOrParentSectionIds(this.prisma, user);
      where.sectionId = { in: allowed.length ? allowed : ['__none__'] };
    }

    return this.prisma.assessment.findMany({
      where,
      include: {
        examTerm: true,
        section: { include: { schoolClass: true } },
        subject: true,
        _count: { select: { marks: true } },
      },
      orderBy: { examDate: 'asc' },
    });
  }

  async create(dto: CreateAssessmentDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    if (dto.passMarks > dto.maxMarks) {
      throw new BadRequestException('passMarks cannot exceed maxMarks.');
    }

    const [term, section, subject] = await Promise.all([
      this.prisma.examTerm.findFirst({ where: { id: dto.examTermId, schoolId } }),
      this.prisma.section.findFirst({ where: { id: dto.sectionId, schoolId } }),
      this.prisma.subject.findFirst({ where: { id: dto.subjectId, schoolId } }),
    ]);

    if (!term) throw new NotFoundException('Exam term not found in this school.');
    if (!section) throw new NotFoundException('Section not found in this school.');
    if (!subject) throw new NotFoundException('Subject not found in this school.');

    await assertSectionAccess(this.prisma, user, section.id, subject.id);

    const resolvedTitle = dto.title?.trim() || `${term.name} - ${subject.name}`;

    return this.prisma.assessment.create({
      data: {
        schoolId,
        examTermId: term.id,
        sectionId: section.id,
        subjectId: subject.id,
        title: resolvedTitle,
        maxMarks: dto.maxMarks,
        passMarks: dto.passMarks,
        examDate: toDateOnly(dto.examDate),
      },
      include: {
        examTerm: true,
        section: { include: { schoolClass: true } },
        subject: true,
      },
    });
  }

  async update(id: string, dto: UpdateAssessmentDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.assessment.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Assessment not found in this school.');

    const targetSectionId = dto.sectionId ?? existing.sectionId;
    const targetSubjectId = dto.subjectId ?? existing.subjectId;
    await assertSectionAccess(this.prisma, user, targetSectionId, targetSubjectId);

    const nextMax = dto.maxMarks ?? existing.maxMarks;
    const nextPass = dto.passMarks ?? existing.passMarks;
    if (nextPass > nextMax) {
      throw new BadRequestException('passMarks cannot exceed maxMarks.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.assessment.update({
        where: { id },
        data: {
          ...(dto.examTermId !== undefined ? { examTermId: dto.examTermId } : {}),
          ...(dto.sectionId !== undefined ? { sectionId: dto.sectionId } : {}),
          ...(dto.subjectId !== undefined ? { subjectId: dto.subjectId } : {}),
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.maxMarks !== undefined ? { maxMarks: dto.maxMarks } : {}),
          ...(dto.passMarks !== undefined ? { passMarks: dto.passMarks } : {}),
          ...(dto.examDate !== undefined ? { examDate: toDateOnly(dto.examDate) } : {}),
        },
        include: {
          examTerm: true,
          section: { include: { schoolClass: true } },
          subject: true,
          _count: { select: { marks: true } },
        },
      });

      if (dto.maxMarks !== undefined || dto.passMarks !== undefined) {
        const [gradeScales, marks] = await Promise.all([
          tx.gradeScale.findMany({ where: { schoolId } }),
          tx.examMark.findMany({ where: { schoolId, assessmentId: id } }),
        ]);

        for (const m of marks) {
          const percentage = calculatePercentage(m.marksObtained, nextMax);
          const grade = resolveGrade(percentage, gradeScales);
          const isPassed = m.marksObtained >= nextPass;
          await tx.examMark.update({
            where: { id: m.id },
            data: { percentage, grade, isPassed },
          });
        }
      }

      return updated;
    });
  }

  async remove(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.assessment.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Assessment not found in this school.');
    await assertSectionAccess(this.prisma, user, existing.sectionId, existing.subjectId);
    await this.prisma.assessment.delete({ where: { id } });
    return { deleted: true, id };
  }
}
