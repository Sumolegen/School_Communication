import { PaginatedResponse } from '@/types';

export type PaymentMethod = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE';

export type BillingPaymentStatus = 'PENDING' | 'PARTIALLY_PAID' | 'PAID' | 'OVERPAID';

export interface FeeStructureItem {
  id: string;
  schoolId: string;
  academicYearId: string;
  classId: string;
  feeCategory: string;
  amount: number;
  description?: string | null;
  dueDate?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  schoolClass?: { id: string; name: string; displayOrder?: number };
  academicYear?: { id: string; name: string; isCurrent?: boolean };
  _count?: { feeRecords: number };
}

export interface FeeRecordItem {
  id: string;
  schoolId: string;
  studentId: string;
  feeStructureId?: string | null;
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
  paymentStatus: BillingPaymentStatus;
  dueDate?: string | null;
  remarks?: string | null;
  createdById?: string | null;
  createdAt: string;
  updatedAt: string;
  schoolClass?: { id: string; name: string; displayOrder?: number };
  student?: { guardianPhone?: string | null };
  payments?: PaymentRecordItem[];
  _count?: { payments: number };
}

export interface PaymentRecordItem {
  id: string;
  schoolId: string;
  studentId: string;
  feeRecordId: string;
  receiptNumber: string;
  amountPaid: number;
  paymentMethod: PaymentMethod;
  referenceNumber?: string | null;
  remarks?: string | null;
  paidAt: string;
  paymentDate: string;
  paymentTime: string;
  recordedById: string;
  createdAt: string;
  updatedAt: string;
  feeRecord?: {
    id: string;
    admissionNo: string;
    studentName: string;
    classId?: string;
    className: string;
    sectionId?: string;
    sectionName: string;
    academicYearId?: string;
    academicYearName?: string;
    feeCategory: string;
    totalFeeAmount?: number;
    discountAmount?: number;
    finalFeeAmount?: number;
    amountPaid?: number;
    balanceAmount?: number;
    paymentStatus?: BillingPaymentStatus;
  };
  recordedBy?: {
    id: string;
    fullName: string;
    role?: { code: string; name: string };
    staffProfile?: { employeeCode?: string; designation?: string } | null;
  };
  _count?: { auditRecords: number };
}

export interface PaymentAuditRecordItem {
  id: string;
  schoolId: string;
  paymentId: string;
  feeRecordId: string;
  studentId: string;
  previousAmount: number;
  updatedAmount: number;
  previousPaymentMethod: PaymentMethod;
  updatedPaymentMethod: PaymentMethod;
  previousReferenceNumber?: string | null;
  updatedReferenceNumber?: string | null;
  previousRemarks?: string | null;
  updatedRemarks?: string | null;
  modifiedById: string;
  modifiedAt: string;
  modificationDate: string;
  modificationTime: string;
  reason: string;
  modifiedBy?: {
    id: string;
    fullName: string;
    role?: { code: string; name: string };
  };
  payment?: {
    id: string;
    receiptNumber: string;
    paymentDate: string;
    paymentTime: string;
    feeRecord?: {
      admissionNo: string;
      studentName: string;
      className: string;
      sectionName: string;
      feeCategory: string;
    };
  };
}

export interface FeeReceiptData extends PaymentRecordItem {
  school: {
    id: string;
    name: string;
    schoolCode: string;
    contactPhone?: string | null;
    contactEmail?: string | null;
    address?: string | null;
    logoUrl?: string | null;
    primaryColor?: string;
  };
}

export interface BillingDashboardResponse {
  totalExpectedFees: number;
  totalDiscounts: number;
  totalFinalFees: number;
  totalCollected: number;
  totalPendingBalance: number;
  overpaidAmount: number;
  collectionRatePercent: number;
  todayCollected: number;
  monthCollected: number;
  paymentCount: number;
  statusCounts: {
    PENDING: number;
    PARTIALLY_PAID: number;
    PAID: number;
    OVERPAID: number;
    totalRecords: number;
  };
  methodBreakdown: Record<PaymentMethod, { amount: number; count: number }>;
  classBreakdown: Array<{
    classId: string;
    className: string;
    studentCount: number;
    recordCount: number;
    finalFeeAmount: number;
    amountPaid: number;
    balanceAmount: number;
    collectionRatePercent: number;
  }>;
  recentPayments: PaymentRecordItem[];
}

export interface StudentFeeDetailsResponse {
  student: {
    id: string;
    admissionNo: string;
    fullName: string;
    rollNo?: string | null;
    guardianPhone?: string | null;
    isActive: boolean;
    section: {
      id: string;
      name: string;
      schoolClass: { id: string; name: string; displayOrder?: number };
    };
    academicYear: { id: string; name: string; isCurrent?: boolean };
    parentLinks?: Array<{
      relationship: string;
      parentUser: { id: string; fullName: string; phone: string; email?: string | null };
    }>;
  };
  summary: {
    totalFeeAmount: number;
    discountAmount: number;
    finalFeeAmount: number;
    amountPaid: number;
    balanceAmount: number;
    paymentStatus: BillingPaymentStatus;
    totalFeeRecords: number;
    totalPaymentsCount: number;
  };
  feeRecords: FeeRecordItem[];
  payments: PaymentRecordItem[];
}

export interface OutstandingFeesResponse extends PaginatedResponse<FeeRecordItem> {
  summary: {
    totalOutstandingAmount: number;
    studentsWithDueCount: number;
    pendingCount: number;
    partiallyPaidCount: number;
  };
}

export interface FeeReportResponse {
  reportType: 'daily' | 'monthly' | 'yearly' | 'class-wise';
  periodLabel: string;
  summary: {
    totalCollected: number;
    paymentCount: number;
    totalExpected: number;
    totalBalance: number;
    cashTotal: number;
    upiTotal: number;
    bankTransferTotal: number;
    chequeTotal: number;
  };
  timeline: Array<{ dateLabel: string; amount: number; count: number }>;
  classBreakdown: Array<{
    classId: string;
    className: string;
    totalFinalFees: number;
    totalCollectedAllTime: number;
    periodCollected: number;
    totalBalance: number;
    paidCount: number;
    partiallyPaidCount: number;
    pendingCount: number;
    overpaidCount: number;
  }>;
  payments: PaymentRecordItem[];
}

export interface BillingFilterParams {
  studentId?: string;
  feeRecordId?: string;
  classId?: string;
  sectionId?: string;
  academicYearId?: string;
  feeCategory?: string;
  paymentStatus?: BillingPaymentStatus | '';
  paymentMethod?: PaymentMethod | '';
  outstandingOnly?: string;
  isActive?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
  reportType?: 'daily' | 'monthly' | 'yearly' | 'class-wise';
  date?: string;
  month?: string;
  year?: string;
  page?: number;
  limit?: number;
}

export interface CreateFeeStructurePayload {
  classId: string;
  academicYearId?: string;
  feeCategory: string;
  amount: number;
  description?: string;
  dueDate?: string;
  applyToExistingStudents?: boolean;
}

export interface UpdateFeeStructurePayload {
  feeCategory?: string;
  amount?: number;
  description?: string | null;
  dueDate?: string | null;
  isActive?: boolean;
}

export interface CreateFeeRecordPayload {
  studentId: string;
  feeStructureId?: string;
  academicYearId?: string;
  feeCategory: string;
  totalFeeAmount: number;
  discountAmount?: number;
  dueDate?: string;
  remarks?: string;
}

export interface UpdateFeeRecordPayload {
  feeCategory?: string;
  totalFeeAmount?: number;
  discountAmount?: number;
  dueDate?: string | null;
  remarks?: string | null;
}

export interface RecordPaymentPayload {
  feeRecordId: string;
  amountPaid: number;
  paymentMethod: PaymentMethod;
  referenceNumber?: string;
  remarks?: string;
}

export interface UpdatePaymentPayload {
  amountPaid?: number;
  paymentMethod?: PaymentMethod;
  referenceNumber?: string | null;
  remarks?: string | null;
  reason: string;
}
