import React, { useCallback, useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { Pagination } from '@/components/tables/Pagination';
import { useAuth, useDebounce, useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { studentsService } from '@/services/students.service';
import { AcademicYear, PaginatedResponse, SchoolClass } from '@/types';
import { buildClassSectionSearchTokens, sortBySearchPrefix } from '@/utils';
import { FeeFilter } from '../components/FeeFilter';
import { FeeReceipt } from '../components/FeeReceipt';
import { PaymentDateTime } from '../components/PaymentDateTime';
import { PaymentHistoryTable } from '../components/PaymentHistoryTable';
import { PaymentRecordForm } from '../components/PaymentRecordForm';
import { billingApi } from '../services/billing.api';
import {
  BillingFilterParams,
  FeeReceiptData,
  PaymentAuditRecordItem,
  PaymentRecordItem,
  UpdatePaymentPayload,
} from '../types/billing.types';
import { formatCurrency, PAYMENT_METHOD_LABELS } from '../utils/billing.utils';

export const PaymentHistory: React.FC = () => {
  const { user, activeStudent } = useAuth();
  const { showToast } = useNotifications();
  const { hasPermission } = usePermissions();

  const isParent = user?.role === 'PARENT';
  const canManage = !isParent && hasPermission('BILLING_MANAGE');

  const [filter, setFilter] = useState<BillingFilterParams>({ page: 1, limit: 25 });
  const debouncedSearch = useDebounce(filter.search ?? '', 250);

  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [data, setData] = useState<PaginatedResponse<PaymentRecordItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [receipt, setReceipt] = useState<FeeReceiptData | null>(null);
  const [editingPayment, setEditingPayment] = useState<PaymentRecordItem | null>(null);
  const [auditModal, setAuditModal] = useState<{
    receiptNumber: string;
    auditRecords: PaymentAuditRecordItem[];
  } | null>(null);

  useEffect(() => {
    if (isParent) return;
    void Promise.all([studentsService.listClasses(), schoolService.listAcademicYears()])
      .then(([clsList, ayList]) => {
        setClasses(clsList);
        setAcademicYears(ayList);
      })
      .catch(() => {
        // Primary data call handles API errors
      });
  }, [isParent]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await billingApi.listPayments({
        ...filter,
        ...(isParent && activeStudent?.id ? { studentId: activeStudent.id } : {}),
        search: debouncedSearch,
      });
      setData({
        ...res,
        items: sortBySearchPrefix(res.items, debouncedSearch, (p) => [
          p.feeRecord?.studentName,
          p.receiptNumber,
          p.referenceNumber,
          p.feeRecord?.admissionNo,
          p.feeRecord?.feeCategory,
          ...buildClassSectionSearchTokens(p.feeRecord?.className, p.feeRecord?.sectionName),
        ]),
      });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load payment history.'));
    } finally {
      setLoading(false);
    }
  }, [
    filter.classId,
    filter.sectionId,
    filter.academicYearId,
    filter.paymentMethod,
    filter.startDate,
    filter.endDate,
    filter.page,
    filter.limit,
    debouncedSearch,
    isParent,
    activeStudent?.id,
  ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleViewReceipt = async (payment: PaymentRecordItem) => {
    try {
      const fullReceipt = await billingApi.getReceipt(payment.id);
      setReceipt(fullReceipt);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleUpdatePayment = async (paymentId: string, payload: UpdatePaymentPayload) => {
    await billingApi.updatePayment(paymentId, payload);
    showToast('success', 'Payment entry adjusted and logged in Payment Audit History.');
    setEditingPayment(null);
    await loadData();
  };

  const handleViewAudit = async (payment: PaymentRecordItem) => {
    try {
      const res = await billingApi.getPaymentAuditHistory(payment.id);
      setAuditModal({ receiptNumber: res.payment.receiptNumber, auditRecords: res.auditRecords });
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Payment History & Audit Log"
        subtitle={
          isParent
            ? 'Chronological payment records and official printable receipts (IST)'
            : 'All manual payment entries in IST (DD-MM-YYYY, 12-hour AM/PM) with modification audit trail'
        }
      />

      <FeeFilter
        value={filter}
        onChange={setFilter}
        onReset={() => setFilter({ page: 1, limit: 25 })}
        classes={isParent ? [] : classes}
        academicYears={isParent ? [] : academicYears}
        showSection={!isParent}
        showMethod
        showDateRange
        searchPlaceholder="Search receipt #, name, class, section..."
      />

      {loading ? (
        <LoadingState message="Loading payment history..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : data ? (
        <>
          <PaymentHistoryTable
            rows={data.items}
            canManage={canManage}
            showAuditAction={!isParent}
            onViewReceipt={handleViewReceipt}
            onEditPayment={canManage ? (p) => setEditingPayment(p) : undefined}
            onViewAudit={!isParent ? handleViewAudit : undefined}
          />
          <Pagination
            page={data.meta.page}
            totalPages={data.meta.totalPages}
            onPageChange={(page) => setFilter((prev) => ({ ...prev, page }))}
          />
        </>
      ) : null}

      <Modal
        open={Boolean(receipt)}
        title={receipt ? `Fee Receipt — ${receipt.receiptNumber}` : 'Fee Receipt'}
        onClose={() => setReceipt(null)}
        maxWidth={720}
      >
        {receipt && <FeeReceipt receipt={receipt} onClose={() => setReceipt(null)} />}
      </Modal>

      <Modal
        open={Boolean(editingPayment)}
        title="Modify / Adjust Payment Entry"
        onClose={() => setEditingPayment(null)}
      >
        {editingPayment && (
          <PaymentRecordForm
            existingPayment={editingPayment}
            onUpdatePayment={handleUpdatePayment}
            onCancel={() => setEditingPayment(null)}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(auditModal)}
        title={auditModal ? `Modification Audit Trail — ${auditModal.receiptNumber}` : 'Audit Trail'}
        onClose={() => setAuditModal(null)}
        maxWidth={680}
      >
        {auditModal && (
          auditModal.auditRecords.length === 0 ? (
            <EmptyState
              title="No edits on this payment"
              description="Original manual counter entry has not been modified."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {auditModal.auditRecords.map((a) => (
                <div
                  key={a.id}
                  style={{
                    padding: 12,
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.86rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, flexWrap: 'wrap', gap: 8 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                      <History size={15} /> {a.modifiedBy?.fullName ?? 'Authorized Staff'}
                    </span>
                    <PaymentDateTime
                      timestamp={a.modifiedAt}
                      storedDate={a.modificationDate}
                      storedTime={a.modificationTime}
                      inline
                      showZoneLabel
                    />
                  </div>
                  <div>
                    Amount Paid: <strong>{formatCurrency(a.previousAmount)}</strong> →{' '}
                    <strong>{formatCurrency(a.updatedAmount)}</strong>
                  </div>
                  <div>
                    Method: <strong>{PAYMENT_METHOD_LABELS[a.previousPaymentMethod]}</strong> →{' '}
                    <strong>{PAYMENT_METHOD_LABELS[a.updatedPaymentMethod]}</strong>
                  </div>
                  {(a.previousReferenceNumber || a.updatedReferenceNumber) && (
                    <div>
                      Reference: {a.previousReferenceNumber || '—'} → {a.updatedReferenceNumber || '—'}
                    </div>
                  )}
                  <div style={{ marginTop: 4, color: 'var(--text-secondary)' }}>
                    Reason: <em>{a.reason}</em>
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </Modal>
    </div>
  );
};
