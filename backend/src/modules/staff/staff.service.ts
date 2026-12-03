import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { buildPaginatedResult, hashSecret, normalizePagination, resolveEffectiveSchoolId } from '@shared/utils';
import { CreateStaffDto, StaffQueryDto, UpdateStaffDto } from './staff.dto';

@Injectable()
export class StaffService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: StaffQueryDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user, query.schoolId);
    const { page, limit, skip } = normalizePagination(query.page, query.limit);

    // Parents/students only see public teacher directory fields (phone hidden for teacher privacy!)
    const isParentOrStudent = user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT;
    const trimmedSearch = query.search?.trim();
    const searchPattern = trimmedSearch ? `%${trimmedSearch}%` : null;

    const teachersClause = query.teachersOnly ? Prisma.sql`AND sp.is_teacher = true` : Prisma.empty;
    const searchClause = searchPattern
      ? Prisma.sql`AND (
          sp.employee_code ILIKE ${searchPattern}
          OR sp.designation ILIKE ${searchPattern}
          OR u.full_name ILIKE ${searchPattern}
        )`
      : Prisma.empty;

    const userJsonExpr = isParentOrStudent
      ? Prisma.sql`json_build_object(
          'id', u.id,
          'fullName', u.full_name,
          'avatarUrl', u.avatar_url,
          'isActive', u.is_active
        )`
      : Prisma.sql`json_build_object(
          'id', u.id,
          'fullName', u.full_name,
          'avatarUrl', u.avatar_url,
          'isActive', u.is_active,
          'phone', u.phone,
          'email', u.email
        )`;

    const items = await withDbConnectionRetry(() =>
      this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
        SELECT
          sp.id,
          sp.school_id AS "schoolId",
          sp.user_id AS "userId",
          sp.employee_code AS "employeeCode",
          sp.designation,
          sp.qualification,
          sp.is_teacher AS "isTeacher",
          sp.is_active AS "isActive",
          sp.created_at AS "createdAt",
          sp.updated_at AS "updatedAt",
          ${userJsonExpr} AS "user",
          COALESCE(
            (
              SELECT json_agg(
                json_build_object(
                  'id', sa.id,
                  'staffId', sa.staff_id,
                  'sectionId', sa.section_id,
                  'subjectId', sa.subject_id,
                  'isClassTeacher', sa.is_class_teacher,
                  'createdAt', sa.created_at,
                  'updatedAt', sa.updated_at,
                  'section', json_build_object(
                    'id', sec.id,
                    'name', sec.name,
                    'schoolClass', json_build_object('id', sc.id, 'name', sc.name)
                  ),
                  'subject', CASE
                    WHEN sub.id IS NOT NULL THEN json_build_object('id', sub.id, 'name', sub.name, 'code', sub.code)
                    ELSE NULL
                  END
                )
                ORDER BY sa.created_at DESC
              )
              FROM staff_assignments sa
              INNER JOIN sections sec ON sec.id = sa.section_id
              INNER JOIN school_classes sc ON sc.id = sec.class_id
              LEFT JOIN subjects sub ON sub.id = sa.subject_id
              WHERE sa.staff_id = sp.id
            ),
            '[]'::json
          ) AS "staffAssignments"
        FROM staff_profiles sp
        INNER JOIN users u ON u.id = sp.user_id
        WHERE sp.school_id = ${schoolId}
          AND sp.is_active = true
          ${teachersClause}
          ${searchClause}
        ORDER BY sp.created_at DESC
        LIMIT ${limit}
        OFFSET ${skip}
      `),
    );

    const whereCount: Record<string, unknown> = {
      schoolId,
      isActive: true,
      ...(query.teachersOnly ? { isTeacher: true } : {}),
      ...(trimmedSearch
        ? {
            OR: [
              { employeeCode: { contains: trimmedSearch, mode: 'insensitive' } },
              { designation: { contains: trimmedSearch, mode: 'insensitive' } },
              { user: { fullName: { contains: trimmedSearch, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const total =
      skip === 0 && items.length < limit
        ? items.length
        : await withDbConnectionRetry(() => this.prisma.staffProfile.count({ where: whereCount }));

    return buildPaginatedResult(items, total, page, limit);
  }

  async findOne(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const isParentOrStudent = user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT;

    const staff = await this.prisma.staffProfile.findFirst({
      where: { id, schoolId },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            avatarUrl: true,
            isActive: true,
            ...(isParentOrStudent ? {} : { phone: true, email: true }),
          },
        },
        staffAssignments: {
          include: {
            section: { include: { schoolClass: true } },
            subject: true,
          },
        },
      },
    });
    if (!staff) throw new NotFoundException('Staff profile not found.');
    return staff;
  }

  async create(dto: CreateStaffDto, user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);
    const cleanPhone = dto.phone.replace(/[\s\-+]/g, '');

    const [existingPhone, existingCode, teacherRole] = await Promise.all([
      this.prisma.user.findFirst({ where: { schoolId, phone: cleanPhone } }),
      this.prisma.staffProfile.findUnique({
        where: { schoolId_employeeCode: { schoolId, employeeCode: dto.employeeCode.trim() } },
      }),
      this.prisma.role.findUnique({ where: { code: RoleCode.TEACHER } }),
    ]);

    if (existingPhone) throw new ConflictException('A user with this mobile number already exists in this school.');
    if (existingCode) throw new ConflictException('Employee code already exists in this school.');

    const pinHash = await hashSecret(dto.pinOrPassword ?? '1234');

    return this.prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          schoolId,
          roleId: teacherRole!.id,
          phone: cleanPhone,
          fullName: dto.fullName.trim(),
          email: dto.email?.trim() || null,
          pinOrPasswordHash: pinHash,
          isPreRegistered: true,
          isActive: true,
        },
      });

      return tx.staffProfile.create({
        data: {
          schoolId,
          userId: createdUser.id,
          employeeCode: dto.employeeCode.trim(),
          designation: dto.designation.trim(),
          qualification: dto.qualification?.trim() || null,
          isTeacher: dto.isTeacher ?? true,
        },
        include: {
          user: { select: { id: true, fullName: true, phone: true, email: true, isActive: true } },
        },
      });
    });
  }

  async update(id: string, dto: UpdateStaffDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.staffProfile.findFirst({
      where: { id, schoolId },
      include: { user: { select: { id: true, phone: true } } },
    });
    if (!existing) throw new NotFoundException('Staff profile not found.');

    const nextCode = dto.employeeCode !== undefined ? dto.employeeCode.trim() : undefined;
    const nextPhone = dto.phone !== undefined ? dto.phone.replace(/[\s\-+]/g, '') : undefined;

    if (nextCode && nextCode !== existing.employeeCode) {
      const duplicateCode = await this.prisma.staffProfile.findFirst({
        where: { schoolId, employeeCode: nextCode, id: { not: id } },
        select: { id: true },
      });
      if (duplicateCode) {
        throw new ConflictException('Employee code already exists in this school.');
      }
    }

    if (nextPhone && nextPhone !== existing.user.phone) {
      const duplicatePhone = await this.prisma.user.findFirst({
        where: { schoolId, phone: nextPhone, id: { not: existing.userId } },
        select: { id: true },
      });
      if (duplicatePhone) {
        throw new ConflictException('A user with this mobile number already exists in this school.');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      if (
        dto.fullName !== undefined ||
        nextPhone !== undefined ||
        dto.email !== undefined ||
        dto.isActive !== undefined
      ) {
        await tx.user.update({
          where: { id: existing.userId },
          data: {
            ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
            ...(nextPhone !== undefined ? { phone: nextPhone } : {}),
            ...(dto.email !== undefined ? { email: dto.email.trim() || null } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        });
      }

      return tx.staffProfile.update({
        where: { id },
        data: {
          ...(nextCode !== undefined ? { employeeCode: nextCode } : {}),
          ...(dto.designation !== undefined ? { designation: dto.designation.trim() } : {}),
          ...(dto.qualification !== undefined ? { qualification: dto.qualification.trim() || null } : {}),
          ...(dto.isTeacher !== undefined ? { isTeacher: dto.isTeacher } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        include: {
          user: { select: { id: true, fullName: true, phone: true, email: true, isActive: true } },
          staffAssignments: {
            include: {
              section: { include: { schoolClass: true } },
              subject: true,
            },
            orderBy: { createdAt: 'desc' },
          },
        },
      });
    });
  }

  async remove(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.staffProfile.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Staff profile not found.');
    if (existing.userId === user.userId) {
      throw new ForbiddenException('You cannot delete your own active account.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.section.updateMany({
        where: { schoolId, classTeacherId: id },
        data: { classTeacherId: null },
      });
      await tx.staffAssignment.deleteMany({
        where: { schoolId, staffId: id },
      });
      await tx.staffProfile.update({
        where: { id },
        data: { isActive: false },
      });
      await tx.user.update({
        where: { id: existing.userId },
        data: { isActive: false },
      });
    });

    return { deleted: true, id };
  }
}
