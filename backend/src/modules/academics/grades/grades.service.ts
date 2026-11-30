import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { AuthUser } from '@shared/interfaces';
import { resolveEffectiveSchoolId, resolveGrade } from '@shared/utils';
import { BulkGradeScaleDto, GradeScaleDto } from './grades.dto';

@Injectable()
export class GradesService {
  constructor(private readonly prisma: PrismaService) {}

  private async syncExistingMarkGrades(schoolId: string) {
    const [scales, marks] = await Promise.all([
      this.prisma.gradeScale.findMany({ where: { schoolId }, orderBy: { minPercentage: 'desc' } }),
      this.prisma.examMark.findMany({
        where: { schoolId },
        select: { id: true, percentage: true, grade: true },
      }),
    ]);

    const updates = marks
      .map((m) => ({ id: m.id, nextGrade: resolveGrade(m.percentage, scales), prevGrade: m.grade }))
      .filter((u) => u.nextGrade !== u.prevGrade);

    if (updates.length > 0) {
      await this.prisma.$transaction(
        updates.map((u) =>
          this.prisma.examMark.update({
            where: { id: u.id },
            data: { grade: u.nextGrade },
          }),
        ),
      );
    }
  }

  findAll(user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    return this.prisma.gradeScale.findMany({
      where: { schoolId },
      orderBy: { minPercentage: 'desc' },
    });
  }

  async upsertOne(dto: GradeScaleDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const saved = await this.prisma.gradeScale.upsert({
      where: { schoolId_gradeLabel: { schoolId, gradeLabel: dto.gradeLabel.trim() } },
      update: {
        minPercentage: dto.minPercentage,
        maxPercentage: dto.maxPercentage,
        remarks: dto.remarks ?? null,
      },
      create: {
        schoolId,
        gradeLabel: dto.gradeLabel.trim(),
        minPercentage: dto.minPercentage,
        maxPercentage: dto.maxPercentage,
        remarks: dto.remarks ?? null,
      },
    });
    await this.syncExistingMarkGrades(schoolId);
    return saved;
  }

  async replaceBulk(dto: BulkGradeScaleDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const scales = await this.prisma.$transaction(async (tx) => {
      await tx.gradeScale.deleteMany({ where: { schoolId } });
      await tx.gradeScale.createMany({
        data: dto.scales.map((s) => ({
          schoolId,
          gradeLabel: s.gradeLabel.trim(),
          minPercentage: s.minPercentage,
          maxPercentage: s.maxPercentage,
          remarks: s.remarks ?? null,
        })),
      });
      return tx.gradeScale.findMany({ where: { schoolId }, orderBy: { minPercentage: 'desc' } });
    });
    await this.syncExistingMarkGrades(schoolId);
    return scales;
  }

  async remove(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.gradeScale.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Grade scale not found.');
    await this.prisma.gradeScale.delete({ where: { id } });
    await this.syncExistingMarkGrades(schoolId);
    return { deleted: true, id };
  }
}
