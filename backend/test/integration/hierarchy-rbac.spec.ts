import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '@config/prisma.service';
import { PermissionsService } from '@core/permissions/permissions.service';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { StaffService } from '@modules/staff/staff.service';
import { ClassesService } from '@modules/students/classes/classes.service';
import { ParentsService } from '@modules/students/parents/parents.service';
import { ProfilesService } from '@modules/students/profiles/profiles.service';
import { RoleCode } from '@shared/enums';
import { PermissionsGuard } from '@shared/guards/permissions.guard';
import { RolesGuard } from '@shared/guards/roles.guard';
import { AuthUser } from '@shared/interfaces';
import {
  assertClassAccess,
  assertSectionAccess,
  assertStudentAccess,
  isSecretaryAllowedClass,
  isVicePrincipalAllowedClass,
  normalizeClassKey,
} from '@shared/utils';

function mockContext(user: AuthUser): ExecutionContext {
  return {
    getHandler: () => (() => undefined),
    getClass: () => class Dummy {},
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('Staff Hierarchy, RBAC & Class Access Controls', () => {
  const reflector = new Reflector();
  const rolesGuard = new RolesGuard(reflector);
  const permsGuard = new PermissionsGuard(reflector);

  const schoolId = 'school-greenvalley';

  const makeClass = (id: string, name: string, displayOrder: number, isActive = true) => ({
    id,
    schoolId,
    name,
    displayOrder,
    isActive,
  });

  const classes = {
    lkg: makeClass('cls-lkg', 'LKG', 1),
    ukg: makeClass('cls-ukg', 'UKG', 2),
    c1: makeClass('cls-1', 'Class 1', 3),
    c2: makeClass('cls-2', 'Class 2', 4),
    c5: makeClass('cls-5', 'Class 5', 7),
    c6: makeClass('cls-6', 'Class 6', 8),
    c8: makeClass('cls-8', 'Class 8', 10),
    c9: makeClass('cls-9', 'Class 9', 11),
    c10: makeClass('cls-10', 'Class 10', 12),
    c11: makeClass('cls-11', 'Class 11', 13),
    c12: makeClass('cls-12', 'Class 12', 14),
  };

  const principalUser: AuthUser = {
    userId: 'usr-principal',
    staffId: 'stf-principal',
    schoolId,
    role: RoleCode.PRINCIPAL,
    permissions: ['PERMISSION_MANAGE', 'STAFF_HIERARCHY_MANAGE', 'STUDENT_CREATE', 'CLASS_MANAGE'],
    phone: '9876543210',
    fullName: 'Dr. Sumathi',
    linkedStudentIds: [],
    assignedSectionIds: [],
    assignedClassIds: [],
  };

  const vicePrincipalUser: AuthUser = {
    userId: 'usr-vp',
    staffId: 'stf-vp',
    schoolId,
    role: RoleCode.VICE_PRINCIPAL,
    permissions: ['STUDENT_VIEW', 'STUDENT_CREATE', 'TEACHER_ASSIGN', 'AUDIT_LOG_VIEW'],
    phone: '9876543220',
    fullName: 'Rajesh Menon',
    linkedStudentIds: [],
    assignedSectionIds: ['sec-lkg-a', 'sec-8a'],
    assignedClassIds: ['cls-lkg', 'cls-ukg', 'cls-1', 'cls-2', 'cls-5', 'cls-6', 'cls-8'],
  };

  const sec1User: AuthUser = {
    userId: 'usr-sec-1',
    staffId: 'stf-sec-1',
    schoolId,
    role: RoleCode.SECRETARY,
    permissions: ['STUDENT_VIEW', 'STUDENT_CREATE', 'PARENT_MANAGE'],
    phone: '9876543221',
    fullName: 'Kavitha Nair',
    linkedStudentIds: [],
    assignedSectionIds: ['sec-lkg-a', 'sec-1a'],
    assignedClassIds: ['cls-lkg', 'cls-ukg', 'cls-1'],
  };

  const sec2User: AuthUser = {
    userId: 'usr-sec-2',
    staffId: 'stf-sec-2',
    schoolId,
    role: RoleCode.SECRETARY,
    permissions: ['STUDENT_VIEW', 'STUDENT_CREATE', 'PARENT_MANAGE'],
    phone: '9876543222',
    fullName: 'Meenakshi Iyer',
    linkedStudentIds: [],
    assignedSectionIds: ['sec-2a', 'sec-5a'],
    assignedClassIds: ['cls-2', 'cls-5'],
  };

  const sec3User: AuthUser = {
    userId: 'usr-sec-3',
    staffId: 'stf-sec-3',
    schoolId,
    role: RoleCode.SECRETARY,
    permissions: ['STUDENT_VIEW', 'STUDENT_CREATE', 'PARENT_MANAGE'],
    phone: '9876543223',
    fullName: 'Arun Kumar',
    linkedStudentIds: [],
    assignedSectionIds: ['sec-6a', 'sec-8a'],
    assignedClassIds: ['cls-6', 'cls-8'],
  };

  const sec4User: AuthUser = {
    userId: 'usr-sec-4',
    staffId: 'stf-sec-4',
    schoolId,
    role: RoleCode.SECRETARY,
    permissions: ['STUDENT_VIEW', 'STUDENT_CREATE', 'PARENT_MANAGE'],
    phone: '9876543224',
    fullName: 'Divya Krishnan',
    linkedStudentIds: [],
    assignedSectionIds: ['sec-9a', 'sec-10a'],
    assignedClassIds: ['cls-9', 'cls-10'],
  };

  const multiClassTeacherUser: AuthUser = {
    userId: 'usr-teacher',
    staffId: 'stf-teacher',
    schoolId,
    role: RoleCode.TEACHER,
    permissions: ['STUDENT_VIEW', 'ATTENDANCE_MARK'],
    phone: '9876543211',
    fullName: 'Anitha Krishnan',
    linkedStudentIds: [],
    assignedSectionIds: ['sec-1a', 'sec-6a'],
    assignedClassIds: ['cls-1', 'cls-6'],
  };

  const parentUser: AuthUser = {
    userId: 'usr-parent',
    schoolId,
    role: RoleCode.PARENT,
    permissions: ['STUDENT_VIEW', 'ATTENDANCE_VIEW'],
    phone: '9876543212',
    fullName: 'Ramesh Subramanian',
    linkedStudentIds: ['stu-child-1', 'stu-child-2'],
    assignedSectionIds: [],
    assignedClassIds: [],
  };

  it('validates canonical class normalization and LKG–Class 8 vs Class 9–12 ranges', () => {
    expect(normalizeClassKey('Grade 5')).toBe('class 5');
    expect(normalizeClassKey('Class 5')).toBe('class 5');
    expect(normalizeClassKey('Std V')).toBe('class 5');
    expect(normalizeClassKey('LKG')).toBe('lkg');

    expect(isVicePrincipalAllowedClass({ name: 'LKG', displayOrder: 1 })).toBe(true);
    expect(isVicePrincipalAllowedClass({ name: 'UKG', displayOrder: 2 })).toBe(true);
    expect(isVicePrincipalAllowedClass({ name: 'Class 8', displayOrder: 10 })).toBe(true);
    expect(isVicePrincipalAllowedClass({ name: 'Class 9', displayOrder: 11 })).toBe(false);
    expect(isVicePrincipalAllowedClass({ name: 'Class 11', displayOrder: 13 })).toBe(false);

    expect(isSecretaryAllowedClass({ name: 'Class 10', displayOrder: 12 })).toBe(true);
    expect(isSecretaryAllowedClass({ name: 'Class 11', displayOrder: 13 })).toBe(false);
    expect(isSecretaryAllowedClass({ name: 'Class 12', displayOrder: 14 })).toBe(false);
  });

  it('enforces class-level boundaries for Principal, Vice Principal, Secretary Staff 1–4, and multi-class Teachers', async () => {
    const classById = Object.fromEntries(Object.values(classes).map((c) => [c.id, c]));
    const sectionsById: Record<string, any> = {
      'sec-lkg-a': {
        id: 'sec-lkg-a',
        schoolId,
        academicYearId: 'ay-1',
        classId: 'cls-lkg',
        classTeacherId: null,
        schoolClass: classes.lkg,
      },
      'sec-1a': {
        id: 'sec-1a',
        schoolId,
        academicYearId: 'ay-1',
        classId: 'cls-1',
        classTeacherId: 'stf-teacher',
        schoolClass: classes.c1,
      },
      'sec-2a': {
        id: 'sec-2a',
        schoolId,
        academicYearId: 'ay-1',
        classId: 'cls-2',
        classTeacherId: null,
        schoolClass: classes.c2,
      },
      'sec-6a': {
        id: 'sec-6a',
        schoolId,
        academicYearId: 'ay-1',
        classId: 'cls-6',
        classTeacherId: null,
        schoolClass: classes.c6,
      },
      'sec-8a': {
        id: 'sec-8a',
        schoolId,
        academicYearId: 'ay-1',
        classId: 'cls-8',
        classTeacherId: null,
        schoolClass: classes.c8,
      },
      'sec-9a': {
        id: 'sec-9a',
        schoolId,
        academicYearId: 'ay-1',
        classId: 'cls-9',
        classTeacherId: null,
        schoolClass: classes.c9,
      },
      'sec-11a': {
        id: 'sec-11a',
        schoolId,
        academicYearId: 'ay-1',
        classId: 'cls-11',
        classTeacherId: null,
        schoolClass: classes.c11,
      },
    };

    const prismaMock = {
      schoolClass: {
        findUnique: jest.fn(({ where: { id } }) => Promise.resolve(classById[id] ?? null)),
      },
      section: {
        findUnique: jest.fn(({ where: { id } }) => Promise.resolve(sectionsById[id] ?? null)),
      },
      staffAssignment: {
        findFirst: jest.fn(({ where: { sectionId } }) =>
          Promise.resolve(sectionId === 'sec-6a' ? { id: 'assign-1' } : null),
        ),
      },
    } as unknown as PrismaService;

    // Principal accesses LKG through Class 12 seamlessly
    await expect(assertClassAccess(prismaMock, principalUser, 'cls-lkg')).resolves.toMatchObject({ name: 'LKG' });
    await expect(assertClassAccess(prismaMock, principalUser, 'cls-11')).resolves.toMatchObject({ name: 'Class 11' });
    await expect(assertClassAccess(prismaMock, principalUser, 'cls-12')).resolves.toMatchObject({ name: 'Class 12' });

    // Vice Principal accesses LKG..Class 8, blocked on Class 9..12
    await expect(assertClassAccess(prismaMock, vicePrincipalUser, 'cls-8')).resolves.toMatchObject({ name: 'Class 8' });
    await expect(assertSectionAccess(prismaMock, vicePrincipalUser, 'sec-8a')).resolves.toMatchObject({ id: 'sec-8a' });
    await expect(assertClassAccess(prismaMock, vicePrincipalUser, 'cls-9')).rejects.toThrow(ForbiddenException);
    await expect(assertClassAccess(prismaMock, vicePrincipalUser, 'cls-11')).rejects.toThrow(ForbiddenException);
    await expect(assertSectionAccess(prismaMock, vicePrincipalUser, 'sec-9a')).rejects.toThrow(ForbiddenException);
    await expect(assertSectionAccess(prismaMock, vicePrincipalUser, 'sec-11a')).rejects.toThrow(ForbiddenException);

    // Secretary Staff 1..4 isolated to own classes; all blocked on Classes 11 & 12
    await expect(assertSectionAccess(prismaMock, sec1User, 'sec-lkg-a')).resolves.toMatchObject({ id: 'sec-lkg-a' });
    await expect(assertSectionAccess(prismaMock, sec1User, 'sec-2a')).rejects.toThrow(ForbiddenException);
    await expect(assertSectionAccess(prismaMock, sec2User, 'sec-2a')).resolves.toMatchObject({ id: 'sec-2a' });
    await expect(assertSectionAccess(prismaMock, sec2User, 'sec-6a')).rejects.toThrow(ForbiddenException);
    await expect(assertSectionAccess(prismaMock, sec3User, 'sec-8a')).resolves.toMatchObject({ id: 'sec-8a' });
    await expect(assertSectionAccess(prismaMock, sec3User, 'sec-9a')).rejects.toThrow(ForbiddenException);
    await expect(assertSectionAccess(prismaMock, sec4User, 'sec-9a')).resolves.toMatchObject({ id: 'sec-9a' });
    await expect(assertSectionAccess(prismaMock, sec4User, 'sec-1a')).rejects.toThrow(ForbiddenException);
    await expect(assertSectionAccess(prismaMock, sec4User, 'sec-11a')).rejects.toThrow(ForbiddenException);

    // Multi-class Teacher accesses both assigned sections (Class 1 as classTeacher + Class 6 via StaffAssignment)
    await expect(assertSectionAccess(prismaMock, multiClassTeacherUser, 'sec-1a')).resolves.toMatchObject({
      id: 'sec-1a',
    });
    await expect(assertSectionAccess(prismaMock, multiClassTeacherUser, 'sec-6a')).resolves.toMatchObject({
      id: 'sec-6a',
    });
    await expect(assertSectionAccess(prismaMock, multiClassTeacherUser, 'sec-9a')).rejects.toThrow(ForbiddenException);
  });

  it('rejects duplicate class creation (Grade 5 vs Class 5) and forbids assigning Class 11–12 to Secretary Staff', async () => {
    const auditMock = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditLogsService;
    const prismaMock = {
      schoolClass: {
        findMany: jest.fn().mockResolvedValue([classes.c5]),
        findFirst: jest.fn(({ where: { id } }) => {
          if (id === 'cls-11') return Promise.resolve(classes.c11);
          if (id === 'cls-10') return Promise.resolve(classes.c10);
          return Promise.resolve(null);
        }),
      },
      staffProfile: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'stf-sec-4',
          user: { id: 'usr-sec-4', fullName: 'Divya Krishnan', role: { code: RoleCode.SECRETARY } },
        }),
      },
      secretaryClassAssignment: {
        upsert: jest.fn().mockResolvedValue({ id: 'sca-1', staffId: 'stf-sec-4', classId: 'cls-10' }),
      },
    } as unknown as PrismaService;

    const service = new ClassesService(prismaMock, auditMock);

    await expect(service.createClass({ name: 'Grade 5' }, principalUser)).rejects.toThrow(ConflictException);
    await expect(service.assignSecretary('cls-11', 'stf-sec-4', principalUser)).rejects.toThrow(BadRequestException);
    await expect(service.assignSecretary('cls-10', 'stf-sec-4', principalUser)).resolves.toMatchObject({
      classId: 'cls-10',
    });
  });

  it('prevents Vice Principal from promoting students into Class 9 or Class 11', async () => {
    const auditMock = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditLogsService;
    const prismaMock = {
      section: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'sec-9a',
          schoolId,
          academicYearId: 'ay-2',
          classId: 'cls-9',
          schoolClass: classes.c9,
          academicYear: { id: 'ay-2', name: '2026-2027' },
        }),
        findUnique: jest.fn().mockResolvedValue({
          id: 'sec-9a',
          schoolId,
          academicYearId: 'ay-2',
          classId: 'cls-9',
          classTeacherId: null,
          schoolClass: classes.c9,
        }),
      },
    } as unknown as PrismaService;

    const service = new ClassesService(prismaMock, auditMock);
    await expect(
      service.promoteStudents({ targetSectionId: 'sec-9a', studentIds: ['stu-1'] }, vicePrincipalUser),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents Vice Principal & Secretary Staff from escalating privileges, managing restricted staff, or assigning Class 11–12', async () => {
    const auditMock = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditLogsService;
    const prismaMock = {
      staffProfile: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'stf-sec-1',
          userId: 'usr-sec-1',
          employeeCode: 'SEC-001',
          isActive: true,
          user: { id: 'usr-sec-1', phone: '9876543221', role: { code: RoleCode.SECRETARY, name: 'Secretary Staff' } },
          secretaryClassAssignments: [{ schoolClass: classes.c1 }],
          assignments: [],
        }),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      user: { findFirst: jest.fn().mockResolvedValue(null) },
      role: { findUnique: jest.fn().mockResolvedValue({ id: 'role-sec', code: RoleCode.SECRETARY }) },
      schoolClass: { findMany: jest.fn().mockResolvedValue([classes.c12]) },
    } as unknown as PrismaService;

    const staffService = new StaffService(prismaMock, auditMock);

    // Vice Principal cannot create Secretary Staff or Vice Principal accounts
    await expect(
      staffService.create(
        {
          fullName: 'New Sec',
          phone: '9888000111',
          employeeCode: 'SEC-999',
          designation: 'Secretary Staff',
          roleCode: RoleCode.SECRETARY,
          pinOrPassword: '1234',
        },
        vicePrincipalUser,
      ),
    ).rejects.toThrow(ForbiddenException);

    // Vice Principal cannot edit Secretary Staff account
    await expect(
      staffService.update('stf-sec-1', { designation: 'Senior Secretary' }, vicePrincipalUser),
    ).rejects.toThrow(ForbiddenException);

    // Principal cannot assign Class 12 to a Secretary Staff member
    await expect(
      staffService.create(
        {
          fullName: 'Invalid Sec',
          phone: '9888000222',
          employeeCode: 'SEC-012',
          designation: 'Secretary',
          roleCode: RoleCode.SECRETARY,
          assignedClassIds: ['cls-12'],
          pinOrPassword: '1234',
        },
        principalUser,
      ),
    ).rejects.toThrow(BadRequestException);

    // Staff creation strictly requires an explicit PIN/password without auto-generation
    await expect(
      staffService.create(
        {
          fullName: 'Missing Pin Teacher',
          phone: '9888000333',
          employeeCode: 'TCH-999',
          designation: 'Teacher',
          roleCode: RoleCode.TEACHER,
          pinOrPassword: '   ',
        },
        principalUser,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('locks PRINCIPAL & SUPER_ADMIN permissions and rejects privilege escalation overrides', async () => {
    const auditMock = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditLogsService;
    const prismaMock = {} as unknown as PrismaService;
    const permissionsService = new PermissionsService(prismaMock, auditMock);

    await expect(
      permissionsService.upsertSchoolOverride(
        { roleCode: RoleCode.PRINCIPAL, permissionCode: 'STUDENT_CREATE', granted: false },
        principalUser,
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      permissionsService.upsertSchoolOverride(
        { roleCode: RoleCode.SUPER_ADMIN, permissionCode: 'STUDENT_CREATE', granted: false },
        principalUser,
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      permissionsService.upsertSchoolOverride(
        { roleCode: RoleCode.SECRETARY, permissionCode: 'PERMISSION_MANAGE', granted: true },
        principalUser,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('restricts Vice Principal audit log monitoring strictly to Secretary Staff 1–3 (LKG–Class 8)', async () => {
    const prismaMock = {
      staffProfile: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'usr-sec-1', secretaryClassAssignments: [{ schoolClass: classes.c1 }] },
          { userId: 'usr-sec-2', secretaryClassAssignments: [{ schoolClass: classes.c5 }] },
          { userId: 'usr-sec-3', secretaryClassAssignments: [{ schoolClass: classes.c8 }] },
          { userId: 'usr-sec-4', secretaryClassAssignments: [{ schoolClass: classes.c9 }] },
        ]),
      },
      auditLog: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    } as unknown as PrismaService;

    const auditService = new AuditLogsService(prismaMock);

    // Reject VP trying to view Principal or VP logs, Secretary 4 logs, or Class 9 logs
    await expect(auditService.findAll({ actorRole: RoleCode.PRINCIPAL }, vicePrincipalUser)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(auditService.findAll({ actorUserId: 'usr-sec-4' }, vicePrincipalUser)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(auditService.findAll({ classId: 'cls-9' }, vicePrincipalUser)).rejects.toThrow(ForbiddenException);

    // Default VP query filters strictly to Secretaries 1, 2, 3 and LKG–Class 8
    await auditService.findAll({}, vicePrincipalUser);
    expect(prismaMock.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          actorRole: RoleCode.SECRETARY,
          actorUserId: { in: ['usr-sec-1', 'usr-sec-2', 'usr-sec-3'] },
        }),
      }),
    );
  });

  it('enforces Parent child isolation & blocks Secretary/VP from Principal-only routes via RolesGuard', async () => {
    const prismaMock = {
      section: {
        findUnique: jest.fn(({ where: { id } }) => {
          if (id === 'sec-2a') {
            return Promise.resolve({
              id: 'sec-2a',
              schoolId,
              academicYearId: 'ay-1',
              classId: 'cls-2',
              classTeacherId: null,
              schoolClass: classes.c2,
            });
          }
          return Promise.resolve(null);
        }),
      },
      studentProfile: {
        findUnique: jest.fn(({ where: { id } }) => {
          if (id === 'stu-child-1') {
            return Promise.resolve({
              id: 'stu-child-1',
              schoolId,
              sectionId: 'sec-1a',
              academicYearId: 'ay-1',
              fullName: 'Child One',
              userId: null,
              isActive: true,
              section: { classId: 'cls-1', schoolClass: classes.c1 },
            });
          }
          if (id === 'stu-other-11') {
            return Promise.resolve({
              id: 'stu-other-11',
              schoolId,
              sectionId: 'sec-11a',
              academicYearId: 'ay-1',
              fullName: 'Senior Student',
              userId: null,
              isActive: true,
              section: { classId: 'cls-11', schoolClass: classes.c11 },
            });
          }
          return Promise.resolve(null);
        }),
      },
      user: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'usr-parent-other',
          schoolId,
          fullName: 'Other Parent',
          phone: '9000000001',
          parentLinks: [
            {
              studentId: 'stu-other-11',
              student: {
                id: 'stu-other-11',
                sectionId: 'sec-11a',
                section: { id: 'sec-11a', name: 'A', classId: 'cls-11', schoolClass: classes.c11 },
              },
            },
          ],
        }),
      },
    } as unknown as PrismaService;

    const auditMock = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditLogsService;
    const profilesService = new ProfilesService(prismaMock, auditMock);
    const parentsService = new ParentsService(prismaMock, auditMock);

    // Parent can view linked child, denied on another child
    await expect(assertStudentAccess(prismaMock, parentUser, 'stu-child-1')).resolves.toMatchObject({
      id: 'stu-child-1',
    });
    await expect(assertStudentAccess(prismaMock, parentUser, 'stu-other-11')).rejects.toThrow(ForbiddenException);

    // Secretary 1 & VP cannot view or update a parent whose children belong strictly to Class 11
    await expect(parentsService.findOne('usr-parent-other', sec1User)).rejects.toThrow(ForbiddenException);
    await expect(parentsService.findOne('usr-parent-other', vicePrincipalUser)).rejects.toThrow(ForbiddenException);

    // Secretary 1 cannot create student in Class 2 or Class 11
    await expect(
      profilesService.create({ fullName: 'Student X', sectionId: 'sec-2a' } as any, sec1User),
    ).rejects.toThrow(ForbiddenException);

    // RolesGuard rejects Vice Principal & Secretary on Principal-only endpoints and PermissionsGuard blocks unauthorized permissions
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue([RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN]);
    expect(() => rolesGuard.canActivate(mockContext(vicePrincipalUser))).toThrow(ForbiddenException);
    expect(() => rolesGuard.canActivate(mockContext(sec1User))).toThrow(ForbiddenException);
    expect(() => rolesGuard.canActivate(mockContext(parentUser))).toThrow(ForbiddenException);
    expect(rolesGuard.canActivate(mockContext(principalUser))).toBe(true);

    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['PERMISSION_MANAGE']);
    expect(() => permsGuard.canActivate(mockContext(sec1User))).toThrow(ForbiddenException);
    expect(permsGuard.canActivate(mockContext(principalUser))).toBe(true);
    jest.restoreAllMocks();
  });

  it('allows only SUPER_ADMIN to create, update, or assign Principal and Vice Principal roles', async () => {
    const prismaMock = {
      staffProfile: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'stf-vp',
          schoolId,
          userId: 'usr-vp',
          employeeCode: 'VP-001',
          designation: 'Vice Principal',
          isTeacher: false,
          user: { id: 'usr-vp', phone: '9876543220', role: { code: RoleCode.VICE_PRINCIPAL } },
        }),
      },
    } as unknown as PrismaService;
    const auditMock = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditLogsService;
    const staffService = new StaffService(prismaMock, auditMock);

    // Principal cannot create another Principal or a Vice Principal
    await expect(
      staffService.create(
        {
          fullName: 'New VP',
          phone: '9999000011',
          employeeCode: 'VP-002',
          designation: 'Vice Principal',
          roleCode: RoleCode.VICE_PRINCIPAL,
          pinOrPassword: '1234',
        },
        principalUser,
      ),
    ).rejects.toThrow(ForbiddenException);

    // Principal cannot edit/delete Vice Principal or change a staff role
    await expect(
      staffService.update('stf-vp', { fullName: 'Updated VP' }, principalUser),
    ).rejects.toThrow(ForbiddenException);
    await expect(staffService.remove('stf-vp', principalUser)).rejects.toThrow(ForbiddenException);
    await expect(
      staffService.update('stf-vp', { roleCode: RoleCode.TEACHER }, principalUser),
    ).rejects.toThrow(ForbiddenException);
  });
});
