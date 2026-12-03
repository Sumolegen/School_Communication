import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { getStudentOrParentSectionIds, resolveEffectiveSchoolId } from '@shared/utils';
import { CreateClassDto, CreateSectionDto, UpdateClassDto, UpdateSectionDto } from './classes.dto';

@Injectable()
export class ClassesService {
  constructor(private readonly prisma: PrismaService) {}

  async listClasses(user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);

    let sectionFilter: Record<string, unknown> = { schoolId };
    if (user.role === RoleCode.TEACHER) {
      sectionFilter = {
        schoolId,
        id: { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] },
      };
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      const ids = await getStudentOrParentSectionIds(this.prisma, user);
      sectionFilter = { schoolId, id: { in: ids.length ? ids : ['__none__'] } };
    }

    return withDbConnectionRetry(() =>
      this.prisma.schoolClass.findMany({
        where: { schoolId },
        orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
        include: {
          sections: {
            where: sectionFilter,
            include: {
              academicYear: { select: { id: true, name: true, isCurrent: true } },
              classTeacher: {
                include: { user: { select: { id: true, fullName: true } } },
              },
              _count: { select: { students: { where: { isActive: true } } } },
            },
            orderBy: { name: 'asc' },
          },
        },
      }),
    );
  }

  async listSections(user: AuthUser, academicYearId?: string, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);

    const where: Record<string, unknown> = {
      schoolId,
      ...(academicYearId ? { academicYearId } : {}),
    };

    if (user.role === RoleCode.TEACHER) {
      where.id = { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] };
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      const ids = await getStudentOrParentSectionIds(this.prisma, user);
      where.id = { in: ids.length ? ids : ['__none__'] };
    }

    return withDbConnectionRetry(() =>
      this.prisma.section.findMany({
        where,
        include: {
          schoolClass: true,
          academicYear: { select: { id: true, name: true, isCurrent: true } },
          classTeacher: {
            include: { user: { select: { id: true, fullName: true } } },
          },
          _count: { select: { students: { where: { isActive: true } } } },
        },
        orderBy: [{ schoolClass: { displayOrder: 'asc' } }, { name: 'asc' }],
      }),
    );
  }

  async createClass(dto: CreateClassDto, user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);
    return this.prisma.schoolClass.create({
      data: {
        schoolId,
        name: dto.name.trim(),
        displayOrder: dto.displayOrder ?? 0,
      },
    });
  }

  async createSection(dto: CreateSectionDto, user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);
    const schoolClass = await this.prisma.schoolClass.findFirst({
      where: { id: dto.classId, schoolId },
    });
    if (!schoolClass) throw new NotFoundException('Class not found in this school.');

    let academicYearId = dto.academicYearId;
    if (!academicYearId) {
      const currentYear = await this.prisma.academicYear.findFirst({
        where: { schoolId, isCurrent: true },
      });
      if (!currentYear) {
        throw new BadRequestException('No active academic year found for this school.');
      }
      academicYearId = currentYear.id;
    }

    if (dto.classTeacherId) {
      const teacher = await this.prisma.staffProfile.findFirst({
        where: { id: dto.classTeacherId, schoolId },
      });
      if (!teacher) throw new BadRequestException('Class teacher does not belong to this school.');
    }

    return this.prisma.section.create({
      data: {
        schoolId,
        classId: dto.classId,
        academicYearId,
        name: dto.name.trim(),
        classTeacherId: dto.classTeacherId ?? null,
      },
      include: { schoolClass: true, academicYear: true },
    });
  }

  async updateClass(id: string, dto: UpdateClassDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.schoolClass.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Class not found.');

    const trimmedName = dto.name !== undefined ? dto.name.trim() : undefined;
    if (trimmedName !== undefined && !trimmedName) {
      throw new BadRequestException('Class name cannot be empty.');
    }

    if (trimmedName && trimmedName !== existing.name) {
      const duplicate = await this.prisma.schoolClass.findFirst({
        where: { schoolId, name: trimmedName, id: { not: id } },
      });
      if (duplicate) {
        throw new BadRequestException(`Class "${trimmedName}" already exists.`);
      }
    }

    return this.prisma.schoolClass.update({
      where: { id },
      data: {
        ...(trimmedName !== undefined ? { name: trimmedName } : {}),
        ...(dto.displayOrder !== undefined ? { displayOrder: dto.displayOrder } : {}),
      },
    });
  }

  async updateSection(id: string, dto: UpdateSectionDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const section = await this.prisma.section.findFirst({
      where: { id, schoolId },
      include: { schoolClass: true },
    });
    if (!section) throw new NotFoundException('Section not found.');

    const trimmedSectionName = dto.name !== undefined ? dto.name.trim() : undefined;
    if (trimmedSectionName !== undefined && !trimmedSectionName) {
      throw new BadRequestException('Section name cannot be empty.');
    }

    const trimmedClassName = dto.className !== undefined ? dto.className.trim() : undefined;
    if (trimmedClassName !== undefined && !trimmedClassName) {
      throw new BadRequestException('Class name cannot be empty.');
    }

    if (dto.classTeacherId) {
      const teacher = await this.prisma.staffProfile.findFirst({
        where: { id: dto.classTeacherId, schoolId },
      });
      if (!teacher) throw new BadRequestException('Class teacher does not belong to this school.');
    }

    const nextSectionName = trimmedSectionName ?? section.name;
    const isClassNameChanging = trimmedClassName !== undefined && trimmedClassName !== section.schoolClass.name;

    const existingTargetClass = isClassNameChanging
      ? await this.prisma.schoolClass.findFirst({
          where: { schoolId, name: trimmedClassName },
        })
      : null;

    const targetClassIdForDuplicateCheck = existingTargetClass ? existingTargetClass.id : isClassNameChanging ? null : section.classId;

    if (targetClassIdForDuplicateCheck) {
      const duplicateSection = await this.prisma.section.findFirst({
        where: {
          schoolId,
          classId: targetClassIdForDuplicateCheck,
          academicYearId: section.academicYearId,
          name: nextSectionName,
          id: { not: id },
        },
      });
      if (duplicateSection) {
        throw new BadRequestException(
          `Section "${nextSectionName}" already exists in ${trimmedClassName ?? section.schoolClass.name}.`,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      let nextClassId = section.classId;

      if (isClassNameChanging && trimmedClassName) {
        if (existingTargetClass) {
          // Move this section into the existing target class (when section name is distinct)
          nextClassId = existingTargetClass.id;
        } else {
          const siblingCount = await tx.section.count({
            where: { schoolId, classId: section.classId, id: { not: id } },
          });
          if (siblingCount === 0) {
            await tx.schoolClass.update({
              where: { id: section.classId },
              data: { name: trimmedClassName },
            });
          } else {
            const createdClass = await tx.schoolClass.create({
              data: { schoolId, name: trimmedClassName, displayOrder: section.schoolClass.displayOrder },
            });
            nextClassId = createdClass.id;
          }
        }
      }

      const updated = await tx.section.update({
        where: { id },
        data: {
          ...(nextClassId !== section.classId ? { classId: nextClassId } : {}),
          ...(trimmedSectionName !== undefined ? { name: trimmedSectionName } : {}),
          ...(dto.classTeacherId !== undefined ? { classTeacherId: dto.classTeacherId } : {}),
        },
        include: { schoolClass: true, academicYear: true },
      });

      if (nextClassId !== section.classId) {
        const remainingInOldClass = await tx.section.count({
          where: { schoolId, classId: section.classId },
        });
        if (remainingInOldClass === 0) {
          await tx.schoolClass.delete({ where: { id: section.classId } });
        }
      }

      return updated;
    });
  }
}
