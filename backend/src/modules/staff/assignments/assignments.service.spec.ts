import { ConflictException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { ClassesService } from '@modules/students/classes/classes.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { AssignmentsService } from './assignments.service';

describe('Single Class Teacher Constraint', () => {
  const schoolId = '11111111-1111-4111-8111-111111111111';
  const academicYearId = '22222222-2222-4222-8222-222222222222';
  const teacherStaffId = '33333333-3333-4333-8333-333333333333';
  const section5AId = '44444444-4444-4444-8444-444444444444';
  const section12AId = '55555555-5555-4555-8555-555555555555';

  const principalUser: AuthUser = {
    userId: 'usr-prin',
    staffId: 'staff-prin',
    schoolId,
    role: RoleCode.PRINCIPAL,
    permissions: ['STAFF_ASSIGN', 'CLASS_MANAGE'],
    phone: '9876543210',
    fullName: 'Dr. Sumathi',
    linkedStudentIds: [],
    assignedSectionIds: [],
    assignedClassIds: [],
  };

  it('rejects assigning a teacher as Class Teacher for a second class via AssignmentsService.create', async () => {
    const mockPrisma = {
      section: {
        findUnique: jest.fn().mockResolvedValue({
          id: section12AId,
          schoolId,
          academicYearId,
          classId: 'cls-12',
          classTeacherId: null,
          schoolClass: { name: 'Class 12', displayOrder: 14, isActive: true },
        }),
        findFirst: jest.fn().mockResolvedValue({
          id: section5AId,
          name: 'A',
          schoolClass: { name: 'Class 5' },
        }),
      },
      staffProfile: {
        findFirst: jest.fn().mockResolvedValue({
          id: teacherStaffId,
          schoolId,
          userId: 'usr-teacher',
          isTeacher: true,
          isActive: true,
          user: { fullName: 'Anitha Krishnan', role: { code: RoleCode.TEACHER } },
        }),
      },
      staffAssignment: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;
    const auditLogs = { log: jest.fn() } as unknown as AuditLogsService;
    const service = new AssignmentsService(mockPrisma, auditLogs);

    await expect(
      service.create(
        {
          staffId: teacherStaffId,
          sectionId: section12AId,
          isClassTeacher: true,
        },
        principalUser,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('allows assigning the same teacher as a subject teacher (not Class Teacher) on other classes', async () => {
    const mockTx = {
      staffAssignment: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'assign-1',
          staffId: teacherStaffId,
          sectionId: section12AId,
          subjectId: 'subj-math',
          isClassTeacher: false,
          staff: { id: teacherStaffId, user: { id: 'usr-teacher', fullName: 'Anitha Krishnan' } },
          section: { id: section12AId, classId: 'cls-12', name: 'A', schoolClass: { name: 'Class 12' } },
          subject: { id: 'subj-math', name: 'Mathematics' },
        }),
      },
    };
    const mockPrisma = {
      section: {
        findUnique: jest.fn().mockResolvedValue({
          id: section12AId,
          schoolId,
          academicYearId,
          classId: 'cls-12',
          classTeacherId: null,
          schoolClass: { name: 'Class 12', displayOrder: 14, isActive: true },
        }),
      },
      staffProfile: {
        findFirst: jest.fn().mockResolvedValue({
          id: teacherStaffId,
          schoolId,
          userId: 'usr-teacher',
          isTeacher: true,
          isActive: true,
          user: { fullName: 'Anitha Krishnan', role: { code: RoleCode.TEACHER } },
        }),
      },
      subject: {
        findFirst: jest.fn().mockResolvedValue({ id: 'subj-math', schoolId, isActive: true }),
      },
      $transaction: jest.fn().mockImplementation(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    } as unknown as PrismaService;
    const auditLogs = { log: jest.fn() } as unknown as AuditLogsService;
    const service = new AssignmentsService(mockPrisma, auditLogs);

    const saved = await service.create(
      {
        staffId: teacherStaffId,
        sectionId: section12AId,
        subjectId: 'subj-math',
        isClassTeacher: false,
      },
      principalUser,
    );

    expect(saved.isClassTeacher).toBe(false);
    expect(mockTx.staffAssignment.create).toHaveBeenCalledTimes(1);
  });

  it('rejects assigning a second Class Teacher section in ClassesService.createSection and updateSection', async () => {
    const mockPrisma = {
      schoolClass: {
        findFirst: jest.fn().mockResolvedValue({ id: 'cls-12', schoolId, name: 'Class 12' }),
      },
      academicYear: {
        findFirst: jest.fn().mockResolvedValue({ id: academicYearId, schoolId, isCurrent: true }),
      },
      staffProfile: {
        findFirst: jest.fn().mockResolvedValue({
          id: teacherStaffId,
          schoolId,
          isTeacher: true,
          isActive: true,
          user: { fullName: 'Anitha Krishnan' },
        }),
      },
      section: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: section5AId,
            name: 'A',
            schoolClass: { name: 'Class 5' },
          })
          .mockResolvedValueOnce({
            id: section12AId,
            schoolId,
            academicYearId,
            classId: 'cls-12',
            name: 'A',
            schoolClass: { name: 'Class 12' },
          })
          .mockResolvedValueOnce({
            id: section5AId,
            name: 'A',
            schoolClass: { name: 'Class 5' },
          }),
      },
      staffAssignment: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;
    const auditLogs = { log: jest.fn() } as unknown as AuditLogsService;
    const service = new ClassesService(mockPrisma, auditLogs);

    await expect(
      service.createSection(
        {
          classId: 'cls-12',
          name: 'B',
          classTeacherId: teacherStaffId,
        },
        principalUser,
      ),
    ).rejects.toThrow(ConflictException);

    await expect(
      service.updateSection(
        section12AId,
        { classTeacherId: teacherStaffId },
        principalUser,
      ),
    ).rejects.toThrow(ConflictException);
  });
});
