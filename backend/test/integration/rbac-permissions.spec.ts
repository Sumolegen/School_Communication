import { BadRequestException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '@config/prisma.service';
import { CoreNotificationsService } from '@core/notifications/notifications.service';
import { MarksService } from '@modules/academics/marks/marks.service';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { BillingController } from '@modules/billing/controllers/billing.controller';
import { ParentCommunicationService } from '@modules/communication/parent-communication/parent-communication.service';
import { StaffService } from '@modules/staff/staff.service';
import { ParentsService } from '@modules/students/parents/parents.service';
import { ROLES_KEY } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { PermissionsGuard } from '@shared/guards/permissions.guard';
import { RolesGuard } from '@shared/guards/roles.guard';
import { AuthUser } from '@shared/interfaces';
import {
  calculatePercentage,
  decryptCredentialSecret,
  encryptCredentialSecret,
  resolveGrade,
  sortBySearchPrefix,
} from '@shared/utils';

function mockContext(user: AuthUser): ExecutionContext {
  return {
    getHandler: () => (() => undefined),
    getClass: () => class Dummy {},
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('RBAC, Permissions, Messaging Controls, and Grading Rules', () => {
  const reflector = new Reflector();

  it('RolesGuard and PermissionsGuard reject unauthorized roles/permissions', () => {
    const rolesGuard = new RolesGuard(reflector);
    const permsGuard = new PermissionsGuard(reflector);

    const parentUser: AuthUser = {
      userId: 'parent-1',
      schoolId: 'school-a',
      role: RoleCode.PARENT,
      permissions: ['STUDENT_VIEW', 'MESSAGE_SEND'],
      phone: '9876543212',
      fullName: 'Parent',
      linkedStudentIds: ['stu-1'],
      assignedSectionIds: [],
    };

    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce([RoleCode.SCHOOL_ADMIN]);
    expect(() => rolesGuard.canActivate(mockContext(parentUser))).toThrow(ForbiddenException);

    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(['CIRCULAR_PUBLISH']);
    expect(() => permsGuard.canActivate(mockContext(parentUser))).toThrow(ForbiddenException);
  });

  it('ParentCommunicationService blocks parent replies when one-way broadcast mode is active', async () => {
    const prismaMock = {
      school: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'school-a',
          messagingBroadcastOnly: true,
          messagingStartHour: null,
          messagingEndHour: null,
        }),
      },
    } as unknown as PrismaService;

    const notificationsMock = { dispatchToUsers: jest.fn() } as unknown as CoreNotificationsService;
    const service = new ParentCommunicationService(prismaMock, notificationsMock);

    const parentUser: AuthUser = {
      userId: 'parent-1',
      schoolId: 'school-a',
      role: RoleCode.PARENT,
      permissions: ['MESSAGE_SEND'],
      phone: '9876543212',
      fullName: 'Parent',
      linkedStudentIds: ['stu-1'],
      assignedSectionIds: [],
    };

    await expect(
      service.sendMessage({ threadId: 'thread-1', body: 'Hello teacher' }, parentUser),
    ).rejects.toThrow(ForbiddenException);
  });

  it('MarksService rejects marks exceeding maxMarks and resolves grade/percentage accurately', async () => {
    expect(calculatePercentage(85, 100)).toBe(85);
    expect(
      resolveGrade(85, [
        { gradeLabel: 'A+', minPercentage: 90, maxPercentage: 100 },
        { gradeLabel: 'A', minPercentage: 80, maxPercentage: 89.99 },
      ]),
    ).toBe('A');

    const prismaMock = {
      assessment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'assm-1',
          schoolId: 'school-a',
          sectionId: 'sec-1',
          subjectId: 'sub-1',
          maxMarks: 50,
          passMarks: 18,
          subject: { name: 'Math' },
          examTerm: { name: 'Unit Test 1' },
        }),
      },
      section: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'sec-1',
          schoolId: 'school-a',
          academicYearId: 'ay-1',
          classTeacherId: 'staff-1',
        }),
      },
      staffAssignment: { findFirst: jest.fn().mockResolvedValue({ id: 'assign-1' }) },
      studentProfile: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'stu-1', fullName: 'Aarav', userId: null, parentLinks: [] },
        ]),
      },
      gradeScale: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const notificationsMock = { dispatchToUsers: jest.fn() } as unknown as CoreNotificationsService;
    const service = new MarksService(prismaMock, notificationsMock);

    const teacherUser: AuthUser = {
      userId: 'teacher-1',
      schoolId: 'school-a',
      role: RoleCode.TEACHER,
      permissions: ['MARKS_ENTER'],
      phone: '9876543211',
      fullName: 'Teacher',
      staffId: 'staff-1',
      linkedStudentIds: [],
      assignedSectionIds: ['sec-1'],
    };

    await expect(
      service.bulkEnterMarks(
        { assessmentId: 'assm-1', entries: [{ studentId: 'stu-1', marksObtained: 65 }] },
        teacherUser,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('MarksService.listMarks restricts TEACHER results to assignedSectionIds even when termId is passed', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prismaMock = {
      examMark: { findMany },
    } as unknown as PrismaService;
    const notificationsMock = { dispatchToUsers: jest.fn() } as unknown as CoreNotificationsService;
    const service = new MarksService(prismaMock, notificationsMock);

    const teacherUser: AuthUser = {
      userId: 'teacher-1',
      schoolId: 'school-a',
      role: RoleCode.TEACHER,
      permissions: ['MARKS_VIEW'],
      phone: '9876543211',
      fullName: 'Anu',
      staffId: 'staff-1',
      linkedStudentIds: [],
      assignedSectionIds: ['sec-3b'],
    };

    await service.listMarks(teacherUser, { termId: 'term-1' });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          schoolId: 'school-a',
          student: { isActive: true, sectionId: { in: ['sec-3b'] } },
          assessment: { examTermId: 'term-1', sectionId: { in: ['sec-3b'] } },
        }),
      }),
    );
  });

  it('StaffService.findAll scopes TEACHER directory to teachers handling the same assignedSectionIds', async () => {
    const prismaMock = {
      staffProfile: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'staff-anu',
            userId: 'user-anu',
            isTeacher: true,
            user: { role: { code: RoleCode.TEACHER } },
            staffAssignments: [{ sectionId: 'sec-3b' }],
            classTeacherSections: [{ id: 'sec-3b' }],
            secretaryClassAssignments: [],
          },
          {
            id: 'staff-meranda',
            userId: 'user-meranda',
            isTeacher: true,
            user: { role: { code: RoleCode.TEACHER } },
            staffAssignments: [
              { id: 'm1', sectionId: 'sec-3b' },
              { id: 'm2', sectionId: 'sec-5a' },
            ],
            classTeacherSections: [],
            secretaryClassAssignments: [],
          },
          {
            id: 'staff-priya',
            userId: 'user-priya',
            isTeacher: true,
            user: { role: { code: RoleCode.TEACHER } },
            staffAssignments: [{ sectionId: 'sec-2a' }],
            classTeacherSections: [{ id: 'sec-2a' }],
            secretaryClassAssignments: [],
          },
        ]),
      },
    } as unknown as PrismaService;

    const service = new StaffService(prismaMock, { log: jest.fn() } as unknown as AuditLogsService);
    const teacherUser: AuthUser = {
      userId: 'user-anu',
      schoolId: 'school-a',
      role: RoleCode.TEACHER,
      permissions: [],
      phone: '4567921265',
      fullName: 'Anu',
      staffId: 'staff-anu',
      linkedStudentIds: [],
      assignedSectionIds: ['sec-3b'],
    };

    const result = await service.findAll({}, teacherUser);
    expect(result.items.map((item) => item.id)).toEqual(['staff-anu', 'staff-meranda']);
    expect(result.items[1].staffAssignments.map((a: { id: string }) => a.id)).toEqual(['m1']);
  });

  it('StaffService.findAll scopes PARENT directory to active child section teachers and assignments', async () => {
    const prismaMock = {
      studentProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'stu-aarav',
          schoolId: 'school-a',
          sectionId: 'sec-5a',
          academicYearId: 'ay-1',
          fullName: 'Aarav Ramesh',
          userId: null,
          isActive: true,
        }),
      },
      staffProfile: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'staff-anitha',
            userId: 'user-anitha',
            isTeacher: true,
            user: { role: { code: RoleCode.TEACHER } },
            staffAssignments: [
              { id: 'a1', sectionId: 'sec-5a', subject: { name: 'Mathematics' } },
              { id: 'a2', sectionId: 'sec-3b', subject: { name: 'English' } },
            ],
            classTeacherSections: [],
            secretaryClassAssignments: [],
          },
          {
            id: 'staff-anu',
            userId: 'user-anu',
            isTeacher: true,
            user: { role: { code: RoleCode.TEACHER } },
            staffAssignments: [{ id: 'a3', sectionId: 'sec-3b', subject: { name: 'Tamil' } }],
            classTeacherSections: [{ id: 'sec-3b' }],
            secretaryClassAssignments: [],
          },
        ]),
      },
    } as unknown as PrismaService;

    const service = new StaffService(prismaMock, { log: jest.fn() } as unknown as AuditLogsService);
    const parentUser: AuthUser = {
      userId: 'user-parent',
      schoolId: 'school-a',
      role: RoleCode.PARENT,
      permissions: [],
      phone: '9940877778',
      fullName: 'Ramesh',
      staffId: null,
      linkedStudentIds: ['stu-aarav'],
      assignedSectionIds: [],
    };

    const result = await service.findAll({ studentId: 'stu-aarav' }, parentUser);
    expect(result.items.map((item) => item.id)).toEqual(['staff-anitha']);
    expect(result.items[0].staffAssignments.map((a: { id: string }) => a.id)).toEqual(['a1']);
  });

  it('BillingController grants billing endpoint access strictly to SUPER_ADMIN and BILLING_STAFF', () => {
    const realReflector = new Reflector();
    const billingMethods = [
      BillingController.prototype.getDashboard,
      BillingController.prototype.getReports,
      BillingController.prototype.listFeeStructures,
      BillingController.prototype.listFeeRecords,
      BillingController.prototype.getStudentFeeDetails,
      BillingController.prototype.recordPayment,
      BillingController.prototype.listPayments,
    ];

    for (const handler of billingMethods) {
      const allowedRoles = realReflector.getAllAndOverride<RoleCode[]>(ROLES_KEY, [
        handler,
        BillingController,
      ]);
      expect(allowedRoles).toEqual([RoleCode.SUPER_ADMIN, RoleCode.BILLING_STAFF]);
    }
  });

  it('RolesGuard restricts BILLING_STAFF strictly to Billing module and read-only billing lookup routes', () => {
    const rolesGuard = new RolesGuard(reflector);
    const billingStaff: AuthUser = {
      userId: 'user-billing-1',
      schoolId: 'school-a',
      role: RoleCode.BILLING_STAFF,
      permissions: ['BILLING_VIEW', 'BILLING_MANAGE', 'BILLING_REPORT_VIEW'],
      phone: '9876500001',
      fullName: 'Sunil',
      staffId: 'staff-billing-1',
      linkedStudentIds: [],
      assignedSectionIds: [],
    };

    const makeHttpCtx = (url: string, method = 'GET'): ExecutionContext =>
      ({
        getHandler: () => (() => undefined),
        getClass: () => class Dummy {},
        switchToHttp: () => ({ getRequest: () => ({ user: billingStaff, url, method }) }),
      }) as unknown as ExecutionContext;

    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([RoleCode.SUPER_ADMIN, RoleCode.BILLING_STAFF]);
    expect(rolesGuard.canActivate(makeHttpCtx('/api/v1/billing/dashboard', 'GET'))).toBe(true);
    expect(rolesGuard.canActivate(makeHttpCtx('/api/v1/billing/payments', 'POST'))).toBe(true);

    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    expect(rolesGuard.canActivate(makeHttpCtx('/api/v1/students/profiles?limit=100', 'GET'))).toBe(true);
    expect(rolesGuard.canActivate(makeHttpCtx('/api/v1/students/classes', 'GET'))).toBe(true);
    expect(rolesGuard.canActivate(makeHttpCtx('/api/v1/academic-years', 'GET'))).toBe(true);

    expect(() => rolesGuard.canActivate(makeHttpCtx('/api/v1/dashboard', 'GET'))).toThrow(ForbiddenException);
    expect(() => rolesGuard.canActivate(makeHttpCtx('/api/v1/staff', 'GET'))).toThrow(ForbiddenException);
    expect(() => rolesGuard.canActivate(makeHttpCtx('/api/v1/announcements', 'GET'))).toThrow(ForbiddenException);
    expect(() => rolesGuard.canActivate(makeHttpCtx('/api/v1/attendance', 'GET'))).toThrow(ForbiddenException);
    expect(() => rolesGuard.canActivate(makeHttpCtx('/api/v1/academics/marks', 'GET'))).toThrow(ForbiddenException);
    expect(() => rolesGuard.canActivate(makeHttpCtx('/api/v1/students/profiles', 'POST'))).toThrow(ForbiddenException);
    expect(() => rolesGuard.canActivate(makeHttpCtx('/api/v1/students/classes/promote', 'POST'))).toThrow(
      ForbiddenException,
    );
  });

  it('sortBySearchPrefix places prefix matches before word-prefix and substring matches', () => {
    const sample = [
      { fullName: 'Vihaan Suresh', admissionNo: 'GV2026-006' },
      { fullName: 'Pranav Aravind', admissionNo: 'GV2026-014' },
      { fullName: 'Ananya Karthik', admissionNo: 'GV2026-005' },
      { fullName: 'Aditya Venkatesh', admissionNo: 'GV2026-010' },
    ];

    const singleChar = sortBySearchPrefix(sample, 'a', (s) => [s.fullName, s.admissionNo]);
    expect(singleChar.map((s) => s.fullName)).toEqual([
      'Aditya Venkatesh',
      'Ananya Karthik',
      'Pranav Aravind',
      'Vihaan Suresh',
    ]);

    const multiChar = sortBySearchPrefix(
      [
        { fullName: 'Pranav Aravind', admissionNo: 'GV2026-014' },
        { fullName: 'Ananya Karthik', admissionNo: 'GV2026-005' },
      ],
      'ana',
      (s) => [s.fullName, s.admissionNo],
    );
    expect(multiChar.map((s) => s.fullName)).toEqual(['Ananya Karthik', 'Pranav Aravind']);
  });

  it('exposes decrypted visiblePassword on Parents and Staff records strictly to SUPER_ADMIN only', async () => {
    const encryptedParentPin = encryptCredentialSecret('1234');
    const encryptedStaffPin = encryptCredentialSecret('Staff@99');
    expect(decryptCredentialSecret(encryptedParentPin)).toBe('1234');
    expect(decryptCredentialSecret(encryptedStaffPin)).toBe('Staff@99');

    const parentsPrismaMock = {
      user: {
        findMany: jest.fn().mockImplementation(async ({ select }) => [
          {
            id: 'par-1',
            schoolId: 'school-a',
            phone: '9840100010',
            fullName: 'Aravind N',
            email: null,
            ...(select?.pinOrPasswordEncrypted ? { pinOrPasswordEncrypted: encryptedParentPin } : {}),
            isActive: true,
            parentLinks: [],
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
      },
    } as unknown as PrismaService;
    const parentsService = new ParentsService(parentsPrismaMock, { log: jest.fn() } as unknown as AuditLogsService);

    const superAdminUser: AuthUser = {
      userId: 'sa-1',
      schoolId: 'school-a',
      role: RoleCode.SUPER_ADMIN,
      permissions: [],
      phone: '9999999999',
      fullName: 'Platform Super Admin',
      linkedStudentIds: [],
      assignedSectionIds: [],
    };
    const principalUser: AuthUser = {
      userId: 'prin-1',
      schoolId: 'school-a',
      role: RoleCode.PRINCIPAL,
      permissions: [],
      phone: '9876543210',
      fullName: 'Principal',
      linkedStudentIds: [],
      assignedSectionIds: [],
    };

    const saParents = await parentsService.findAll({}, superAdminUser);
    expect((saParents.items[0] as any).visiblePassword).toBe('1234');
    expect((saParents.items[0] as any).pinOrPasswordEncrypted).toBeUndefined();

    const prinParents = await parentsService.findAll({}, principalUser);
    expect((prinParents.items[0] as any).visiblePassword).toBeUndefined();
    expect((prinParents.items[0] as any).pinOrPasswordEncrypted).toBeUndefined();

    const staffPrismaMock = {
      staffProfile: {
        findMany: jest.fn().mockImplementation(async ({ include }) => [
          {
            id: 'stf-1',
            userId: 'usr-stf-1',
            employeeCode: 'TCH-001',
            designation: 'Teacher',
            isTeacher: true,
            user: {
              id: 'usr-stf-1',
              fullName: 'Anitha Krishnan',
              phone: '9876543211',
              isActive: true,
              role: { code: RoleCode.TEACHER, name: 'Teacher' },
              ...(include?.user?.select?.pinOrPasswordEncrypted
                ? { pinOrPasswordEncrypted: encryptedStaffPin }
                : {}),
            },
            secretaryClassAssignments: [],
            staffAssignments: [],
            classTeacherSections: [],
          },
        ]),
      },
    } as unknown as PrismaService;
    const staffService = new StaffService(staffPrismaMock, { log: jest.fn() } as unknown as AuditLogsService);

    const saStaff = await staffService.findAll({}, superAdminUser);
    expect((saStaff.items[0].user as any).visiblePassword).toBe('Staff@99');
    expect((saStaff.items[0].user as any).pinOrPasswordEncrypted).toBeUndefined();

    const prinStaff = await staffService.findAll({}, principalUser);
    expect((prinStaff.items[0].user as any).visiblePassword).toBeUndefined();
    expect((prinStaff.items[0].user as any).pinOrPasswordEncrypted).toBeUndefined();
  });
});
