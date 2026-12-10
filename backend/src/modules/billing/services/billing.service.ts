import {
  BadRequestException,
  ConflictException,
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
  assertClassAccess,
  assertStudentAccess,
  buildClassSectionSearchTokens,
  buildPaginatedResult,
  isFullSchoolAdmin,
  isVicePrincipalAllowedClass,
  normalizePagination,
  parseClassSectionSplit,
  resolveEffectiveSchoolId,
  sortBySearchPrefix,
  toDateOnly,
} from '@shared/utils';
import {
  BillingFilterDto,
} from '../dto/billing-filter.dto';
import {
  CreateFeeRecordDto,
  CreateFeeStructureDto,
  GenerateFeeRecordsDto,
} from '../dto/create-fee-record.dto';
import { RecordPaymentDto } from '../dto/record-payment.dto';
import { UpdateFeeRecordDto, UpdateFeeStructureDto } from '../dto/update-fee-record.dto';
import {
  BillingPaymentStatusValue,
  computeFeeMetrics,
  roundMoney,
} from '../entities/fee-record.entity';
import {
  formatIstDateDdMmYyyy,
  formatIstTime12Hour,
  generateReceiptNumber,
  getIstDateIso,
  getIstDateRangeBounds,
  getIstMonthRangeBounds,
  getIstYearRangeBounds,
} from '../entities/payment-record.entity';

@Injectable()
export class BillingService {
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
      throw new ForbiddenException('Only authorized billing staff can perform this operation.');
    }
  }

  private async resolveStaffAllowedClassIds(
    user: AuthUser,
    schoolId: string,
    requestedClassId?: string,
  ): Promise<string[] | null> {
    this.assertStaffBillingRole(user);

    if (isFullSchoolAdmin(user) || user.role === RoleCode.BILLING_STAFF) {
      if (requestedClassId) {
        await assertClassAccess(this.prisma, user, requestedClassId);
        return [requestedClassId];
      }
      return null;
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
          throw new ForbiddenException('Vice Principal can only access billing records from LKG to Class 8.');
        }
        return [requestedClassId];
      }
      return vpAllowedIds;
    }

    if (user.role === RoleCode.SECRETARY) {
      const assignedIds = user.assignedClassIds ?? [];
      if (requestedClassId) {
        if (!assignedIds.includes(requestedClassId)) {
          throw new ForbiddenException('Secretary Staff can only access billing records for their assigned classes.');
        }
        return [requestedClassId];
      }
      return assignedIds;
    }

    throw new ForbiddenException('Unauthorized billing role.');
  }

  async getDashboard(filter: BillingFilterDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user, filter.schoolId);
    const allowedClassIds = await this.resolveStaffAllowedClassIds(user, schoolId, filter.classId);

    if (allowedClassIds !== null && allowedClassIds.length === 0) {
      return {
        totalExpectedFees: 0,
        totalDiscounts: 0,
        totalFinalFees: 0,
        totalCollected: 0,
        totalPendingBalance: 0,
        overpaidAmount: 0,
        collectionRatePercent: 0,
        todayCollected: 0,
        monthCollected: 0,
        paymentCount: 0,
        statusCounts: { PENDING: 0, PARTIALLY_PAID: 0, PAID: 0, OVERPAID: 0, totalRecords: 0 },
        methodBreakdown: {
          CASH: { amount: 0, count: 0 },
          UPI: { amount: 0, count: 0 },
          BANK_TRANSFER: { amount: 0, count: 0 },
          CHEQUE: { amount: 0, count: 0 },
        },
        classBreakdown: [],
        recentPayments: [],
      };
    }

    const classFilterClause: Prisma.FeeRecordWhereInput = {
      schoolId,
      ...(allowedClassIds !== null
        ? { classId: allowedClassIds.length === 1 ? allowedClassIds[0] : { in: allowedClassIds } }
        : {}),
      ...(filter.academicYearId ? { academicYearId: filter.academicYearId } : {}),
    };

    const todayIso = getIstDateIso();
    const todayRange = getIstDateRangeBounds(todayIso, todayIso);
    const monthRange = getIstMonthRangeBounds();

    const paymentScopeFilter: Prisma.PaymentRecordWhereInput = {
      schoolId,
      feeRecord: classFilterClause,
    };

    const [feeRecords, payments, recentPayments] = await Promise.all([
      this.prisma.feeRecord.findMany({
        where: classFilterClause,
        select: {
          id: true,
          studentId: true,
          classId: true,
          className: true,
          totalFeeAmount: true,
          discountAmount: true,
          finalFeeAmount: true,
          amountPaid: true,
          balanceAmount: true,
          paymentStatus: true,
          schoolClass: { select: { displayOrder: true } },
        },
      }),
      this.prisma.paymentRecord.findMany({
        where: paymentScopeFilter,
        select: {
          amountPaid: true,
          paymentMethod: true,
          paidAt: true,
        },
      }),
      this.prisma.paymentRecord.findMany({
        where: paymentScopeFilter,
        orderBy: { paidAt: 'desc' },
        take: 8,
        include: {
          feeRecord: {
            select: {
              id: true,
              admissionNo: true,
              studentName: true,
              className: true,
              sectionName: true,
              feeCategory: true,
              paymentStatus: true,
              balanceAmount: true,
            },
          },
          recordedBy: { select: { id: true, fullName: true } },
        },
      }),
    ]);

    let totalExpectedFees = 0;
    let totalDiscounts = 0;
    let totalFinalFees = 0;
    let totalCollected = 0;
    let totalPendingBalance = 0;
    let overpaidAmount = 0;

    const statusCounts = {
      PENDING: 0,
      PARTIALLY_PAID: 0,
      PAID: 0,
      OVERPAID: 0,
      totalRecords: feeRecords.length,
    };

    const classMap = new Map<
      string,
      {
        classId: string;
        className: string;
        displayOrder: number;
        recordCount: number;
        studentIds: Set<string>;
        finalFeeAmount: number;
        amountPaid: number;
        balanceAmount: number;
      }
    >();

    for (const rec of feeRecords) {
      totalExpectedFees += rec.totalFeeAmount;
      totalDiscounts += rec.discountAmount;
      totalFinalFees += rec.finalFeeAmount;
      totalCollected += rec.amountPaid;

      if (rec.balanceAmount > 0) {
        totalPendingBalance += rec.balanceAmount;
      } else if (rec.balanceAmount < 0) {
        overpaidAmount += Math.abs(rec.balanceAmount);
      }

      if (rec.paymentStatus in statusCounts) {
        statusCounts[rec.paymentStatus as keyof Omit<typeof statusCounts, 'totalRecords'>] += 1;
      }

      const existingClass = classMap.get(rec.classId) ?? {
        classId: rec.classId,
        className: rec.className,
        displayOrder: rec.schoolClass?.displayOrder ?? 99,
        recordCount: 0,
        studentIds: new Set<string>(),
        finalFeeAmount: 0,
        amountPaid: 0,
        balanceAmount: 0,
      };
      existingClass.recordCount += 1;
      existingClass.studentIds.add(rec.studentId);
      existingClass.finalFeeAmount += rec.finalFeeAmount;
      existingClass.amountPaid += rec.amountPaid;
      existingClass.balanceAmount += rec.balanceAmount;
      classMap.set(rec.classId, existingClass);
    }

    let todayCollected = 0;
    let monthCollected = 0;
    const methodBreakdown: Record<string, { amount: number; count: number }> = {
      CASH: { amount: 0, count: 0 },
      UPI: { amount: 0, count: 0 },
      BANK_TRANSFER: { amount: 0, count: 0 },
      CHEQUE: { amount: 0, count: 0 },
    };

    let activePaymentCount = 0;
    for (const p of payments) {
      if (p.amountPaid <= 0) continue;
      activePaymentCount += 1;
      if (todayRange.start && todayRange.end && p.paidAt >= todayRange.start && p.paidAt <= todayRange.end) {
        todayCollected += p.amountPaid;
      }
      if (p.paidAt >= monthRange.start && p.paidAt <= monthRange.end) {
        monthCollected += p.amountPaid;
      }
      const bucket = methodBreakdown[p.paymentMethod];
      if (bucket) {
        bucket.amount = roundMoney(bucket.amount + p.amountPaid);
        bucket.count += 1;
      }
    }

    const roundedFinal = roundMoney(totalFinalFees);
    const roundedCollected = roundMoney(totalCollected);
    const collectionRatePercent =
      roundedFinal > 0 ? roundMoney(Math.min(100, (roundedCollected / roundedFinal) * 100)) : 0;

    const classBreakdown = Array.from(classMap.values())
      .sort((a, b) => a.displayOrder - b.displayOrder || a.className.localeCompare(b.className))
      .map((c) => ({
        classId: c.classId,
        className: c.className,
        studentCount: c.studentIds.size,
        recordCount: c.recordCount,
        finalFeeAmount: roundMoney(c.finalFeeAmount),
        amountPaid: roundMoney(c.amountPaid),
        balanceAmount: roundMoney(c.balanceAmount),
        collectionRatePercent:
          c.finalFeeAmount > 0 ? roundMoney(Math.min(100, (c.amountPaid / c.finalFeeAmount) * 100)) : 0,
      }));

    return {
      totalExpectedFees: roundMoney(totalExpectedFees),
      totalDiscounts: roundMoney(totalDiscounts),
      totalFinalFees: roundedFinal,
      totalCollected: roundedCollected,
      totalPendingBalance: roundMoney(totalPendingBalance),
      overpaidAmount: roundMoney(overpaidAmount),
      collectionRatePercent,
      todayCollected: roundMoney(todayCollected),
      monthCollected: roundMoney(monthCollected),
      paymentCount: activePaymentCount,
      statusCounts,
      methodBreakdown,
      classBreakdown,
      recentPayments,
    };
  }

  async listFeeStructures(filter: BillingFilterDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user, filter.schoolId);
    const allowedClassIds = await this.resolveStaffAllowedClassIds(user, schoolId, filter.classId);

    if (allowedClassIds !== null && allowedClassIds.length === 0) {
      return [];
    }

    return this.prisma.feeStructure.findMany({
      where: {
        schoolId,
        ...(allowedClassIds !== null
          ? { classId: allowedClassIds.length === 1 ? allowedClassIds[0] : { in: allowedClassIds } }
          : {}),
        ...(filter.academicYearId ? { academicYearId: filter.academicYearId } : {}),
        ...(filter.isActive !== undefined ? { isActive: filter.isActive === 'true' } : {}),
      },
      include: {
        schoolClass: { select: { id: true, name: true, displayOrder: true } },
        academicYear: { select: { id: true, name: true, isCurrent: true } },
        _count: { select: { feeRecords: true } },
      },
      orderBy: [{ academicYear: { isCurrent: 'desc' } }, { schoolClass: { displayOrder: 'asc' } }, { feeCategory: 'asc' }],
    });
  }

  async createFeeStructure(dto: CreateFeeStructureDto, user: AuthUser) {
    this.assertStaffBillingRole(user);
    const schoolClass = await assertClassAccess(this.prisma, user, dto.classId);
    const schoolId = schoolClass.schoolId;

    const academicYear = dto.academicYearId
      ? await this.prisma.academicYear.findFirst({ where: { id: dto.academicYearId, schoolId } })
      : await this.prisma.academicYear.findFirst({ where: { schoolId, isCurrent: true }, orderBy: { startDate: 'desc' } });

    if (!academicYear) {
      throw new NotFoundException('Academic year not found for this school.');
    }

    const cleanCategory = dto.feeCategory.trim();
    const existing = await this.prisma.feeStructure.findUnique({
      where: {
        schoolId_academicYearId_classId_feeCategory: {
          schoolId,
          academicYearId: academicYear.id,
          classId: schoolClass.id,
          feeCategory: cleanCategory,
        },
      },
    });

    if (existing) {
      throw new ConflictException(
        `Fee structure "${cleanCategory}" already exists for ${schoolClass.name} (${academicYear.name}).`,
      );
    }

    const created = await this.prisma.feeStructure.create({
      data: {
        schoolId,
        academicYearId: academicYear.id,
        classId: schoolClass.id,
        feeCategory: cleanCategory,
        amount: roundMoney(dto.amount),
        description: dto.description?.trim() || null,
        dueDate: dto.dueDate ? toDateOnly(dto.dueDate) : null,
      },
      include: {
        schoolClass: { select: { id: true, name: true, displayOrder: true } },
        academicYear: { select: { id: true, name: true, isCurrent: true } },
        _count: { select: { feeRecords: true } },
      },
    });

    let generatedCount = 0;
    if (dto.applyToExistingStudents) {
      const generationResult = await this.generateFeeRecordsFromStructure(created.id, { overwriteExisting: false }, user);
      generatedCount = generationResult.createdCount;
    }

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'FEE_STRUCTURE_CREATE',
      entityType: 'FEE_STRUCTURE',
      entityId: created.id,
      classId: schoolClass.id,
      description: `Created fee structure "${cleanCategory}" (${created.amount}) for ${schoolClass.name}.`,
    });

    return { feeStructure: created, generatedCount };
  }

  async updateFeeStructure(id: string, dto: UpdateFeeStructureDto, user: AuthUser) {
    this.assertStaffBillingRole(user);
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.feeStructure.findFirst({
      where: { id, schoolId },
      include: { schoolClass: { select: { id: true, name: true } } },
    });
    if (!existing) throw new NotFoundException('Fee structure not found.');

    await assertClassAccess(this.prisma, user, existing.classId);

    const nextCategory = dto.feeCategory !== undefined ? dto.feeCategory.trim() : existing.feeCategory;
    if (nextCategory !== existing.feeCategory) {
      const duplicate = await this.prisma.feeStructure.findFirst({
        where: {
          schoolId,
          academicYearId: existing.academicYearId,
          classId: existing.classId,
          feeCategory: nextCategory,
          id: { not: existing.id },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException(
          `Fee structure "${nextCategory}" already exists for ${existing.schoolClass.name}.`,
        );
      }
    }

    const shouldSyncRecords =
      dto.amount !== undefined || dto.feeCategory !== undefined || dto.dueDate !== undefined;

    const { updated, syncedCount } = await this.prisma.$transaction(async (tx) => {
      const updatedStructure = await tx.feeStructure.update({
        where: { id: existing.id },
        data: {
          ...(dto.feeCategory !== undefined ? { feeCategory: nextCategory } : {}),
          ...(dto.amount !== undefined ? { amount: roundMoney(dto.amount) } : {}),
          ...(dto.description !== undefined ? { description: dto.description ? dto.description.trim() : null } : {}),
          ...(dto.dueDate !== undefined ? { dueDate: dto.dueDate ? toDateOnly(dto.dueDate) : null } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        include: {
          schoolClass: { select: { id: true, name: true, displayOrder: true } },
          academicYear: { select: { id: true, name: true, isCurrent: true } },
          _count: { select: { feeRecords: true } },
        },
      });

      let updatedRecordsCount = 0;
      if (shouldSyncRecords) {
        const linkedRecords = await tx.feeRecord.findMany({
          where: {
            schoolId,
            OR: [
              { feeStructureId: existing.id },
              {
                academicYearId: existing.academicYearId,
                classId: existing.classId,
                feeCategory: { equals: existing.feeCategory, mode: 'insensitive' },
              },
            ],
          },
          select: {
            id: true,
            totalFeeAmount: true,
            discountAmount: true,
            amountPaid: true,
          },
        });

        for (const rec of linkedRecords) {
          const targetTotal = dto.amount !== undefined ? updatedStructure.amount : rec.totalFeeAmount;
          const metrics = computeFeeMetrics(targetTotal, rec.discountAmount, rec.amountPaid);
          await tx.feeRecord.update({
            where: { id: rec.id },
            data: {
              feeStructureId: updatedStructure.id,
              ...(dto.feeCategory !== undefined ? { feeCategory: updatedStructure.feeCategory } : {}),
              ...(dto.amount !== undefined
                ? {
                    totalFeeAmount: metrics.totalFeeAmount,
                    finalFeeAmount: metrics.finalFeeAmount,
                    balanceAmount: metrics.balanceAmount,
                    paymentStatus: metrics.paymentStatus,
                  }
                : {}),
              ...(dto.dueDate !== undefined ? { dueDate: updatedStructure.dueDate } : {}),
            },
          });
          updatedRecordsCount += 1;
        }
      }

      return { updated: updatedStructure, syncedCount: updatedRecordsCount };
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'FEE_STRUCTURE_UPDATE',
      entityType: 'FEE_STRUCTURE',
      entityId: updated.id,
      classId: existing.classId,
      description: `Updated fee structure "${updated.feeCategory}" (${updated.amount}) for ${existing.schoolClass.name} and synced ${syncedCount} student fee record(s).`,
    });

    return updated;
  }

  async generateFeeRecordsFromStructure(id: string, dto: GenerateFeeRecordsDto, user: AuthUser) {
    this.assertStaffBillingRole(user);
    const schoolId = resolveEffectiveSchoolId(user);
    const structure = await this.prisma.feeStructure.findFirst({
      where: { id, schoolId },
      include: {
        schoolClass: { select: { id: true, name: true } },
        academicYear: { select: { id: true, name: true } },
      },
    });
    if (!structure) throw new NotFoundException('Fee structure not found.');

    await assertClassAccess(this.prisma, user, structure.classId);

    const students = await this.prisma.studentProfile.findMany({
      where: {
        schoolId,
        academicYearId: structure.academicYearId,
        isActive: true,
        section: { classId: structure.classId },
      },
      include: {
        section: { select: { id: true, name: true } },
      },
    });

    if (students.length === 0) {
      return { createdCount: 0, updatedCount: 0, skippedCount: 0 };
    }

    const existingRecords = await this.prisma.feeRecord.findMany({
      where: {
        schoolId,
        academicYearId: structure.academicYearId,
        feeCategory: structure.feeCategory,
        studentId: { in: students.map((s) => s.id) },
      },
      select: { id: true, studentId: true, discountAmount: true, amountPaid: true },
    });

    const existingMap = new Map(existingRecords.map((r) => [r.studentId, r]));
    const missingStudents = students.filter((s) => !existingMap.has(s.id));

    const metrics = computeFeeMetrics(structure.amount, 0, 0);
    let createdCount = 0;

    if (missingStudents.length > 0) {
      const inserted = await this.prisma.feeRecord.createMany({
        data: missingStudents.map((stu) => ({
          schoolId,
          studentId: stu.id,
          feeStructureId: structure.id,
          admissionNo: stu.admissionNo,
          studentName: stu.fullName,
          classId: structure.classId,
          className: structure.schoolClass.name,
          sectionId: stu.section.id,
          sectionName: stu.section.name,
          academicYearId: structure.academicYearId,
          academicYearName: structure.academicYear.name,
          feeCategory: structure.feeCategory,
          totalFeeAmount: metrics.totalFeeAmount,
          discountAmount: 0,
          finalFeeAmount: metrics.finalFeeAmount,
          amountPaid: 0,
          balanceAmount: metrics.balanceAmount,
          paymentStatus: metrics.paymentStatus,
          dueDate: structure.dueDate,
          createdById: user.userId,
        })),
        skipDuplicates: true,
      });
      createdCount = inserted.count;
    }

    let updatedCount = 0;
    if (dto.overwriteExisting && existingRecords.length > 0) {
      await this.prisma.$transaction(
        existingRecords.map((rec) => {
          const syncedMetrics = computeFeeMetrics(structure.amount, rec.discountAmount, rec.amountPaid);
          return this.prisma.feeRecord.update({
            where: { id: rec.id },
            data: {
              feeStructureId: structure.id,
              totalFeeAmount: syncedMetrics.totalFeeAmount,
              finalFeeAmount: syncedMetrics.finalFeeAmount,
              balanceAmount: syncedMetrics.balanceAmount,
              paymentStatus: syncedMetrics.paymentStatus,
              dueDate: structure.dueDate,
            },
          });
        }),
      );
      updatedCount = existingRecords.length;
    }

    const skippedCount = Math.max(0, students.length - createdCount - updatedCount);

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'FEE_RECORDS_BULK_GENERATE',
      entityType: 'FEE_RECORD',
      entityId: structure.id,
      classId: structure.classId,
      description: `Generated ${createdCount} fee record(s) from "${structure.feeCategory}" for ${structure.schoolClass.name}.`,
    });

    return { createdCount, updatedCount, skippedCount };
  }

  async listFeeRecords(filter: BillingFilterDto, user: AuthUser) {
    this.assertParentPortalEnabled(user);
    const schoolId = resolveEffectiveSchoolId(user, filter.schoolId);
    const { page, limit, skip } = normalizePagination(filter.page, filter.limit);

    const where: Prisma.FeeRecordWhereInput = { schoolId };

    if (user.role === RoleCode.PARENT) {
      if (user.linkedStudentIds.length === 0) {
        return buildPaginatedResult([], 0, page, limit);
      }
      if (filter.studentId && !user.linkedStudentIds.includes(filter.studentId)) {
        throw new ForbiddenException('Parents may only view fee records for their linked children.');
      }
      where.studentId = filter.studentId ? filter.studentId : { in: user.linkedStudentIds };
    } else {
      const allowedClassIds = await this.resolveStaffAllowedClassIds(user, schoolId, filter.classId);
      if (allowedClassIds !== null) {
        if (allowedClassIds.length === 0) {
          return buildPaginatedResult([], 0, page, limit);
        }
        where.classId = allowedClassIds.length === 1 ? allowedClassIds[0] : { in: allowedClassIds };
      }
      if (filter.studentId) {
        where.studentId = filter.studentId;
      }
    }

    if (filter.sectionId) where.sectionId = filter.sectionId;
    if (filter.academicYearId) where.academicYearId = filter.academicYearId;
    if (filter.feeCategory) {
      where.feeCategory = { contains: filter.feeCategory.trim(), mode: 'insensitive' };
    }
    if (filter.paymentStatus === BillingPaymentStatusValue.PAID) {
      where.paymentStatus = { in: [BillingPaymentStatusValue.PAID, BillingPaymentStatusValue.OVERPAID] };
    } else if (filter.paymentStatus === BillingPaymentStatusValue.PENDING) {
      where.paymentStatus = { in: [BillingPaymentStatusValue.PENDING, BillingPaymentStatusValue.PARTIALLY_PAID] };
    } else if (filter.paymentStatus) {
      where.paymentStatus = filter.paymentStatus;
    }
    if (filter.outstandingOnly === 'true') {
      where.balanceAmount = { gt: 0 };
    }
    const trimmedSearch = filter.search?.trim();
    if (trimmedSearch) {
      where.OR = [
        { studentName: { contains: trimmedSearch, mode: 'insensitive' } },
        { admissionNo: { contains: trimmedSearch, mode: 'insensitive' } },
        { feeCategory: { contains: trimmedSearch, mode: 'insensitive' } },
        { className: { contains: trimmedSearch, mode: 'insensitive' } },
        { sectionName: { contains: trimmedSearch, mode: 'insensitive' } },
        ...parseClassSectionSplit(trimmedSearch).map((s) => ({
          AND: [
            { className: { contains: s.classQuery, mode: 'insensitive' as const } },
            { sectionName: { contains: s.sectionQuery, mode: 'insensitive' as const } },
          ],
        })),
      ];
      const matched = await this.prisma.feeRecord.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { studentName: 'asc' }],
        include: {
          schoolClass: { select: { id: true, name: true, displayOrder: true } },
          _count: { select: { payments: true } },
        },
      });
      const sorted = sortBySearchPrefix(matched, trimmedSearch, (r) => [
        r.studentName,
        r.admissionNo,
        r.feeCategory,
        ...buildClassSectionSearchTokens(r.className, r.sectionName),
      ]);
      return buildPaginatedResult(sorted.slice(skip, skip + limit), sorted.length, page, limit);
    }

    const [total, items] = await Promise.all([
      this.prisma.feeRecord.count({ where }),
      this.prisma.feeRecord.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ updatedAt: 'desc' }, { studentName: 'asc' }],
        include: {
          schoolClass: { select: { id: true, name: true, displayOrder: true } },
          _count: { select: { payments: true } },
        },
      }),
    ]);

    return buildPaginatedResult(items, total, page, limit);
  }

  async listOutstandingFees(filter: BillingFilterDto, user: AuthUser) {
    this.assertStaffBillingRole(user);
    const scopedFilter: BillingFilterDto = {
      ...filter,
      outstandingOnly: 'true',
    };

    const schoolId = resolveEffectiveSchoolId(user, filter.schoolId);
    const allowedClassIds = await this.resolveStaffAllowedClassIds(user, schoolId, filter.classId);
    const { page, limit, skip } = normalizePagination(filter.page, filter.limit);

    if (allowedClassIds !== null && allowedClassIds.length === 0) {
      return {
        ...buildPaginatedResult([], 0, page, limit),
        summary: { totalOutstandingAmount: 0, studentsWithDueCount: 0, pendingCount: 0, partiallyPaidCount: 0 },
      };
    }

    const where: Prisma.FeeRecordWhereInput = {
      schoolId,
      balanceAmount: { gt: 0 },
      ...(allowedClassIds !== null
        ? { classId: allowedClassIds.length === 1 ? allowedClassIds[0] : { in: allowedClassIds } }
        : {}),
      ...(scopedFilter.sectionId ? { sectionId: scopedFilter.sectionId } : {}),
      ...(scopedFilter.academicYearId ? { academicYearId: scopedFilter.academicYearId } : {}),
      ...(scopedFilter.feeCategory
        ? { feeCategory: { contains: scopedFilter.feeCategory.trim(), mode: 'insensitive' } }
        : {}),
      ...(scopedFilter.paymentStatus === BillingPaymentStatusValue.PAID
        ? { paymentStatus: { in: [BillingPaymentStatusValue.PAID, BillingPaymentStatusValue.OVERPAID] } }
        : scopedFilter.paymentStatus === BillingPaymentStatusValue.PENDING
          ? { paymentStatus: { in: [BillingPaymentStatusValue.PENDING, BillingPaymentStatusValue.PARTIALLY_PAID] } }
          : scopedFilter.paymentStatus
            ? { paymentStatus: scopedFilter.paymentStatus }
            : {}),
      ...(scopedFilter.search
        ? {
            OR: [
              { studentName: { contains: scopedFilter.search.trim(), mode: 'insensitive' } },
              { admissionNo: { contains: scopedFilter.search.trim(), mode: 'insensitive' } },
              { feeCategory: { contains: scopedFilter.search.trim(), mode: 'insensitive' } },
              { className: { contains: scopedFilter.search.trim(), mode: 'insensitive' } },
              { sectionName: { contains: scopedFilter.search.trim(), mode: 'insensitive' } },
              ...parseClassSectionSplit(scopedFilter.search.trim()).map((s) => ({
                AND: [
                  { className: { contains: s.classQuery, mode: 'insensitive' as const } },
                  { sectionName: { contains: s.sectionQuery, mode: 'insensitive' as const } },
                ],
              })),
            ],
          }
        : {}),
    };

    const trimmedSearch = scopedFilter.search?.trim();
    const [matchedItems, allDue] = await Promise.all([
      this.prisma.feeRecord.findMany({
        where,
        ...(trimmedSearch ? {} : { skip, take: limit }),
        orderBy: [{ balanceAmount: 'desc' }, { studentName: 'asc' }],
        include: {
          schoolClass: { select: { id: true, name: true, displayOrder: true } },
          student: { select: { guardianPhone: true } },
          _count: { select: { payments: true } },
        },
      }),
      this.prisma.feeRecord.findMany({
        where,
        select: { studentId: true, balanceAmount: true, paymentStatus: true },
      }),
    ]);

    const sortedItems = trimmedSearch
      ? sortBySearchPrefix(matchedItems, trimmedSearch, (r) => [
          r.studentName,
          r.admissionNo,
          r.feeCategory,
          ...buildClassSectionSearchTokens(r.className, r.sectionName),
        ])
      : matchedItems;
    const total = trimmedSearch ? sortedItems.length : await this.prisma.feeRecord.count({ where });
    const items = trimmedSearch ? sortedItems.slice(skip, skip + limit) : sortedItems;

    const studentSet = new Set<string>();
    let totalOutstandingAmount = 0;
    let pendingCount = 0;
    let partiallyPaidCount = 0;

    for (const row of allDue) {
      studentSet.add(row.studentId);
      totalOutstandingAmount += row.balanceAmount;
      if (row.paymentStatus === BillingPaymentStatusValue.PENDING) pendingCount += 1;
      if (row.paymentStatus === BillingPaymentStatusValue.PARTIALLY_PAID) partiallyPaidCount += 1;
    }

    return {
      ...buildPaginatedResult(items, total, page, limit),
      summary: {
        totalOutstandingAmount: roundMoney(totalOutstandingAmount),
        studentsWithDueCount: studentSet.size,
        pendingCount,
        partiallyPaidCount,
      },
    };
  }

  async getStudentFeeDetails(studentId: string, user: AuthUser) {
    this.assertParentPortalEnabled(user);
    await assertStudentAccess(this.prisma, user, studentId, { allowInactiveForStaff: true });

    const [student, feeRecords, payments] = await Promise.all([
      this.prisma.studentProfile.findUnique({
        where: { id: studentId },
        include: {
          section: {
            include: {
              schoolClass: { select: { id: true, name: true, displayOrder: true } },
            },
          },
          academicYear: { select: { id: true, name: true, isCurrent: true } },
          parentLinks: {
            include: {
              parentUser: { select: { id: true, fullName: true, phone: true, email: true } },
            },
          },
        },
      }),
      this.prisma.feeRecord.findMany({
        where: { studentId },
        orderBy: [{ academicYear: { startDate: 'desc' } }, { createdAt: 'desc' }],
        include: {
          payments: {
            orderBy: { paidAt: 'desc' },
            include: {
              recordedBy: { select: { id: true, fullName: true } },
              _count: { select: { auditRecords: true } },
            },
          },
        },
      }),
      this.prisma.paymentRecord.findMany({
        where: { studentId },
        orderBy: { paidAt: 'desc' },
        include: {
          feeRecord: {
            select: {
              id: true,
              studentName: true,
              admissionNo: true,
              className: true,
              sectionName: true,
              feeCategory: true,
              academicYearName: true,
              finalFeeAmount: true,
              amountPaid: true,
              balanceAmount: true,
            },
          },
          recordedBy: { select: { id: true, fullName: true } },
          _count: { select: { auditRecords: true } },
        },
      }),
    ]);

    if (!student) throw new NotFoundException('Student not found.');

    const totals = feeRecords.reduce(
      (acc, r) => {
        acc.totalFeeAmount += r.totalFeeAmount;
        acc.discountAmount += r.discountAmount;
        acc.finalFeeAmount += r.finalFeeAmount;
        acc.amountPaid += r.amountPaid;
        acc.balanceAmount += r.balanceAmount;
        return acc;
      },
      { totalFeeAmount: 0, discountAmount: 0, finalFeeAmount: 0, amountPaid: 0, balanceAmount: 0 },
    );

    const summaryMetrics = computeFeeMetrics(totals.totalFeeAmount, totals.discountAmount, totals.amountPaid);

    return {
      student,
      summary: {
        ...summaryMetrics,
        totalFeeRecords: feeRecords.length,
        totalPaymentsCount: payments.length,
      },
      feeRecords,
      payments,
    };
  }

  async createFeeRecord(dto: CreateFeeRecordDto, user: AuthUser) {
    this.assertStaffBillingRole(user);
    await assertStudentAccess(this.prisma, user, dto.studentId);

    const student = await this.prisma.studentProfile.findUnique({
      where: { id: dto.studentId },
      include: {
        section: {
          include: {
            schoolClass: { select: { id: true, name: true } },
          },
        },
        academicYear: { select: { id: true, name: true } },
      },
    });
    if (!student) throw new NotFoundException('Student not found.');

    const schoolId = student.schoolId;
    const academicYear = dto.academicYearId
      ? await this.prisma.academicYear.findFirst({ where: { id: dto.academicYearId, schoolId } })
      : student.academicYear;

    if (!academicYear) throw new NotFoundException('Academic year not found in this school.');

    if (dto.feeStructureId) {
      const structure = await this.prisma.feeStructure.findFirst({
        where: { id: dto.feeStructureId, schoolId },
      });
      if (!structure) throw new NotFoundException('Fee structure not found.');
      if (structure.classId !== student.section.classId) {
        throw new BadRequestException('Selected fee structure belongs to a different class.');
      }
    }

    const cleanCategory = dto.feeCategory.trim();
    const existing = await this.prisma.feeRecord.findUnique({
      where: {
        schoolId_studentId_academicYearId_feeCategory: {
          schoolId,
          studentId: student.id,
          academicYearId: academicYear.id,
          feeCategory: cleanCategory,
        },
      },
    });
    if (existing) {
      throw new ConflictException(
        `Fee record for "${cleanCategory}" already exists for ${student.fullName} in ${academicYear.name}.`,
      );
    }

    if (!Number.isFinite(dto.totalFeeAmount) || roundMoney(dto.totalFeeAmount) <= 0) {
      throw new BadRequestException('Total fee amount must be greater than zero.');
    }

    const metrics = computeFeeMetrics(dto.totalFeeAmount, dto.discountAmount ?? 0, 0);

    const created = await this.prisma.feeRecord.create({
      data: {
        schoolId,
        studentId: student.id,
        feeStructureId: dto.feeStructureId ?? null,
        admissionNo: student.admissionNo,
        studentName: student.fullName,
        classId: student.section.classId,
        className: student.section.schoolClass.name,
        sectionId: student.sectionId,
        sectionName: student.section.name,
        academicYearId: academicYear.id,
        academicYearName: academicYear.name,
        feeCategory: cleanCategory,
        totalFeeAmount: metrics.totalFeeAmount,
        discountAmount: metrics.discountAmount,
        finalFeeAmount: metrics.finalFeeAmount,
        amountPaid: 0,
        balanceAmount: metrics.balanceAmount,
        paymentStatus: metrics.paymentStatus,
        dueDate: dto.dueDate ? toDateOnly(dto.dueDate) : null,
        remarks: dto.remarks?.trim() || null,
        createdById: user.userId,
      },
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'FEE_RECORD_CREATE',
      entityType: 'FEE_RECORD',
      entityId: created.id,
      classId: student.section.classId,
      sectionId: student.sectionId,
      description: `Created "${cleanCategory}" fee record (${metrics.finalFeeAmount}) for ${student.fullName}.`,
    });

    return created;
  }

  async updateFeeRecord(id: string, dto: UpdateFeeRecordDto, user: AuthUser) {
    this.assertStaffBillingRole(user);
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.feeRecord.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Fee record not found.');

    await assertStudentAccess(this.prisma, user, existing.studentId, { allowInactiveForStaff: true });

    if (dto.totalFeeAmount !== undefined && (!Number.isFinite(dto.totalFeeAmount) || roundMoney(dto.totalFeeAmount) <= 0)) {
      throw new BadRequestException('Total fee amount must be greater than zero.');
    }

    const nextTotal = dto.totalFeeAmount ?? existing.totalFeeAmount;
    const nextDiscount = dto.discountAmount ?? existing.discountAmount;
    const metrics = computeFeeMetrics(nextTotal, nextDiscount, existing.amountPaid);

    const updated = await this.prisma.feeRecord.update({
      where: { id: existing.id },
      data: {
        ...(dto.feeCategory !== undefined ? { feeCategory: dto.feeCategory.trim() } : {}),
        totalFeeAmount: metrics.totalFeeAmount,
        discountAmount: metrics.discountAmount,
        finalFeeAmount: metrics.finalFeeAmount,
        balanceAmount: metrics.balanceAmount,
        paymentStatus: metrics.paymentStatus,
        ...(dto.dueDate !== undefined ? { dueDate: dto.dueDate ? toDateOnly(dto.dueDate) : null } : {}),
        ...(dto.remarks !== undefined ? { remarks: dto.remarks ? dto.remarks.trim() : null } : {}),
      },
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'FEE_RECORD_UPDATE',
      entityType: 'FEE_RECORD',
      entityId: updated.id,
      classId: existing.classId,
      sectionId: existing.sectionId,
      description: `Updated "${updated.feeCategory}" fee record for ${existing.studentName} (Final: ${metrics.finalFeeAmount}, Status: ${metrics.paymentStatus}).`,
    });

    return updated;
  }

  async recordPayment(dto: RecordPaymentDto, user: AuthUser) {
    this.assertStaffBillingRole(user);
    const schoolId = resolveEffectiveSchoolId(user);

    const feeRecord = await this.prisma.feeRecord.findFirst({
      where: { id: dto.feeRecordId, schoolId },
    });
    if (!feeRecord) throw new NotFoundException('Fee record not found.');

    await assertStudentAccess(this.prisma, user, feeRecord.studentId, { allowInactiveForStaff: true });

    const amount = roundMoney(dto.amountPaid);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Payment amount must be greater than zero.');
    }

    const now = new Date();
    const paymentDate = formatIstDateDdMmYyyy(now);
    const paymentTime = formatIstTime12Hour(now);
    const receiptNumber = generateReceiptNumber(now);

    const result = await this.prisma.$transaction(async (tx) => {
      const payment = await tx.paymentRecord.create({
        data: {
          schoolId,
          studentId: feeRecord.studentId,
          feeRecordId: feeRecord.id,
          receiptNumber,
          amountPaid: amount,
          paymentMethod: dto.paymentMethod as unknown as PaymentMethod,
          referenceNumber: dto.referenceNumber?.trim() || null,
          remarks: dto.remarks?.trim() || null,
          paidAt: now,
          paymentDate,
          paymentTime,
          recordedById: user.userId,
        },
        include: {
          recordedBy: { select: { id: true, fullName: true } },
        },
      });

      const aggregate = await tx.paymentRecord.aggregate({
        where: { feeRecordId: feeRecord.id },
        _sum: { amountPaid: true },
      });

      const totalPaid = aggregate._sum.amountPaid ?? 0;
      const metrics = computeFeeMetrics(feeRecord.totalFeeAmount, feeRecord.discountAmount, totalPaid);

      const updatedFeeRecord = await tx.feeRecord.update({
        where: { id: feeRecord.id },
        data: {
          amountPaid: metrics.amountPaid,
          balanceAmount: metrics.balanceAmount,
          paymentStatus: metrics.paymentStatus,
        },
      });

      return { payment, feeRecord: updatedFeeRecord };
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'BILLING_PAYMENT_RECORD',
      entityType: 'PAYMENT_RECORD',
      entityId: result.payment.id,
      classId: feeRecord.classId,
      sectionId: feeRecord.sectionId,
      description: `Recorded ${dto.paymentMethod} payment of ${amount} (${receiptNumber}) for ${feeRecord.studentName}.`,
      metadata: {
        feeRecordId: feeRecord.id,
        receiptNumber,
        amountPaid: amount,
        paymentMethod: dto.paymentMethod,
        paymentDate,
        paymentTime,
        newStatus: result.feeRecord.paymentStatus,
      },
    });

    return result;
  }

  async getReports(filter: BillingFilterDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user, filter.schoolId);
    const allowedClassIds = await this.resolveStaffAllowedClassIds(user, schoolId, filter.classId);

    const reportType = filter.reportType ?? 'daily';
    let periodLabel = '';
    let range: { start?: Date; end?: Date } = {};

    if (reportType === 'daily') {
      const targetIso = filter.date ?? getIstDateIso();
      range = getIstDateRangeBounds(targetIso, targetIso);
      periodLabel = formatIstDateDdMmYyyy(new Date(`${targetIso}T12:00:00.000+05:30`));
    } else if (reportType === 'monthly') {
      const m = getIstMonthRangeBounds(filter.month);
      range = { start: m.start, end: m.end };
      periodLabel = m.monthKey;
    } else if (reportType === 'yearly') {
      const y = getIstYearRangeBounds(filter.year);
      range = { start: y.start, end: y.end };
      periodLabel = y.yearKey;
    } else {
      if (filter.startDate || filter.endDate) {
        range = getIstDateRangeBounds(filter.startDate, filter.endDate);
        periodLabel = `${filter.startDate ?? 'Start'} to ${filter.endDate ?? 'Present'}`;
      } else {
        periodLabel = 'All Classes';
      }
    }

    if (allowedClassIds !== null && allowedClassIds.length === 0) {
      return {
        reportType,
        periodLabel,
        summary: {
          totalCollected: 0,
          paymentCount: 0,
          totalExpected: 0,
          totalBalance: 0,
          cashTotal: 0,
          upiTotal: 0,
          bankTransferTotal: 0,
          chequeTotal: 0,
        },
        timeline: [],
        classBreakdown: [],
        payments: [],
      };
    }

    const feeWhere: Prisma.FeeRecordWhereInput = {
      schoolId,
      ...(allowedClassIds !== null
        ? { classId: allowedClassIds.length === 1 ? allowedClassIds[0] : { in: allowedClassIds } }
        : {}),
      ...(filter.academicYearId ? { academicYearId: filter.academicYearId } : {}),
    };

    const paymentWhere: Prisma.PaymentRecordWhereInput = {
      schoolId,
      feeRecord: feeWhere,
      ...(filter.paymentMethod ? { paymentMethod: filter.paymentMethod as unknown as PaymentMethod } : {}),
      ...(range.start || range.end
        ? {
            paidAt: {
              ...(range.start ? { gte: range.start } : {}),
              ...(range.end ? { lte: range.end } : {}),
            },
          }
        : {}),
    };

    const [feeRecords, payments] = await Promise.all([
      this.prisma.feeRecord.findMany({
        where: feeWhere,
        include: { schoolClass: { select: { displayOrder: true } } },
      }),
      this.prisma.paymentRecord.findMany({
        where: paymentWhere,
        orderBy: { paidAt: 'desc' },
        include: {
          feeRecord: {
            select: {
              id: true,
              admissionNo: true,
              studentName: true,
              classId: true,
              className: true,
              sectionName: true,
              feeCategory: true,
              paymentStatus: true,
              balanceAmount: true,
            },
          },
          recordedBy: { select: { id: true, fullName: true } },
        },
      }),
    ]);

    let totalCollected = 0;
    let cashTotal = 0;
    let upiTotal = 0;
    let bankTransferTotal = 0;
    let chequeTotal = 0;

    const timelineMap = new Map<string, { dateLabel: string; amount: number; count: number }>();
    const classPaymentsMap = new Map<string, number>();

    let activePaymentCount = 0;
    for (const p of payments) {
      if (p.amountPaid <= 0) continue;
      activePaymentCount += 1;
      totalCollected += p.amountPaid;
      if (p.paymentMethod === 'CASH') cashTotal += p.amountPaid;
      else if (p.paymentMethod === 'UPI') upiTotal += p.amountPaid;
      else if (p.paymentMethod === 'BANK_TRANSFER') bankTransferTotal += p.amountPaid;
      else if (p.paymentMethod === 'CHEQUE') chequeTotal += p.amountPaid;

      const dayBucket = timelineMap.get(p.paymentDate) ?? {
        dateLabel: p.paymentDate,
        amount: 0,
        count: 0,
      };
      dayBucket.amount = roundMoney(dayBucket.amount + p.amountPaid);
      dayBucket.count += 1;
      timelineMap.set(p.paymentDate, dayBucket);

      const cId = p.feeRecord.classId;
      classPaymentsMap.set(cId, roundMoney((classPaymentsMap.get(cId) ?? 0) + p.amountPaid));
    }

    const classMap = new Map<
      string,
      {
        classId: string;
        className: string;
        displayOrder: number;
        totalFinalFees: number;
        totalCollectedAllTime: number;
        periodCollected: number;
        totalBalance: number;
        paidCount: number;
        partiallyPaidCount: number;
        pendingCount: number;
        overpaidCount: number;
      }
    >();

    let totalExpected = 0;
    let totalBalance = 0;

    for (const rec of feeRecords) {
      totalExpected += rec.finalFeeAmount;
      if (rec.balanceAmount > 0) totalBalance += rec.balanceAmount;

      const entry = classMap.get(rec.classId) ?? {
        classId: rec.classId,
        className: rec.className,
        displayOrder: rec.schoolClass?.displayOrder ?? 99,
        totalFinalFees: 0,
        totalCollectedAllTime: 0,
        periodCollected: classPaymentsMap.get(rec.classId) ?? 0,
        totalBalance: 0,
        paidCount: 0,
        partiallyPaidCount: 0,
        pendingCount: 0,
        overpaidCount: 0,
      };
      entry.totalFinalFees = roundMoney(entry.totalFinalFees + rec.finalFeeAmount);
      entry.totalCollectedAllTime = roundMoney(entry.totalCollectedAllTime + rec.amountPaid);
      if (rec.balanceAmount > 0) {
        entry.totalBalance = roundMoney(entry.totalBalance + rec.balanceAmount);
      }
      if (rec.paymentStatus === BillingPaymentStatusValue.PAID) entry.paidCount += 1;
      else if (rec.paymentStatus === BillingPaymentStatusValue.PARTIALLY_PAID) entry.partiallyPaidCount += 1;
      else if (rec.paymentStatus === BillingPaymentStatusValue.PENDING) entry.pendingCount += 1;
      else if (rec.paymentStatus === BillingPaymentStatusValue.OVERPAID) entry.overpaidCount += 1;

      classMap.set(rec.classId, entry);
    }

    return {
      reportType,
      periodLabel,
      summary: {
        totalCollected: roundMoney(totalCollected),
        paymentCount: activePaymentCount,
        totalExpected: roundMoney(totalExpected),
        totalBalance: roundMoney(totalBalance),
        cashTotal: roundMoney(cashTotal),
        upiTotal: roundMoney(upiTotal),
        bankTransferTotal: roundMoney(bankTransferTotal),
        chequeTotal: roundMoney(chequeTotal),
      },
      timeline: Array.from(timelineMap.values()),
      classBreakdown: Array.from(classMap.values()).sort(
        (a, b) => a.displayOrder - b.displayOrder || a.className.localeCompare(b.className),
      ),
      payments,
    };
  }
}
