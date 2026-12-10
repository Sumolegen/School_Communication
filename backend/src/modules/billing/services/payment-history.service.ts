import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PaymentMethod, Prisma } from '@prisma/client';
import { PrismaService } from '@config/prisma.service';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  assertStudentAccess,
  buildClassSectionSearchTokens,
  buildPaginatedResult,
  isFullSchoolAdmin,
  isVicePrincipalAllowedClass,
  normalizePagination,
  parseClassSectionSplit,
  resolveEffectiveSchoolId,
  sortBySearchPrefix,
} from '@shared/utils';
import { BillingFilterDto } from '../dto/billing-filter.dto';
import { UpdatePaymentDto } from '../dto/update-payment.dto';
import { computeFeeMetrics, roundMoney } from '../entities/fee-record.entity';
import {
  formatIstDateDdMmYyyy,
  formatIstTime12Hour,
  getIstDateRangeBounds,
} from '../entities/payment-record.entity';

@Injectable()
export class PaymentHistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  private assertParentPortalEnabled(user: AuthUser): void {
    if (user.role === RoleCode.PARENT && !user.permissions.includes('BILLING_VIEW')) {
      throw new ForbiddenException('Parent billing portal access is currently disabled for your school.');
    }
  }

  private assertStaffBillingRole(user: AuthUser): void {
    if (user.role === RoleCode.PARENT || user.role === RoleCode.TEACHER || user.role === RoleCode.STUDENT) {
      throw new ForbiddenException('Only authorized billing staff can modify payment records or view audit logs.');
    }
  }

  private async resolveStaffAllowedClassIds(
    user: AuthUser,
    schoolId: string,
    requestedClassId?: string,
  ): Promise<string[] | null> {
    this.assertStaffBillingRole(user);

    if (isFullSchoolAdmin(user) || user.role === RoleCode.BILLING_STAFF) {
      return requestedClassId ? [requestedClassId] : null;
    }

    if (user.role === RoleCode.VICE_PRINCIPAL) {
      const activeClasses = await this.prisma.schoolClass.findMany({
        where: { schoolId, isActive: true },
        select: { id: true, name: true, displayOrder: true },
      });
      const vpAllowedIds =
        activeClasses.length > 0
          ? activeClasses.filter((c) => isVicePrincipalAllowedClass(c)).map((c) => c.id)
          : (user.assignedClassIds ?? []);

      if (requestedClassId) {
        if (!vpAllowedIds.includes(requestedClassId)) {
          throw new ForbiddenException('Vice Principal can only access payment history from LKG to Class 8.');
        }
        return [requestedClassId];
      }
      return vpAllowedIds;
    }

    if (user.role === RoleCode.SECRETARY) {
      const assignedIds = user.assignedClassIds ?? [];
      if (requestedClassId) {
        if (!assignedIds.includes(requestedClassId)) {
          throw new ForbiddenException('Secretary Staff can only access payment history for their assigned classes.');
        }
        return [requestedClassId];
      }
      return assignedIds;
    }

    throw new ForbiddenException('Unauthorized billing role.');
  }

  async listPayments(filter: BillingFilterDto, user: AuthUser) {
    this.assertParentPortalEnabled(user);
    const schoolId = resolveEffectiveSchoolId(user, filter.schoolId);
    const { page, limit, skip } = normalizePagination(filter.page, filter.limit);

    const where: Prisma.PaymentRecordWhereInput = { schoolId };
    const feeRecordFilter: Prisma.FeeRecordWhereInput = {};

    if (user.role === RoleCode.PARENT) {
      if (user.linkedStudentIds.length === 0) {
        return buildPaginatedResult([], 0, page, limit);
      }
      if (filter.studentId && !user.linkedStudentIds.includes(filter.studentId)) {
        throw new ForbiddenException('Parents may only view payments for their linked children.');
      }
      where.studentId = filter.studentId ? filter.studentId : { in: user.linkedStudentIds };
    } else {
      const allowedClassIds = await this.resolveStaffAllowedClassIds(user, schoolId, filter.classId);
      if (allowedClassIds !== null) {
        if (allowedClassIds.length === 0) {
          return buildPaginatedResult([], 0, page, limit);
        }
        feeRecordFilter.classId = allowedClassIds.length === 1 ? allowedClassIds[0] : { in: allowedClassIds };
      }
      if (filter.studentId) {
        where.studentId = filter.studentId;
      }
    }

    if (filter.sectionId) feeRecordFilter.sectionId = filter.sectionId;
    if (filter.academicYearId) feeRecordFilter.academicYearId = filter.academicYearId;
    if (filter.feeCategory) {
      feeRecordFilter.feeCategory = { contains: filter.feeCategory.trim(), mode: 'insensitive' };
    }
    if (Object.keys(feeRecordFilter).length > 0) {
      where.feeRecord = feeRecordFilter;
    }

    if (filter.feeRecordId) where.feeRecordId = filter.feeRecordId;
    if (filter.paymentMethod) where.paymentMethod = filter.paymentMethod as unknown as PaymentMethod;

    const bounds = getIstDateRangeBounds(filter.startDate, filter.endDate);
    if (bounds.start || bounds.end) {
      where.paidAt = {
        ...(bounds.start ? { gte: bounds.start } : {}),
        ...(bounds.end ? { lte: bounds.end } : {}),
      };
    }

    if (filter.search) {
      const q = filter.search.trim();
      where.OR = [
        { receiptNumber: { contains: q, mode: 'insensitive' } },
        { referenceNumber: { contains: q, mode: 'insensitive' } },
        { feeRecord: { studentName: { contains: q, mode: 'insensitive' } } },
        { feeRecord: { admissionNo: { contains: q, mode: 'insensitive' } } },
        { feeRecord: { feeCategory: { contains: q, mode: 'insensitive' } } },
        { feeRecord: { className: { contains: q, mode: 'insensitive' } } },
        { feeRecord: { sectionName: { contains: q, mode: 'insensitive' } } },
        ...parseClassSectionSplit(q).map((s) => ({
          feeRecord: {
            AND: [
              { className: { contains: s.classQuery, mode: 'insensitive' as const } },
              { sectionName: { contains: s.sectionQuery, mode: 'insensitive' as const } },
            ],
          },
        })),
      ];
    }

    const includePayment = {
      feeRecord: {
        select: {
          id: true,
          admissionNo: true,
          studentName: true,
          classId: true,
          className: true,
          sectionId: true,
          sectionName: true,
          academicYearId: true,
          academicYearName: true,
          feeCategory: true,
          totalFeeAmount: true,
          discountAmount: true,
          finalFeeAmount: true,
          amountPaid: true,
          balanceAmount: true,
          paymentStatus: true,
        },
      },
      recordedBy: {
        select: {
          id: true,
          fullName: true,
          role: { select: { code: true, name: true } },
        },
      },
      _count: { select: { auditRecords: true } },
    };

    const trimmedSearch = filter.search?.trim();
    if (trimmedSearch) {
      const matched = await this.prisma.paymentRecord.findMany({
        where,
        orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }],
        include: includePayment,
      });
      const sorted = sortBySearchPrefix(matched, trimmedSearch, (p) => [
        p.feeRecord?.studentName,
        p.receiptNumber,
        p.referenceNumber,
        p.feeRecord?.admissionNo,
        p.feeRecord?.feeCategory,
        ...buildClassSectionSearchTokens(p.feeRecord?.className, p.feeRecord?.sectionName),
      ]);
      return buildPaginatedResult(sorted.slice(skip, skip + limit), sorted.length, page, limit);
    }

    const [total, items] = await Promise.all([
      this.prisma.paymentRecord.count({ where }),
      this.prisma.paymentRecord.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }],
        include: includePayment,
      }),
    ]);

    return buildPaginatedResult(items, total, page, limit);
  }

  async getReceipt(paymentId: string, user: AuthUser) {
    this.assertParentPortalEnabled(user);
    const schoolId = resolveEffectiveSchoolId(user);

    const payment = await this.prisma.paymentRecord.findFirst({
      where: { id: paymentId, schoolId },
      include: {
        school: {
          select: {
            id: true,
            name: true,
            schoolCode: true,
            contactPhone: true,
            contactEmail: true,
            address: true,
            logoUrl: true,
            primaryColor: true,
          },
        },
        feeRecord: {
          select: {
            id: true,
            admissionNo: true,
            studentName: true,
            classId: true,
            className: true,
            sectionName: true,
            academicYearName: true,
            feeCategory: true,
            totalFeeAmount: true,
            discountAmount: true,
            finalFeeAmount: true,
            amountPaid: true,
            balanceAmount: true,
            paymentStatus: true,
          },
        },
        recordedBy: {
          select: {
            id: true,
            fullName: true,
            role: { select: { code: true, name: true } },
            staffProfile: { select: { employeeCode: true, designation: true } },
          },
        },
        _count: { select: { auditRecords: true } },
      },
    });

    if (!payment) throw new NotFoundException('Payment record not found.');
    await assertStudentAccess(this.prisma, user, payment.studentId, { allowInactiveForStaff: true });

    return payment;
  }

  async updatePayment(paymentId: string, dto: UpdatePaymentDto, user: AuthUser) {
    this.assertStaffBillingRole(user);
    const schoolId = resolveEffectiveSchoolId(user);

    const reason = dto.reason?.trim() ?? '';
    if (reason.length < 3) {
      throw new BadRequestException('A reason for modification (at least 3 characters) is required.');
    }

    const existing = await this.prisma.paymentRecord.findFirst({
      where: { id: paymentId, schoolId },
      include: { feeRecord: true },
    });
    if (!existing) throw new NotFoundException('Payment record not found.');

    await assertStudentAccess(this.prisma, user, existing.studentId, { allowInactiveForStaff: true });

    const updatedAmount = dto.amountPaid !== undefined ? roundMoney(dto.amountPaid) : existing.amountPaid;
    if (!Number.isFinite(updatedAmount) || updatedAmount < 0) {
      throw new BadRequestException('Updated amount paid cannot be negative.');
    }

    const updatedMethod = (dto.paymentMethod ?? existing.paymentMethod) as PaymentMethod;
    const updatedReference =
      dto.referenceNumber !== undefined ? dto.referenceNumber?.trim() || null : existing.referenceNumber;
    const updatedRemarks = dto.remarks !== undefined ? dto.remarks?.trim() || null : existing.remarks;

    const modifiedAt = new Date();
    const modificationDate = formatIstDateDdMmYyyy(modifiedAt);
    const modificationTime = formatIstTime12Hour(modifiedAt);

    const result = await this.prisma.$transaction(async (tx) => {
      // Preserve original paidAt, paymentDate, paymentTime, createdAt, and recordedById
      const updatedPayment = await tx.paymentRecord.update({
        where: { id: existing.id },
        data: {
          amountPaid: updatedAmount,
          paymentMethod: updatedMethod,
          referenceNumber: updatedReference,
          remarks: updatedRemarks,
        },
        include: {
          recordedBy: { select: { id: true, fullName: true } },
        },
      });

      const auditRecord = await tx.paymentAuditRecord.create({
        data: {
          schoolId,
          paymentId: existing.id,
          feeRecordId: existing.feeRecordId,
          studentId: existing.studentId,
          previousAmount: existing.amountPaid,
          updatedAmount,
          previousPaymentMethod: existing.paymentMethod,
          updatedPaymentMethod: updatedMethod,
          previousReferenceNumber: existing.referenceNumber,
          updatedReferenceNumber: updatedReference,
          previousRemarks: existing.remarks,
          updatedRemarks,
          modifiedById: user.userId,
          modifiedAt,
          modificationDate,
          modificationTime,
          reason,
        },
        include: {
          modifiedBy: { select: { id: true, fullName: true } },
        },
      });

      const aggregate = await tx.paymentRecord.aggregate({
        where: { feeRecordId: existing.feeRecordId },
        _sum: { amountPaid: true },
      });

      const totalPaid = aggregate._sum.amountPaid ?? 0;
      const metrics = computeFeeMetrics(
        existing.feeRecord.totalFeeAmount,
        existing.feeRecord.discountAmount,
        totalPaid,
      );

      const updatedFeeRecord = await tx.feeRecord.update({
        where: { id: existing.feeRecordId },
        data: {
          amountPaid: metrics.amountPaid,
          balanceAmount: metrics.balanceAmount,
          paymentStatus: metrics.paymentStatus,
        },
      });

      return { payment: updatedPayment, feeRecord: updatedFeeRecord, auditRecord };
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'BILLING_PAYMENT_UPDATE',
      entityType: 'PAYMENT_RECORD',
      entityId: existing.id,
      classId: existing.feeRecord.classId,
      sectionId: existing.feeRecord.sectionId,
      description: `${updatedAmount === 0 ? 'Reversed' : 'Modified'} payment ${existing.receiptNumber} (${existing.amountPaid} -> ${updatedAmount}, ${existing.paymentMethod} -> ${updatedMethod}). Reason: ${reason}`,
      metadata: {
        paymentId: existing.id,
        previousAmount: existing.amountPaid,
        updatedAmount,
        previousMethod: existing.paymentMethod,
        updatedMethod,
        modificationDate,
        modificationTime,
        reason,
      },
    });

    return result;
  }

  async getPaymentAuditHistory(paymentId: string, user: AuthUser) {
    this.assertStaffBillingRole(user);
    const schoolId = resolveEffectiveSchoolId(user);

    const payment = await this.prisma.paymentRecord.findFirst({
      where: { id: paymentId, schoolId },
      select: { id: true, studentId: true, receiptNumber: true, paymentDate: true, paymentTime: true },
    });
    if (!payment) throw new NotFoundException('Payment record not found.');

    await assertStudentAccess(this.prisma, user, payment.studentId, { allowInactiveForStaff: true });

    const auditRecords = await this.prisma.paymentAuditRecord.findMany({
      where: { schoolId, paymentId },
      orderBy: { modifiedAt: 'desc' },
      include: {
        modifiedBy: {
          select: {
            id: true,
            fullName: true,
            role: { select: { code: true, name: true } },
          },
        },
      },
    });

    return { payment, auditRecords };
  }

  async listAuditRecords(filter: BillingFilterDto, user: AuthUser) {
    this.assertStaffBillingRole(user);
    const schoolId = resolveEffectiveSchoolId(user, filter.schoolId);
    const { page, limit, skip } = normalizePagination(filter.page, filter.limit);
    const allowedClassIds = await this.resolveStaffAllowedClassIds(user, schoolId, filter.classId);

    if (allowedClassIds !== null && allowedClassIds.length === 0) {
      return buildPaginatedResult([], 0, page, limit);
    }

    const where: Prisma.PaymentAuditRecordWhereInput = {
      schoolId,
      ...(filter.feeRecordId ? { feeRecordId: filter.feeRecordId } : {}),
      ...(allowedClassIds !== null
        ? {
            payment: {
              feeRecord: {
                classId: allowedClassIds.length === 1 ? allowedClassIds[0] : { in: allowedClassIds },
              },
            },
          }
        : {}),
      ...(filter.studentId ? { studentId: filter.studentId } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.paymentAuditRecord.count({ where }),
      this.prisma.paymentAuditRecord.findMany({
        where,
        skip,
        take: limit,
        orderBy: { modifiedAt: 'desc' },
        include: {
          payment: {
            select: {
              id: true,
              receiptNumber: true,
              paymentDate: true,
              paymentTime: true,
              feeRecord: {
                select: {
                  admissionNo: true,
                  studentName: true,
                  className: true,
                  sectionName: true,
                  feeCategory: true,
                },
              },
            },
          },
          modifiedBy: {
            select: {
              id: true,
              fullName: true,
              role: { select: { code: true, name: true } },
            },
          },
        },
      }),
    ]);

    return buildPaginatedResult(items, total, page, limit);
  }
}
