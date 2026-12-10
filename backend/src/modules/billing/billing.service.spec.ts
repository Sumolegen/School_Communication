import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PrismaService } from '@config/prisma.service';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { RecordPaymentDto } from './dto/record-payment.dto';
import { UpdatePaymentDto } from './dto/update-payment.dto';
import { BillingPaymentStatusValue, computeFeeMetrics } from './entities/fee-record.entity';
import {
  BillingPaymentMethodValue,
  formatIstDateDdMmYyyy,
  formatIstTime12Hour,
} from './entities/payment-record.entity';
import { BillingService } from './services/billing.service';
import { PaymentHistoryService } from './services/payment-history.service';

describe('BillingModule Services, Calculations, IST Timestamps & RBAC', () => {
  const schoolId = '11111111-1111-4111-8111-111111111111';

  const makeUser = (overrides: Partial<AuthUser>): AuthUser => ({
    userId: 'user-1',
    staffId: 'staff-1',
    schoolId,
    role: RoleCode.PRINCIPAL,
    permissions: ['BILLING_VIEW', 'BILLING_MANAGE', 'BILLING_REPORT_VIEW'],
    phone: '9876543210',
    fullName: 'Dr. Sumathi',
    linkedStudentIds: [],
    assignedSectionIds: [],
    assignedClassIds: [],
    ...overrides,
  });

  const principal = makeUser({ userId: 'usr-prin', role: RoleCode.PRINCIPAL });
  const vp = makeUser({
    userId: 'usr-vp',
    role: RoleCode.VICE_PRINCIPAL,
    fullName: 'Rajesh Menon',
    assignedClassIds: ['cls-lkg', 'cls-ukg', 'cls-1', 'cls-5', 'cls-8'],
  });
  const secretary1 = makeUser({
    userId: 'usr-sec-1',
    role: RoleCode.SECRETARY,
    fullName: 'Kavitha Nair',
    assignedClassIds: ['cls-lkg', 'cls-ukg', 'cls-1'],
  });
  const secretary4 = makeUser({
    userId: 'usr-sec-4',
    role: RoleCode.SECRETARY,
    fullName: 'Divya Krishnan',
    assignedClassIds: ['cls-9', 'cls-10'],
  });
  const parentEnabled = makeUser({
    userId: 'usr-parent',
    staffId: null,
    role: RoleCode.PARENT,
    permissions: ['BILLING_VIEW'],
    linkedStudentIds: ['stu-lkg-1'],
  });
  const parentDisabled = makeUser({
    userId: 'usr-parent-off',
    staffId: null,
    role: RoleCode.PARENT,
    permissions: [],
    linkedStudentIds: ['stu-lkg-1'],
  });

  describe('Automatic IST Date/Time Formatting & UTC Consistency', () => {
    it('formats UTC instants cleanly to IST DD-MM-YYYY and 12-hour AM/PM format', () => {
      const morningUtc = new Date('2026-12-08T04:15:09.000Z'); // 09:45:09 AM IST
      expect(formatIstDateDdMmYyyy(morningUtc)).toBe('08-12-2026');
      expect(formatIstTime12Hour(morningUtc)).toBe('09:45:09 AM');

      // 19:00 UTC on Dec 8 is already 00:30:00 AM on Dec 9 in IST
      const lateNightUtc = new Date('2026-12-08T19:00:00.000Z');
      expect(formatIstDateDdMmYyyy(lateNightUtc)).toBe('09-12-2026');
      expect(formatIstTime12Hour(lateNightUtc)).toBe('12:30:00 AM');
    });

    it('rejects client attempts to pass manual timestamp properties on RecordPaymentDto / UpdatePaymentDto', async () => {
      const recordDto = plainToInstance(RecordPaymentDto, {
        feeRecordId: '22222222-2222-4222-8222-222222222222',
        amountPaid: 5000,
        paymentMethod: BillingPaymentMethodValue.UPI,
        paidAt: '2025-01-01T00:00:00Z',
        paymentDate: '01-01-2025',
      });
      const recordErrors = await validate(recordDto, { whitelist: true, forbidNonWhitelisted: true });
      expect(recordErrors.length).toBeGreaterThan(0);

      const updateDto = plainToInstance(UpdatePaymentDto, {
        amountPaid: 4500,
        reason: 'Valid reason',
        paymentTime: '11:00:00 AM',
      });
      const updateErrors = await validate(updateDto, { whitelist: true, forbidNonWhitelisted: true });
      expect(updateErrors.length).toBeGreaterThan(0);
    });
  });

  describe('Fee & Balance Calculation Rules', () => {
    it('calculates PENDING, PARTIALLY_PAID, PAID, and OVERPAID accurately', () => {
      expect(computeFeeMetrics(10000, 1000, 0)).toMatchObject({
        finalFeeAmount: 9000,
        amountPaid: 0,
        balanceAmount: 9000,
        paymentStatus: BillingPaymentStatusValue.PENDING,
      });

      expect(computeFeeMetrics(10000, 1000, 4000)).toMatchObject({
        finalFeeAmount: 9000,
        amountPaid: 4000,
        balanceAmount: 5000,
        paymentStatus: BillingPaymentStatusValue.PARTIALLY_PAID,
      });

      expect(computeFeeMetrics(10000, 1000, 9000)).toMatchObject({
        finalFeeAmount: 9000,
        amountPaid: 9000,
        balanceAmount: 0,
        paymentStatus: BillingPaymentStatusValue.PAID,
      });

      expect(computeFeeMetrics(10000, 1000, 10500)).toMatchObject({
        finalFeeAmount: 9000,
        amountPaid: 10500,
        balanceAmount: -1500,
        paymentStatus: BillingPaymentStatusValue.OVERPAID,
      });
    });

    it('rejects discount greater than total fee amount', () => {
      expect(() => computeFeeMetrics(5000, 6000, 0)).toThrow(BadRequestException);
    });
  });

  describe('Multiple Payments & Immutable Original Timestamps with Audit Trail', () => {
    it('records multiple partial payments without overwriting prior entries and moves status to PAID', async () => {
      const feeRecord = {
        id: 'fee-1',
        schoolId,
        studentId: 'stu-lkg-1',
        studentName: 'Aarav',
        classId: 'cls-lkg',
        sectionId: 'sec-lkg-a',
        totalFeeAmount: 12000,
        discountAmount: 2000,
        finalFeeAmount: 10000,
        amountPaid: 4000,
        balanceAmount: 6000,
        paymentStatus: BillingPaymentStatusValue.PARTIALLY_PAID,
      };

      const createdPayments: any[] = [];
      const mockPrisma = {
        feeRecord: {
          findFirst: jest.fn().mockResolvedValue(feeRecord),
          update: jest.fn().mockImplementation(async ({ data }) => ({ ...feeRecord, ...data })),
        },
        studentProfile: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'stu-lkg-1',
            schoolId,
            sectionId: 'sec-lkg-a',
            academicYearId: 'ay-1',
            fullName: 'Aarav',
            userId: null,
            isActive: true,
            section: { classId: 'cls-lkg', schoolClass: { name: 'LKG', displayOrder: 1, isActive: true } },
          }),
        },
        paymentRecord: {
          create: jest.fn().mockImplementation(async ({ data }) => {
            const row = { id: `pay-${createdPayments.length + 1}`, ...data };
            createdPayments.push(row);
            return row;
          }),
          aggregate: jest.fn().mockResolvedValue({ _sum: { amountPaid: 10000 } }),
        },
        $transaction: jest.fn(async (cb) => cb(mockPrisma)),
      } as unknown as PrismaService;

      const auditLogs = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditLogsService;
      const service = new BillingService(mockPrisma, auditLogs);

      const res = await service.recordPayment(
        {
          feeRecordId: 'fee-1',
          amountPaid: 6000,
          paymentMethod: BillingPaymentMethodValue.UPI,
          referenceNumber: 'UTR998877',
          remarks: 'Final installment',
        },
        secretary1,
      );

      expect(createdPayments).toHaveLength(1);
      expect(res.payment.paidAt).toBeInstanceOf(Date);
      expect(res.payment.paymentDate).toMatch(/^\d{2}-\d{2}-\d{4}$/);
      expect(res.payment.paymentTime).toMatch(/^\d{2}:\d{2}:\d{2} (AM|PM)$/);
      expect(res.payment.recordedById).toBe(secretary1.userId);
      expect(res.feeRecord.amountPaid).toBe(10000);
      expect(res.feeRecord.balanceAmount).toBe(0);
      expect(res.feeRecord.paymentStatus).toBe(BillingPaymentStatusValue.PAID);
    });

    it('preserves original payment date/time on edit, writes PaymentAuditRecord, and recalculates OVERPAID -> PAID', async () => {
      const originalPaidAt = new Date('2026-12-01T05:00:00.000Z');
      const existingPayment = {
        id: 'pay-99',
        schoolId,
        studentId: 'stu-lkg-1',
        feeRecordId: 'fee-1',
        receiptNumber: 'RCP-20261201-ABC123',
        amountPaid: 12000,
        paymentMethod: BillingPaymentMethodValue.CASH,
        referenceNumber: null,
        remarks: 'Original entry',
        paidAt: originalPaidAt,
        paymentDate: '01-12-2026',
        paymentTime: '10:30:00 AM',
        recordedById: secretary1.userId,
        feeRecord: {
          id: 'fee-1',
          schoolId,
          classId: 'cls-lkg',
          sectionId: 'sec-lkg-a',
          totalFeeAmount: 10000,
          discountAmount: 0,
          finalFeeAmount: 10000,
          amountPaid: 12000,
          balanceAmount: -2000,
          paymentStatus: BillingPaymentStatusValue.OVERPAID,
        },
      };

      let paymentUpdatePayload: any = null;
      let createdAudit: any = null;

      const mockPrisma = {
        paymentRecord: {
          findFirst: jest.fn().mockResolvedValue(existingPayment),
          update: jest.fn().mockImplementation(async ({ data }) => {
            paymentUpdatePayload = data;
            return { ...existingPayment, ...data, updatedAt: new Date() };
          }),
          aggregate: jest.fn().mockResolvedValue({ _sum: { amountPaid: 10000 } }),
        },
        paymentAuditRecord: {
          create: jest.fn().mockImplementation(async ({ data }) => {
            createdAudit = data;
            return { id: 'audit-1', ...data };
          }),
        },
        feeRecord: {
          update: jest.fn().mockImplementation(async ({ data }) => ({ ...existingPayment.feeRecord, ...data })),
        },
        studentProfile: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'stu-lkg-1',
            schoolId,
            sectionId: 'sec-lkg-a',
            academicYearId: 'ay-1',
            fullName: 'Aarav',
            userId: null,
            isActive: true,
            section: { classId: 'cls-lkg', schoolClass: { name: 'LKG', displayOrder: 1, isActive: true } },
          }),
        },
        $transaction: jest.fn(async (cb) => cb(mockPrisma)),
      } as unknown as PrismaService;

      const auditLogs = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditLogsService;
      const historyService = new PaymentHistoryService(mockPrisma, auditLogs);

      const updated = await historyService.updatePayment(
        'pay-99',
        {
          amountPaid: 10000,
          paymentMethod: BillingPaymentMethodValue.BANK_TRANSFER,
          referenceNumber: 'NEFT4455',
          reason: 'Adjusted accidental overpayment back to exact fee total',
        },
        principal,
      );

      // Original recording timestamps must NOT be touched in update payload
      expect(paymentUpdatePayload.paidAt).toBeUndefined();
      expect(paymentUpdatePayload.paymentDate).toBeUndefined();
      expect(paymentUpdatePayload.paymentTime).toBeUndefined();
      expect(updated.payment.paidAt).toEqual(originalPaidAt);
      expect(updated.payment.paymentDate).toBe('01-12-2026');
      expect(updated.payment.paymentTime).toBe('10:30:00 AM');

      // Audit record must capture before/after amounts, methods, modifier, and reason
      expect(createdAudit.previousAmount).toBe(12000);
      expect(createdAudit.updatedAmount).toBe(10000);
      expect(createdAudit.previousPaymentMethod).toBe(BillingPaymentMethodValue.CASH);
      expect(createdAudit.updatedPaymentMethod).toBe(BillingPaymentMethodValue.BANK_TRANSFER);
      expect(createdAudit.modifiedById).toBe(principal.userId);
      expect(createdAudit.reason).toBe('Adjusted accidental overpayment back to exact fee total');

      // Fee record balance & status must normalize back to PAID
      expect(updated.feeRecord.amountPaid).toBe(10000);
      expect(updated.feeRecord.balanceAmount).toBe(0);
      expect(updated.feeRecord.paymentStatus).toBe(BillingPaymentStatusValue.PAID);
    });
  });

  describe('Role-Based Class Restrictions & Parent Portal Authorization', () => {
    it('restricts Vice Principal to LKG–Class 8 and Secretary Staff to assigned classes', async () => {
      const mockPrisma = {
        schoolClass: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'cls-lkg', name: 'LKG', displayOrder: 1 },
            { id: 'cls-8', name: 'Class 8', displayOrder: 10 },
            { id: 'cls-9', name: 'Class 9', displayOrder: 11 },
            { id: 'cls-12', name: 'Class 12', displayOrder: 14 },
          ]),
        },
      } as unknown as PrismaService;
      const auditLogs = { log: jest.fn() } as unknown as AuditLogsService;
      const billingService = new BillingService(mockPrisma, auditLogs);

      await expect(billingService.listFeeStructures({ classId: 'cls-9' }, vp)).rejects.toThrow(ForbiddenException);
      await expect(billingService.listFeeStructures({ classId: 'cls-9' }, secretary1)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(billingService.listFeeRecords({ classId: 'cls-1' }, secretary4)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('restricts parents strictly to linked children and enforces portal enablement', async () => {
      const mockPrisma = {
        feeRecord: {
          count: jest.fn().mockResolvedValue(1),
          findMany: jest.fn().mockResolvedValue([{ id: 'fee-1', studentId: 'stu-lkg-1' }]),
        },
      } as unknown as PrismaService;
      const auditLogs = { log: jest.fn() } as unknown as AuditLogsService;
      const billingService = new BillingService(mockPrisma, auditLogs);

      // Disabled parent portal throws 403
      await expect(billingService.listFeeRecords({}, parentDisabled)).rejects.toThrow(ForbiddenException);

      // Viewing another student's fee record throws 403
      await expect(
        billingService.listFeeRecords({ studentId: 'other-student-id' }, parentEnabled),
      ).rejects.toThrow(ForbiddenException);

      // Parents cannot view school-wide dashboard or record payments
      await expect(billingService.getDashboard({}, parentEnabled)).rejects.toThrow(ForbiddenException);
      await expect(
        billingService.recordPayment(
          {
            feeRecordId: 'fee-1',
            amountPaid: 1000,
            paymentMethod: BillingPaymentMethodValue.CASH,
          },
          parentEnabled,
        ),
      ).rejects.toThrow(ForbiddenException);

      // Enabled parent viewing own child succeeds cleanly
      const result = await billingService.listFeeRecords({}, parentEnabled);
      expect(result.items).toHaveLength(1);
    });

    it('grants BILLING_STAFF full-school billing access within their own school only', async () => {
      const billingStaff = makeUser({
        userId: 'usr-billing-1',
        role: RoleCode.BILLING_STAFF,
        fullName: 'Sunil',
        assignedClassIds: [],
      });
      const mockPrisma = {
        feeRecord: {
          count: jest.fn().mockResolvedValue(2),
          findMany: jest.fn().mockResolvedValue([
            { id: 'fee-1', schoolId, studentId: 'stu-1' },
            { id: 'fee-2', schoolId, studentId: 'stu-2' },
          ]),
        },
        schoolClass: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'cls-12',
            schoolId: 'other-school-id',
            name: 'Class 12',
            displayOrder: 14,
            isActive: true,
          }),
        },
      } as unknown as PrismaService;
      const auditLogs = { log: jest.fn() } as unknown as AuditLogsService;
      const billingService = new BillingService(mockPrisma, auditLogs);

      const list = await billingService.listFeeRecords({}, billingStaff);
      expect(list.items).toHaveLength(2);

      // Cross-school class access remains strictly denied for BILLING_STAFF
      await expect(billingService.listFeeRecords({ classId: 'cls-12' }, billingStaff)).rejects.toThrow(
        ForbiddenException,
      );
    });

<<<<<<< Updated upstream
    it('rejects zero/negative totalFeeAmount on updateFeeRecord and recalculates balance when updated', async () => {
      const existingFee = {
        id: 'fee-1',
        schoolId,
        studentId: 'stu-lkg-1',
        studentName: 'Niharika Prakash',
        classId: 'cls-lkg',
        sectionId: 'sec-lkg-a',
        feeCategory: 'Term - I',
        totalFeeAmount: 0,
        discountAmount: 0,
        finalFeeAmount: 0,
        amountPaid: 20000,
        balanceAmount: -20000,
        paymentStatus: BillingPaymentStatusValue.OVERPAID,
      };
      const mockPrisma = {
        feeRecord: {
          findFirst: jest.fn().mockResolvedValue(existingFee),
          update: jest.fn().mockImplementation(async ({ data }) => ({ ...existingFee, ...data })),
        },
        studentProfile: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'stu-lkg-1',
            schoolId,
            sectionId: 'sec-lkg-a',
            academicYearId: 'ay-1',
            fullName: 'Niharika Prakash',
            userId: null,
            isActive: true,
            section: { classId: 'cls-lkg', schoolClass: { name: 'LKG', displayOrder: 1, isActive: true } },
          }),
        },
      } as unknown as PrismaService;
      const auditLogs = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditLogsService;
      const billingService = new BillingService(mockPrisma, auditLogs);

      await expect(billingService.updateFeeRecord('fee-1', { totalFeeAmount: 0 }, principal)).rejects.toThrow(
        BadRequestException,
      );

      const updated = await billingService.updateFeeRecord('fee-1', { totalFeeAmount: 20000 }, principal);
      expect(updated.finalFeeAmount).toBe(20000);
      expect(updated.balanceAmount).toBe(0);
      expect(updated.paymentStatus).toBe(BillingPaymentStatusValue.PAID);
    });

    it('supports full payment reversal (amountPaid = 0) with audit trail and status reset to PENDING', async () => {
      const existingPayment = {
        id: 'pay-rev',
        schoolId,
        studentId: 'stu-lkg-1',
        feeRecordId: 'fee-1',
        receiptNumber: 'RCP-20261210-REV001',
        amountPaid: 20000,
        paymentMethod: BillingPaymentMethodValue.CASH,
        referenceNumber: null,
        remarks: 'Initial payment',
        paidAt: new Date('2026-12-10T05:00:00.000Z'),
        paymentDate: '10-12-2026',
        paymentTime: '10:30:00 AM',
        recordedById: principal.userId,
        feeRecord: {
          id: 'fee-1',
          schoolId,
          classId: 'cls-lkg',
          sectionId: 'sec-lkg-a',
          totalFeeAmount: 20000,
          discountAmount: 0,
          finalFeeAmount: 20000,
          amountPaid: 20000,
          balanceAmount: 0,
          paymentStatus: BillingPaymentStatusValue.PAID,
        },
      };

      let createdAudit: any = null;
      const mockPrisma = {
        paymentRecord: {
          findFirst: jest.fn().mockResolvedValue(existingPayment),
          update: jest.fn().mockImplementation(async ({ data }) => ({ ...existingPayment, ...data })),
          aggregate: jest.fn().mockResolvedValue({ _sum: { amountPaid: 0 } }),
        },
        paymentAuditRecord: {
          create: jest.fn().mockImplementation(async ({ data }) => {
            createdAudit = data;
            return { id: 'audit-rev', ...data };
          }),
        },
        feeRecord: {
          update: jest.fn().mockImplementation(async ({ data }) => ({ ...existingPayment.feeRecord, ...data })),
        },
        studentProfile: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'stu-lkg-1',
            schoolId,
            sectionId: 'sec-lkg-a',
            academicYearId: 'ay-1',
            fullName: 'Niharika Prakash',
            userId: null,
            isActive: true,
            section: { classId: 'cls-lkg', schoolClass: { name: 'LKG', displayOrder: 1, isActive: true } },
          }),
        },
        $transaction: jest.fn(async (cb) => cb(mockPrisma)),
      } as unknown as PrismaService;

      const auditLogs = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditLogsService;
      const historyService = new PaymentHistoryService(mockPrisma, auditLogs);

      const res = await historyService.updatePayment(
        'pay-rev',
        { amountPaid: 0, reason: 'Payment reversed due to wrong entry' },
        principal,
      );

      expect(res.payment.amountPaid).toBe(0);
      expect(createdAudit.previousAmount).toBe(20000);
      expect(createdAudit.updatedAmount).toBe(0);
      expect(res.feeRecord.amountPaid).toBe(0);
      expect(res.feeRecord.balanceAmount).toBe(20000);
      expect(res.feeRecord.paymentStatus).toBe(BillingPaymentStatusValue.PENDING);
=======
    it('propagates updated fee structure amount to all linked fee records', async () => {
      const billingStaff = makeUser({
        userId: 'usr-billing-1',
        role: RoleCode.BILLING_STAFF,
        fullName: 'Sunil',
        assignedClassIds: [],
      });
      const updatedRecords: Array<{ id: string; data: Record<string, unknown> }> = [];
      const mockTx = {
        feeStructure: {
          update: jest.fn().mockResolvedValue({
            id: 'fs-lkg-t2',
            classId: 'cls-lkg',
            academicYearId: 'ay-1',
            feeCategory: 'Term - II',
            amount: 12000,
            dueDate: null,
          }),
        },
        feeRecord: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'fr-1', totalFeeAmount: 10000, discountAmount: 0, amountPaid: 0 },
            { id: 'fr-2', totalFeeAmount: 10000, discountAmount: 0, amountPaid: 10000 },
          ]),
          update: jest.fn().mockImplementation(async (args: { where: { id: string }; data: Record<string, unknown> }) => {
            updatedRecords.push({ id: args.where.id, data: args.data });
            return args;
          }),
        },
      };
      const mockPrisma = {
        feeStructure: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'fs-lkg-t2',
            schoolId,
            classId: 'cls-lkg',
            academicYearId: 'ay-1',
            feeCategory: 'Term - II',
            amount: 10000,
            schoolClass: { id: 'cls-lkg', name: 'LKG' },
          }),
        },
        schoolClass: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'cls-lkg',
            schoolId,
            name: 'LKG',
            displayOrder: 1,
            isActive: true,
          }),
        },
        $transaction: jest.fn().mockImplementation(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
      } as unknown as PrismaService;
      const auditLogs = { log: jest.fn() } as unknown as AuditLogsService;
      const billingService = new BillingService(mockPrisma, auditLogs);

      await billingService.updateFeeStructure('fs-lkg-t2', { amount: 12000 }, billingStaff);

      expect(updatedRecords).toEqual([
        {
          id: 'fr-1',
          data: {
            feeStructureId: 'fs-lkg-t2',
            totalFeeAmount: 12000,
            finalFeeAmount: 12000,
            balanceAmount: 12000,
            paymentStatus: BillingPaymentStatusValue.PENDING,
          },
        },
        {
          id: 'fr-2',
          data: {
            feeStructureId: 'fs-lkg-t2',
            totalFeeAmount: 12000,
            finalFeeAmount: 12000,
            balanceAmount: 2000,
            paymentStatus: BillingPaymentStatusValue.PARTIALLY_PAID,
          },
        },
      ]);
>>>>>>> Stashed changes
    });
  });
});
