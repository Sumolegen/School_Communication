import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminDashboardService } from '@modules/dashboard/admin-dashboard/admin-dashboard.service';
import { PrismaService } from '@config/prisma.service';
import { RoleCode } from '@shared/enums';
import { TenantGuard } from '@shared/guards/tenant.guard';
import { AuthUser } from '@shared/interfaces';
import { assertSectionAccess, assertStudentAccess, resolveEffectiveSchoolId } from '@shared/utils';

function mockContext(req: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => (() => undefined),
    getClass: () => class Dummy {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

describe('Tenant Isolation & Ownership Enforcement', () => {
  const reflector = new Reflector();
  const guard = new TenantGuard(reflector);

  const schoolAUser: AuthUser = {
    userId: 'user-1',
    schoolId: 'school-a',
    role: RoleCode.SCHOOL_ADMIN,
    permissions: [],
    phone: '9876543210',
    fullName: 'Admin A',
    linkedStudentIds: [],
    assignedSectionIds: [],
  };

  it('blocks requests attempting to query or mutate another schoolId', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    expect(() =>
      guard.canActivate(
        mockContext({ user: schoolAUser, query: { schoolId: 'school-b' }, params: {}, body: {} }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('allows requests scoped to the authenticated user schoolId', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const allowed = guard.canActivate(
      mockContext({ user: schoolAUser, query: { schoolId: 'school-a' }, params: {}, body: {} }),
    );
    expect(allowed).toBe(true);
  });

  it('resolveEffectiveSchoolId prevents cross-school spoofing for non-super-admin', () => {
    expect(resolveEffectiveSchoolId(schoolAUser)).toBe('school-a');
    expect(() => resolveEffectiveSchoolId(schoolAUser, 'school-b')).toThrow(ForbiddenException);
  });

  it('assertStudentAccess enforces parent-child linkage and school isolation', async () => {
    const prismaMock = {
      studentProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'stu-1',
          schoolId: 'school-a',
          sectionId: 'sec-1',
          academicYearId: 'ay-1',
          fullName: 'Aarav',
          userId: 'stu-user-1',
        }),
      },
    } as unknown as PrismaService;

    const parentWithLink: AuthUser = {
      ...schoolAUser,
      role: RoleCode.PARENT,
      linkedStudentIds: ['stu-1'],
    };
    const parentWithoutLink: AuthUser = {
      ...schoolAUser,
      role: RoleCode.PARENT,
      linkedStudentIds: ['stu-other'],
    };

    await expect(assertStudentAccess(prismaMock, parentWithLink, 'stu-1')).resolves.toMatchObject({
      id: 'stu-1',
    });
    await expect(assertStudentAccess(prismaMock, parentWithoutLink, 'stu-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('assertSectionAccess enforces teacher assignment boundaries', async () => {
    const prismaMock = {
      section: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'sec-1',
          schoolId: 'school-a',
          academicYearId: 'ay-1',
          classTeacherId: 'staff-other',
        }),
      },
      staffAssignment: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;

    const unassignedTeacher: AuthUser = {
      ...schoolAUser,
      role: RoleCode.TEACHER,
      staffId: 'staff-1',
      assignedSectionIds: ['sec-2'],
    };

    await expect(assertSectionAccess(prismaMock, unassignedTeacher, 'sec-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('TenantGuard populates SUPER_ADMIN schoolId from valid x-school-id header only', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const targetSchoolUuid = '15fab2da-cd8b-46ba-a323-dd110dca9bc9';
    const superAdmin: AuthUser = {
      ...schoolAUser,
      userId: 'super-1',
      schoolId: null,
      role: RoleCode.SUPER_ADMIN,
      fullName: 'Super Admin',
    };

    expect(
      guard.canActivate(
        mockContext({
          user: superAdmin,
          headers: { 'x-school-id': targetSchoolUuid },
          query: {},
          params: {},
          body: {},
        }),
      ),
    ).toBe(true);
    expect(superAdmin.schoolId).toBe(targetSchoolUuid);

    const invalidHeaderSuperAdmin: AuthUser = {
      ...superAdmin,
      schoolId: null,
    };
    expect(
      guard.canActivate(
        mockContext({
          user: invalidHeaderSuperAdmin,
          headers: { 'x-school-id': 'not-a-uuid' },
          query: {},
          params: {},
          body: {},
        }),
      ),
    ).toBe(true);
    expect(invalidHeaderSuperAdmin.schoolId).toBeNull();

    const regularAdmin: AuthUser = { ...schoolAUser };
    expect(
      guard.canActivate(
        mockContext({
          user: regularAdmin,
          headers: { 'x-school-id': targetSchoolUuid },
          query: {},
          params: {},
          body: {},
        }),
      ),
    ).toBe(true);
    expect(regularAdmin.schoolId).toBe('school-a');
  });

  it('AdminDashboardService includes active school overview details for SUPER_ADMIN', async () => {
    const targetSchoolUuid = '15fab2da-cd8b-46ba-a323-dd110dca9bc9';
    const prismaMock = {
      school: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: targetSchoolUuid,
            schoolCode: 'DEMO01',
            name: 'Demo School',
            _count: { students: 12, users: 8, classes: 4 },
          },
        ]),
      },
      user: {
        count: jest.fn().mockResolvedValue(8),
      },
      studentProfile: {
        count: jest.fn().mockResolvedValue(12),
      },
      staffProfile: {
        count: jest.fn().mockResolvedValue(5),
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: 'stf-prin-1',
            userId: 'usr-prin-1',
            employeeCode: 'PRIN-001',
            designation: 'Principal',
            qualification: 'Ph.D.',
            user: {
              id: 'usr-prin-1',
              fullName: 'Dr. Sumathi',
              phone: '9876543210',
              email: 'principal@demo.edu',
            },
          })
          .mockResolvedValueOnce({
            id: 'stf-vp-1',
            userId: 'usr-vp-1',
            employeeCode: 'VP-001',
            designation: 'Vice Principal',
            qualification: 'M.Ed.',
            user: {
              id: 'usr-vp-1',
              fullName: 'Rajesh Menon',
              phone: '9876543220',
              email: 'vp@demo.edu',
            },
            reportsTo: { user: { fullName: 'Dr. Sumathi' } },
          }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      schoolClass: {
        count: jest.fn().mockResolvedValue(4),
        findMany: jest.fn().mockResolvedValue([]),
      },
      section: {
        count: jest.fn().mockResolvedValue(6),
      },
      attendanceRecord: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      announcement: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      event: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      notification: {
        count: jest.fn().mockResolvedValue(2),
      },
      auditLog: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as unknown as PrismaService;

    const service = new AdminDashboardService(prismaMock);
    const superAdmin: AuthUser = {
      ...schoolAUser,
      userId: 'super-1',
      schoolId: targetSchoolUuid,
      role: RoleCode.SUPER_ADMIN,
      fullName: 'Super Admin',
    };

    const summary = await service.getSummary(superAdmin);
    expect(summary).toMatchObject({
      role: RoleCode.SUPER_ADMIN,
      platformMetrics: {
        totalSchools: 1,
        activeSchools: 1,
        totalUsers: 8,
        totalStudents: 12,
      },
      counts: {
        studentCount: 12,
        parentCount: 8,
        teacherCount: 5,
        staffCount: 5,
        classCount: 4,
        sectionCount: 6,
        unreadNotificationsCount: 2,
      },
      hierarchyOverview: {
        principal: {
          id: 'stf-prin-1',
          userId: 'usr-prin-1',
          employeeCode: 'PRIN-001',
          fullName: 'Dr. Sumathi',
          phone: '9876543210',
          email: 'principal@demo.edu',
          designation: 'Principal',
          qualification: 'Ph.D.',
        },
        vicePrincipal: {
          id: 'stf-vp-1',
          userId: 'usr-vp-1',
          employeeCode: 'VP-001',
          fullName: 'Rajesh Menon',
          phone: '9876543220',
          email: 'vp@demo.edu',
          designation: 'Vice Principal',
          qualification: 'M.Ed.',
          reportsToName: 'Dr. Sumathi',
        },
        secretaries: [],
      },
    });
  });
});
