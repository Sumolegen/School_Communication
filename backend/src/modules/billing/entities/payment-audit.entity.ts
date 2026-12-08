export interface PaymentAuditEntity {
  id: string;
  schoolId: string;
  paymentId: string;
  feeRecordId: string;
  studentId: string;
  previousAmount: number;
  updatedAmount: number;
  previousPaymentMethod: string;
  updatedPaymentMethod: string;
  previousReferenceNumber: string | null;
  updatedReferenceNumber: string | null;
  previousRemarks: string | null;
  updatedRemarks: string | null;
  modifiedById: string;
  modifiedAt: Date;
  modificationDate: string;
  modificationTime: string;
  reason: string;
}
