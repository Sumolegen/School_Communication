import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { RoleCode } from '../enums';
import { AuthUser } from '../interfaces';
import { isVicePrincipalAllowedClass } from './class-scope.util';

export function isFullSchoolAdmin(user: AuthUser): boolean {
  return (
    user.role === RoleCode.SUPER_ADMIN ||
    user.role === RoleCode.PRINCIPAL ||
    user.role === RoleCode.SCHOOL_ADMIN
  );
}

export function resolveEffectiveSchoolId(user: AuthUser, requestedSchoolId?: string): string {
  if (user.role === RoleCode.SUPER_ADMIN) {
    const resolved = requestedSchoolId ?? user.schoolId;
    if (!resolved) {
      throw new BadRequestException('schoolId query/parameter is required for Super Admin scoped operations.');
    }
    return resolved;
  }

  if (!user.schoolId) {
    throw new ForbiddenException('Missing school tenant context.');
  }

  if (requestedSchoolId && requestedSchoolId !== user.schoolId) {
    throw new ForbiddenException('Cross-school tenant access is denied.');
  }

  return user.schoolId;
}

export async function assertClassAccess(
  prisma: PrismaService,
  user: AuthUser,
  classId: string,
): Promise<{ id: string; schoolId: string; name: string; displayOrder: number; isActive: boolean }> {
  const schoolClass = await prisma.schoolClass.findUnique({
    where: { id: classId },
    select: { id: true, schoolId: true, name: true, displayOrder: true, isActive: true },
  });

  if (!schoolClass) {
    throw new NotFoundException('Class not found.');
  }

  if (user.role !== RoleCode.SUPER_ADMIN && schoolClass.schoolId !== user.schoolId) {
    throw new ForbiddenException('Cross-school class access is denied.');
  }

  if (isFullSchoolAdmin(user) || user.role === RoleCode.BILLING_STAFF) {
    return schoolClass;
  }

  if (!schoolClass.isActive) {
    throw new ForbiddenException('This class is currently inactive.');
  }

  if (user.role === RoleCode.VICE_PRINCIPAL) {
    if (!isVicePrincipalAllowedClass(schoolClass)) {
      throw new ForbiddenException('Vice Principal can only access classes from LKG to Class 8.');
    }
    return schoolClass;
  }

  if (user.role === RoleCode.SECRETARY) {
    if (!(user.assignedClassIds ?? []).includes(schoolClass.id)) {
      throw new ForbiddenException('Secretary Staff can only access their assigned classes.');
    }
    return schoolClass;
  }

  if (user.role === RoleCode.TEACHER) {
    if (!(user.assignedClassIds ?? []).includes(schoolClass.id)) {
      throw new ForbiddenException('Teachers can only access their assigned classes.');
    }
    return schoolClass;
  }

  const allowedSections = await getStudentOrParentSectionIds(prisma, user);
  if (allowedSections.length === 0) {
    throw new ForbiddenException('Access denied for this class.');
  }
  const hasSectionInClass = await prisma.section.findFirst({
    where: { id: { in: allowedSections }, classId: schoolClass.id },
    select: { id: true },
  });
  if (!hasSectionInClass) {
    throw new ForbiddenException('Access denied for this class.');
  }

  return schoolClass;
}

export async function assertStudentAccess(
  prisma: PrismaService,
  user: AuthUser,
  studentId: string,
  options?: { allowInactiveForStaff?: boolean },
): Promise<{
  id: string;
  schoolId: string;
  sectionId: string;
  academicYearId: string;
  fullName: string;
  classId: string;
}> {
  const student = await prisma.studentProfile.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      schoolId: true,
      sectionId: true,
      academicYearId: true,
      fullName: true,
      userId: true,
      isActive: true,
      section: {
        select: {
          classId: true,
          schoolClass: {
            select: { name: true, displayOrder: true, isActive: true },
          },
        },
      },
    },
  });

  if (!student || (!options?.allowInactiveForStaff && student.isActive === false)) {
    throw new NotFoundException('Student not found.');
  }

  if (user.role !== RoleCode.SUPER_ADMIN && student.schoolId !== user.schoolId) {
    throw new ForbiddenException('Cross-school student access is denied.');
  }

  if (user.role === RoleCode.STUDENT && student.userId !== user.userId) {
    throw new ForbiddenException('Students may only access their own records.');
  }

  if (user.role === RoleCode.PARENT && !user.linkedStudentIds.includes(student.id)) {
    throw new ForbiddenException('Parents may only access their linked children.');
  }

  if (user.role === RoleCode.TEACHER && !user.assignedSectionIds.includes(student.sectionId)) {
    throw new ForbiddenException('Teachers may only access students in their assigned classes.');
  }

  const classInfo = student.section?.schoolClass;
  const classId = student.section?.classId ?? '';

  if (user.role === RoleCode.VICE_PRINCIPAL) {
    if (!classInfo || !isVicePrincipalAllowedClass(classInfo)) {
      throw new ForbiddenException('Vice Principal can only access students from LKG to Class 8.');
    }
  }

  if (user.role === RoleCode.SECRETARY) {
    if (!classId || !(user.assignedClassIds ?? []).includes(classId)) {
      throw new ForbiddenException('Secretary Staff can only access students in their assigned classes.');
    }
  }

  return {
    id: student.id,
    schoolId: student.schoolId,
    sectionId: student.sectionId,
    academicYearId: student.academicYearId,
    fullName: student.fullName,
    classId,
  };
}

export async function assertSectionAccess(
  prisma: PrismaService,
  user: AuthUser,
  sectionId: string,
  subjectId?: string,
): Promise<{ id: string; schoolId: string; academicYearId: string; classId: string }> {
  const section = await prisma.section.findUnique({
    where: { id: sectionId },
    select: {
      id: true,
      schoolId: true,
      academicYearId: true,
      classId: true,
      classTeacherId: true,
      schoolClass: {
        select: { name: true, displayOrder: true, isActive: true },
      },
    },
  });

  if (!section) {
    throw new NotFoundException('Class section not found.');
  }

  if (user.role !== RoleCode.SUPER_ADMIN && section.schoolId !== user.schoolId) {
    throw new ForbiddenException('Cross-school section access is denied.');
  }

  if (user.role === RoleCode.VICE_PRINCIPAL) {
    if (!section.schoolClass?.isActive || !isVicePrincipalAllowedClass(section.schoolClass)) {
      throw new ForbiddenException('Vice Principal can only access classes from LKG to Class 8.');
    }
    return {
      id: section.id,
      schoolId: section.schoolId,
      academicYearId: section.academicYearId,
      classId: section.classId,
    };
  }

  if (user.role === RoleCode.SECRETARY) {
    if (!section.schoolClass?.isActive || !(user.assignedClassIds ?? []).includes(section.classId)) {
      throw new ForbiddenException('Secretary Staff can only access their assigned classes.');
    }
    return {
      id: section.id,
      schoolId: section.schoolId,
      academicYearId: section.academicYearId,
      classId: section.classId,
    };
  }

  if (user.role === RoleCode.TEACHER) {
    if (!user.staffId) {
      throw new ForbiddenException('Teacher profile is missing.');
    }

    const isClassTeacher = section.classTeacherId === user.staffId;
    const assignment = await prisma.staffAssignment.findFirst({
      where: {
        schoolId: section.schoolId,
        staffId: user.staffId,
        sectionId: section.id,
        ...(subjectId ? { OR: [{ subjectId }, { isClassTeacher: true }] } : {}),
      },
      select: { id: true },
    });

    if (!isClassTeacher && !assignment) {
      throw new ForbiddenException('You are not assigned to this class section or subject.');
    }
  }

  if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
    const allowedSections = await getStudentOrParentSectionIds(prisma, user);
    if (!allowedSections.includes(section.id)) {
      throw new ForbiddenException('Access denied for this class section.');
    }
  }

  return {
    id: section.id,
    schoolId: section.schoolId,
    academicYearId: section.academicYearId,
    classId: section.classId,
  };
}

export async function getStudentOrParentSectionIds(prisma: PrismaService, user: AuthUser): Promise<string[]> {
  if (user.linkedStudentIds.length === 0) return [];
  const students = await prisma.studentProfile.findMany({
    where: { id: { in: user.linkedStudentIds }, isActive: true, ...(user.schoolId ? { schoolId: user.schoolId } : {}) },
    select: { sectionId: true },
  });
  return Array.from(new Set(students.map((s) => s.sectionId)));
}
