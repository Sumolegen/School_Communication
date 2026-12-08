import { BadRequestException } from '@nestjs/common';

export enum BillingPaymentStatusValue {
  PENDING = 'PENDING',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  OVERPAID = 'OVERPAID',
}

export interface FeeStructureEntity {
  id: string;
  schoolId: string;
  academicYearId: string;
  classId: string;
  feeCategory: string;
  amount: number;
  description: string | null;
  dueDate: Date | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface FeeRecordEntity {
  id: string;
  schoolId: string;
  studentId: string;
  feeStructureId: string | null;
  admissionNo: string;
  studentName: string;
  classId: string;
  className: string;
  sectionId: string;
  sectionName: string;
  academicYearId: string;
  academicYearName: string;
  feeCategory: string;
  totalFeeAmount: number;
  discountAmount: number;
  finalFeeAmount: number;
  amountPaid: number;
  balanceAmount: number;
  paymentStatus: BillingPaymentStatusValue | string;
  dueDate: Date | null;
  remarks: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function computeFeeMetrics(
  totalFeeAmount: number,
  discountAmount: number,
  amountPaid: number,
): {
  totalFeeAmount: number;
  discountAmount: number;
  finalFeeAmount: number;
  amountPaid: number;
  balanceAmount: number;
  paymentStatus: BillingPaymentStatusValue;
} {
  const total = roundMoney(totalFeeAmount);
  const discount = roundMoney(discountAmount);
  const paid = roundMoney(amountPaid);

  if (!Number.isFinite(total) || total < 0) {
    throw new BadRequestException('Total fee amount must be zero or positive.');
  }
  if (!Number.isFinite(discount) || discount < 0) {
    throw new BadRequestException('Discount amount must be zero or positive.');
  }
  if (discount > total) {
    throw new BadRequestException('Discount amount cannot exceed total fee amount.');
  }
  if (!Number.isFinite(paid) || paid < 0) {
    throw new BadRequestException('Amount paid cannot be negative.');
  }

  const finalFeeAmount = roundMoney(total - discount);
  const balanceAmount = roundMoney(finalFeeAmount - paid);

  let paymentStatus: BillingPaymentStatusValue;
  if (balanceAmount < 0) {
    paymentStatus = BillingPaymentStatusValue.OVERPAID;
  } else if (balanceAmount === 0) {
    paymentStatus = BillingPaymentStatusValue.PAID;
  } else if (paid > 0) {
    paymentStatus = BillingPaymentStatusValue.PARTIALLY_PAID;
  } else {
    paymentStatus = BillingPaymentStatusValue.PENDING;
  }

  return {
    totalFeeAmount: total,
    discountAmount: discount,
    finalFeeAmount,
    amountPaid: paid,
    balanceAmount,
    paymentStatus,
  };
}
