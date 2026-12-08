import { PaginatedResponse } from '@/types';
import { apiClient } from '@/services/api';
import {
  BillingDashboardResponse,
  BillingFilterParams,
  CreateFeeRecordPayload,
  CreateFeeStructurePayload,
  FeeReceiptData,
  FeeRecordItem,
  FeeReportResponse,
  FeeStructureItem,
  OutstandingFeesResponse,
  PaymentAuditRecordItem,
  PaymentRecordItem,
  RecordPaymentPayload,
  StudentFeeDetailsResponse,
  UpdateFeeRecordPayload,
  UpdateFeeStructurePayload,
  UpdatePaymentPayload,
} from '../types/billing.types';

function cleanParams(params?: BillingFilterParams): Record<string, unknown> | undefined {
  if (!params) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      out[k] = v;
    }
  }
  return out;
}

export const billingApi = {
  getDashboard: async (params?: BillingFilterParams): Promise<BillingDashboardResponse> => {
    const { data } = await apiClient.get<BillingDashboardResponse>('/billing/dashboard', {
      params: cleanParams(params),
    });
    return data;
  },

  getReports: async (params?: BillingFilterParams): Promise<FeeReportResponse> => {
    const { data } = await apiClient.get<FeeReportResponse>('/billing/reports', {
      params: cleanParams(params),
    });
    return data;
  },

  listFeeStructures: async (params?: BillingFilterParams): Promise<FeeStructureItem[]> => {
    const { data } = await apiClient.get<FeeStructureItem[]>('/billing/fee-structures', {
      params: cleanParams(params),
    });
    return data;
  },

  createFeeStructure: async (
    payload: CreateFeeStructurePayload,
  ): Promise<{ feeStructure: FeeStructureItem; generatedCount: number }> => {
    const { data } = await apiClient.post<{ feeStructure: FeeStructureItem; generatedCount: number }>(
      '/billing/fee-structures',
      payload,
    );
    return data;
  },

  updateFeeStructure: async (id: string, payload: UpdateFeeStructurePayload): Promise<FeeStructureItem> => {
    const { data } = await apiClient.patch<FeeStructureItem>(`/billing/fee-structures/${id}`, payload);
    return data;
  },

  generateFeeRecordsFromStructure: async (
    id: string,
    overwriteExisting = false,
  ): Promise<{ createdCount: number; updatedCount: number; skippedCount: number }> => {
    const { data } = await apiClient.post<{ createdCount: number; updatedCount: number; skippedCount: number }>(
      `/billing/fee-structures/${id}/generate-records`,
      { overwriteExisting },
    );
    return data;
  },

  listFeeRecords: async (params?: BillingFilterParams): Promise<PaginatedResponse<FeeRecordItem>> => {
    const { data } = await apiClient.get<PaginatedResponse<FeeRecordItem>>('/billing/fee-records', {
      params: cleanParams(params),
    });
    return data;
  },

  listOutstandingFees: async (params?: BillingFilterParams): Promise<OutstandingFeesResponse> => {
    const { data } = await apiClient.get<OutstandingFeesResponse>('/billing/outstanding', {
      params: cleanParams(params),
    });
    return data;
  },

  getStudentFeeDetails: async (studentId: string): Promise<StudentFeeDetailsResponse> => {
    const { data } = await apiClient.get<StudentFeeDetailsResponse>(`/billing/students/${studentId}`);
    return data;
  },

  createFeeRecord: async (payload: CreateFeeRecordPayload): Promise<FeeRecordItem> => {
    const { data } = await apiClient.post<FeeRecordItem>('/billing/fee-records', payload);
    return data;
  },

  updateFeeRecord: async (id: string, payload: UpdateFeeRecordPayload): Promise<FeeRecordItem> => {
    const { data } = await apiClient.patch<FeeRecordItem>(`/billing/fee-records/${id}`, payload);
    return data;
  },

  recordPayment: async (
    payload: RecordPaymentPayload,
  ): Promise<{ payment: PaymentRecordItem; feeRecord: FeeRecordItem }> => {
    const { data } = await apiClient.post<{ payment: PaymentRecordItem; feeRecord: FeeRecordItem }>(
      '/billing/payments',
      payload,
    );
    return data;
  },

  listPayments: async (params?: BillingFilterParams): Promise<PaginatedResponse<PaymentRecordItem>> => {
    const { data } = await apiClient.get<PaginatedResponse<PaymentRecordItem>>('/billing/payments', {
      params: cleanParams(params),
    });
    return data;
  },

  getReceipt: async (paymentId: string): Promise<FeeReceiptData> => {
    const { data } = await apiClient.get<FeeReceiptData>(`/billing/payments/${paymentId}/receipt`);
    return data;
  },

  updatePayment: async (
    paymentId: string,
    payload: UpdatePaymentPayload,
  ): Promise<{ payment: PaymentRecordItem; feeRecord: FeeRecordItem; auditRecord: PaymentAuditRecordItem }> => {
    const { data } = await apiClient.patch<{
      payment: PaymentRecordItem;
      feeRecord: FeeRecordItem;
      auditRecord: PaymentAuditRecordItem;
    }>(`/billing/payments/${paymentId}`, payload);
    return data;
  },

  getPaymentAuditHistory: async (
    paymentId: string,
  ): Promise<{ payment: { id: string; receiptNumber: string }; auditRecords: PaymentAuditRecordItem[] }> => {
    const { data } = await apiClient.get<{
      payment: { id: string; receiptNumber: string };
      auditRecords: PaymentAuditRecordItem[];
    }>(`/billing/payments/${paymentId}/audit-history`);
    return data;
  },

  listAuditRecords: async (params?: BillingFilterParams): Promise<PaginatedResponse<PaymentAuditRecordItem>> => {
    const { data } = await apiClient.get<PaginatedResponse<PaymentAuditRecordItem>>('/billing/audit-records', {
      params: cleanParams(params),
    });
    return data;
  },
};
