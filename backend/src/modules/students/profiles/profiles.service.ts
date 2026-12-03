import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { RelationshipType, RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  assertStudentAccess,
  buildPaginatedResult,
  hashSecret,
  normalizePagination,
  resolveEffectiveSchoolId,
  toDateOnly,
} from '@shared/utils';
import { CreateStudentDto, LinkParentDto, StudentsQueryDto, UpdateStudentDto } from './profiles.dto';

@Injectable()
export class ProfilesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: StudentsQueryDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user, query.schoolId);
    const { page, limit, skip } = normalizePagination(query.page, query.limit);

    let sectionIdsClause = Prisma.empty;
    let studentIdsClause = Prisma.empty;

    if (user.role === RoleCode.TEACHER) {
      if (query.sectionId) {
        if (!user.assignedSectionIds.includes(query.sectionId)) {
          return buildPaginatedResult([], 0, page, limit);
        }
        sectionIdsClause = Prisma.sql`AND sp.section_id = ${query.sectionId}`;
      } else {
        if (user.assignedSectionIds.length === 0) {
          return buildPaginatedResult([], 0, page, limit);
        }
        sectionIdsClause = Prisma.sql`AND sp.section_id IN (${Prisma.join(user.assignedSectionIds)})`;
      }
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      if (user.linkedStudentIds.length === 0) {
        return buildPaginatedResult([], 0, page, limit);
      }
      studentIdsClause = Prisma.sql`AND sp.id IN (${Prisma.join(user.linkedStudentIds)})`;
      if (query.sectionId) {
        sectionIdsClause = Prisma.sql`AND sp.section_id = ${query.sectionId}`;
      }
    } else if (query.sectionId) {
      sectionIdsClause = Prisma.sql`AND sp.section_id = ${query.sectionId}`;
    }

    const academicYearClause = query.academicYearId
      ? Prisma.sql`AND sp.academic_year_id = ${query.academicYearId}`
      : Prisma.empty;

    const trimmedSearch = query.search?.trim();
    const searchPattern = trimmedSearch ? `%${trimmedSearch}%` : null;
    const searchClause = searchPattern
      ? Prisma.sql`AND (
          sp.full_name ILIKE ${searchPattern}
          OR sp.admission_no ILIKE ${searchPattern}
          OR sp.roll_no ILIKE ${searchPattern}
        )`
      : Prisma.empty;

    const items = await withDbConnectionRetry(() =>
      this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
        SELECT
          sp.id,
          sp.school_id AS "schoolId",
          sp.user_id AS "userId",
          sp.admission_no AS "admissionNo",
          sp.full_name AS "fullName",
          sp.date_of_birth AS "dateOfBirth",
          sp.gender,
          sp.blood_group AS "bloodGroup",
          sp.roll_no AS "rollNo",
          sp.section_id AS "sectionId",
          sp.academic_year_id AS "academicYearId",
          sp.guardian_phone AS "guardianPhone",
          sp.address,
          sp.is_active AS "isActive",
          sp.created_at AS "createdAt",
          sp.updated_at AS "updatedAt",
          json_build_object(
            'id', sec.id,
            'name', sec.name,
            'classId', sec.class_id,
            'academicYearId', sec.academic_year_id,
            'schoolClass', json_build_object(
              'id', sc.id,
              'name', sc.name,
              'displayOrder', sc.display_order
            )
          ) AS "section",
          json_build_object(
            'id', ay.id,
            'name', ay.name
          ) AS "academicYear",
          COALESCE(
            (
              SELECT json_agg(
                json_build_object(
                  'id', psl.id,
                  'parentUserId', psl.parent_user_id,
                  'studentId', psl.student_id,
                  'relationship', psl.relationship,
                  'isPrimary', psl.is_primary,
                  'createdAt', psl.created_at,
                  'updatedAt', psl.updated_at,
                  'parentUser', json_build_object(
                    'id', pu.id,
                    'fullName', pu.full_name,
                    'phone', pu.phone,
                    'email', pu.email
                  )
                )
              )
              FROM parent_student_links psl
              INNER JOIN users pu ON pu.id = psl.parent_user_id
              WHERE psl.student_id = sp.id
            ),
            '[]'::json
          ) AS "parentLinks"
        FROM student_profiles sp
        INNER JOIN sections sec ON sec.id = sp.section_id
        INNER JOIN school_classes sc ON sc.id = sec.class_id
        INNER JOIN academic_years ay ON ay.id = sp.academic_year_id
        WHERE sp.school_id = ${schoolId}
          AND sp.is_active = true
          ${sectionIdsClause}
          ${studentIdsClause}
          ${academicYearClause}
          ${searchClause}
        ORDER BY sp.roll_no ASC NULLS LAST, sp.full_name ASC
        LIMIT ${limit}
        OFFSET ${skip}
      `),
    );

    const where: Record<string, unknown> = {
      schoolId,
      isActive: true,
      ...(query.sectionId ? { sectionId: query.sectionId } : {}),
      ...(query.academicYearId ? { academicYearId: query.academicYearId } : {}),
      ...(trimmedSearch
        ? {
            OR: [
              { fullName: { contains: trimmedSearch, mode: 'insensitive' } },
              { admissionNo: { contains: trimmedSearch, mode: 'insensitive' } },
              { rollNo: { contains: trimmedSearch, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    if (user.role === RoleCode.TEACHER) {
      where.sectionId = query.sectionId ?? { in: user.assignedSectionIds };
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      where.id = { in: user.linkedStudentIds };
    }

    const total =
      skip === 0 && items.length < limit
        ? items.length
        : await withDbConnectionRetry(() => this.prisma.studentProfile.count({ where }));

    return buildPaginatedResult(items, total, page, limit);
  }

  async findOne(id: string, user: AuthUser) {
    await assertStudentAccess(this.prisma, user, id);
    const student = await this.prisma.studentProfile.findUnique({
      where: { id },
      include: {
        section: {
          include: {
            schoolClass: true,
            classTeacher: { include: { user: { select: { id: true, fullName: true } } } },
          },
        },
        academicYear: { select: { id: true, name: true } },
        parentLinks: {
          include: {
            parentUser: { select: { id: true, fullName: true, phone: true, email: true } },
          },
        },
      },
    });
    if (!student) throw new NotFoundException('Student not found.');
    return student;
  }

  async create(dto: CreateStudentDto, user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);

    const section = await this.prisma.section.findFirst({
      where: { id: dto.sectionId, schoolId },
    });
    if (!section) throw new NotFoundException('Target section not found in this school.');

    const academicYearId = dto.academicYearId ?? section.academicYearId;
    const existingAdm = await this.prisma.studentProfile.findUnique({
      where: { schoolId_admissionNo: { schoolId, admissionNo: dto.admissionNo.trim() } },
    });
    if (existingAdm) {
      throw new ConflictException(`Admission number "${dto.admissionNo}" already exists.`);
    }

    const parentRole = await this.prisma.role.findUnique({ where: { code: RoleCode.PARENT } });
    const studentRole = await this.prisma.role.findUnique({ where: { code: RoleCode.STUDENT } });
    const defaultPinHash = await hashSecret(dto.parentPin ?? '1234');
    const studentPinHash = dto.studentPin ? await hashSecret(dto.studentPin) : defaultPinHash;

    return this.prisma.$transaction(async (tx) => {
      let studentUserId: string | null = null;
      if (dto.studentLoginPhone && studentRole) {
        const cleanStudentPhone = dto.studentLoginPhone.replace(/[\s\-+]/g, '');
        const existingStudentUser = await tx.user.findFirst({
          where: { schoolId, phone: cleanStudentPhone },
        });
        if (existingStudentUser) {
          throw new BadRequestException('Student login mobile number is already in use.');
        }
        const createdStuUser = await tx.user.create({
          data: {
            schoolId,
            roleId: studentRole.id,
            phone: cleanStudentPhone,
            fullName: dto.fullName.trim(),
            pinOrPasswordHash: studentPinHash,
            isPreRegistered: true,
            isActive: true,
          },
        });
        studentUserId = createdStuUser.id;
      }

      const cleanGuardianPhone = dto.guardianPhone?.replace(/[\s\-+]/g, '');
      if (dto.parentFullName?.trim() && !cleanGuardianPhone) {
        throw new BadRequestException('Parent mobile number (guardianPhone) is required when parentFullName is provided.');
      }

      const student = await tx.studentProfile.create({
        data: {
          schoolId,
          userId: studentUserId,
          admissionNo: dto.admissionNo.trim(),
          fullName: dto.fullName.trim(),
          sectionId: section.id,
          academicYearId,
          dateOfBirth: dto.dateOfBirth ? toDateOnly(dto.dateOfBirth) : null,
          gender: dto.gender ?? null,
          bloodGroup: dto.bloodGroup ?? null,
          rollNo: dto.rollNo ?? null,
          guardianPhone: cleanGuardianPhone ?? null,
          address: dto.address ?? null,
        },
      });

      if (cleanGuardianPhone && parentRole) {
        let parentUser = await tx.user.findFirst({
          where: { schoolId, phone: cleanGuardianPhone },
        });
        if (!parentUser) {
          parentUser = await tx.user.create({
            data: {
              schoolId,
              roleId: parentRole.id,
              phone: cleanGuardianPhone,
              fullName: dto.parentFullName?.trim() || `Parent of ${dto.fullName.trim()}`,
              pinOrPasswordHash: defaultPinHash,
              isPreRegistered: true,
              isActive: true,
            },
          });
        } else if (dto.parentFullName?.trim() && parentUser.fullName.startsWith('Parent of ')) {
          parentUser = await tx.user.update({
            where: { id: parentUser.id },
            data: { fullName: dto.parentFullName.trim() },
          });
        }
        await tx.parentStudentLink.upsert({
          where: { parentUserId_studentId: { parentUserId: parentUser.id, studentId: student.id } },
          update: {},
          create: {
            schoolId,
            parentUserId: parentUser.id,
            studentId: student.id,
            relationship: dto.parentRelationship ?? RelationshipType.GUARDIAN,
            isPrimary: true,
          },
        });
      }

      return tx.studentProfile.findUnique({
        where: { id: student.id },
        include: {
          section: { include: { schoolClass: true } },
          parentLinks: { include: { parentUser: { select: { id: true, fullName: true, phone: true } } } },
        },
      });
    });
  }

  async update(id: string, dto: UpdateStudentDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.studentProfile.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Student not found.');

    if (dto.sectionId) {
      const section = await this.prisma.section.findFirst({ where: { id: dto.sectionId, schoolId } });
      if (!section) throw new NotFoundException('Target section not found in this school.');
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.fullName !== undefined && existing.userId) {
        await tx.user.update({
          where: { id: existing.userId },
          data: { fullName: dto.fullName.trim() },
        });
      }

      if (dto.isActive === false && existing.userId) {
        await tx.user.update({
          where: { id: existing.userId },
          data: { isActive: false },
        });
      }

      return tx.studentProfile.update({
        where: { id },
        data: {
          ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
          ...(dto.sectionId !== undefined ? { sectionId: dto.sectionId } : {}),
          ...(dto.dateOfBirth !== undefined ? { dateOfBirth: toDateOnly(dto.dateOfBirth) } : {}),
          ...(dto.gender !== undefined ? { gender: dto.gender } : {}),
          ...(dto.bloodGroup !== undefined ? { bloodGroup: dto.bloodGroup } : {}),
          ...(dto.rollNo !== undefined ? { rollNo: dto.rollNo } : {}),
          ...(dto.guardianPhone !== undefined
            ? { guardianPhone: dto.guardianPhone.replace(/[\s\-+]/g, '') }
            : {}),
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        include: {
          section: { include: { schoolClass: true } },
          parentLinks: { include: { parentUser: { select: { id: true, fullName: true, phone: true } } } },
        },
      });
    });
  }

  async linkParent(studentId: string, dto: LinkParentDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const student = await this.prisma.studentProfile.findFirst({ where: { id: studentId, schoolId } });
    if (!student) throw new NotFoundException('Student not found.');

    const parentRole = await this.prisma.role.findUnique({ where: { code: RoleCode.PARENT } });
    if (!parentRole) throw new BadRequestException('Parent role not initialized.');

    const cleanPhone = dto.parentPhone.replace(/[\s\-+]/g, '');
    const pinHash = await hashSecret(dto.parentPin ?? '1234');

    return this.prisma.$transaction(async (tx) => {
      let parentUser = await tx.user.findFirst({ where: { schoolId, phone: cleanPhone } });
      if (!parentUser) {
        parentUser = await tx.user.create({
          data: {
            schoolId,
            roleId: parentRole.id,
            phone: cleanPhone,
            fullName: dto.parentFullName.trim(),
            pinOrPasswordHash: pinHash,
            isPreRegistered: true,
            isActive: true,
          },
        });
      } else if (dto.parentFullName?.trim() && parentUser.fullName !== dto.parentFullName.trim()) {
        parentUser = await tx.user.update({
          where: { id: parentUser.id },
          data: { fullName: dto.parentFullName.trim() },
        });
      }

      // Replace any previous parent links so only the latest updated parent stays linked across modules
      await tx.parentStudentLink.deleteMany({
        where: {
          schoolId,
          studentId,
          parentUserId: { not: parentUser.id },
        },
      });

      await tx.studentProfile.update({
        where: { id: studentId },
        data: { guardianPhone: cleanPhone },
      });

      return tx.parentStudentLink.upsert({
        where: { parentUserId_studentId: { parentUserId: parentUser.id, studentId } },
        update: {
          relationship: dto.relationship ?? RelationshipType.GUARDIAN,
          isPrimary: dto.isPrimary ?? true,
        },
        create: {
          schoolId,
          parentUserId: parentUser.id,
          studentId,
          relationship: dto.relationship ?? RelationshipType.GUARDIAN,
          isPrimary: dto.isPrimary ?? true,
        },
        include: {
          parentUser: { select: { id: true, fullName: true, phone: true } },
        },
      });
    });
  }
}
