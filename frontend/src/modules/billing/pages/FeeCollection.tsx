import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CreditCard, Plus } from 'lucide-react';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { Button } from '@/components/common/Button';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { Pagination } from '@/components/tables/Pagination';
import { ROUTES } from '@/constants';
import { useDebounce, useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { studentsService } from '@/services/students.service';
import { AcademicYear, PaginatedResponse, SchoolClass, StudentRecord } from '@/types';
import { buildClassSectionSearchTokens, sortBySearchPrefix } from '@/utils';
import { FeeFilter } from '../components/FeeFilter';
import { FeeReceipt } from '../components/FeeReceipt';
import { FeeRecordForm } from '../components/FeeRecordForm';
import { PaymentRecordForm } from '../components/PaymentRecordForm';
import { StudentFeeTable } from '../components/StudentFeeTable';
import { billingApi } from '../services/billing.api';
import {
  BillingFilterParams,
  CreateFeeRecordPayload,
  FeeReceiptData,
  FeeRecordItem,
  FeeStructureItem,
  PaymentMethod,
  RecordPaymentPayload,
  UpdateFeeRecordPayload,
} from '../types/billing.types';
import { formatCurrency } from '../utils/billing.utils';

export const FeeCollection: React.FC = () => {
  const navigate = useNavigate();
  const { showToast } = useNotifications();
  const { hasPermission } = usePermissions();
  const canManage = hasPermission('BILLING_MANAGE');

  const [filter, setFilter] = useState<BillingFilterParams>({ page: 1, limit: 25 });
  const debouncedSearch = useDebounce(filter.search ?? '', 250);

  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [feeStructures, setFeeStructures] = useState<FeeStructureItem[]>([]);
  const [data, setData] = useState<PaginatedResponse<FeeRecordItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [feeModalOpen, setFeeModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<FeeRecordItem | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [collectingRecords, setCollectingRecords] = useState<FeeRecordItem[]>([]);
  const [receipt, setReceipt] = useState<FeeReceiptData | null>(null);

  useEffect(() => {
    void Promise.all([
      studentsService.listClasses(),
      schoolService.listAcademicYears(),
      studentsService.listStudents({ limit: 100 }),
      billingApi.listFeeStructures({ isActive: 'true' }),
    ])
      .then(([clsList, ayList, stuRes, fsList]) => {
        setClasses(clsList);
        setAcademicYears(ayList);
        setStudents(stuRes.items);
        setFeeStructures(fsList);
      })
      .catch(() => {
        // Primary list load will surface relevant error
      });
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await billingApi.listFeeRecords({ ...filter, search: debouncedSearch });
      setData({
        ...res,
        items: sortBySearchPrefix(res.items, debouncedSearch, (r) => [
          r.studentName,
          r.admissionNo,
          r.feeCategory,
          ...buildClassSectionSearchTokens(r.className, r.sectionName),
        ]),
      });
      setSelectedIds([]);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load fee collection records.'));
    } finally {
      setLoading(false);
    }
  }, [filter.classId, filter.sectionId, filter.academicYearId, filter.paymentStatus, filter.page, filter.limit, debouncedSearch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateFee = async (payload: CreateFeeRecordPayload) => {
    await billingApi.createFeeRecord(payload);
    showToast('success', 'Student fee record created.');
    setFeeModalOpen(false);
    await loadData();
  };

  const handleUpdateFee = async (id: string, payload: UpdateFeeRecordPayload) => {
    await billingApi.updateFeeRecord(id, payload);
    showToast('success', 'Student fee record updated.');
    setEditingRecord(null);
    setFeeModalOpen(false);
    await loadData();
  };

  const handleRecordPayment = async (payload: RecordPaymentPayload) => {
    const res = await billingApi.recordPayment(payload);
    showToast(
      'success',
      `Manual payment recorded (${res.payment.receiptNumber}) • ${res.payment.paymentDate} ${res.payment.paymentTime} IST`,
    );
    setCollectingRecords([]);
    setSelectedIds([]);
    await loadData();
    const receiptRes = await billingApi.getReceipt(res.payment.id);
    setReceipt(receiptRes);
  };

  const handleRecordBatchPayments = async (
    records: FeeRecordItem[],
    paymentInfo: { paymentMethod: PaymentMethod; referenceNumber?: string; remarks?: string },
  ) => {
    const paidReceiptNumbers: string[] = [];
    let lastReceiptId: string | null = null;
    for (const rec of records) {
      if (rec.balanceAmount <= 0) continue;
      const res = await billingApi.recordPayment({
        feeRecordId: rec.id,
        amountPaid: rec.balanceAmount,
        paymentMethod: paymentInfo.paymentMethod,
        referenceNumber: paymentInfo.referenceNumber,
        remarks: paymentInfo.remarks,
      });
      paidReceiptNumbers.push(res.payment.receiptNumber);
      lastReceiptId = res.payment.id;
    }
    showToast(
      'success',
      `Recorded ${paidReceiptNumbers.length} payment(s) (${paidReceiptNumbers.join(', ')}).`,
    );
    setCollectingRecords([]);
    setSelectedIds([]);
    await loadData();
    if (paidReceiptNumbers.length === 1 && lastReceiptId) {
      const receiptRes = await billingApi.getReceipt(lastReceiptId);
      setReceipt(receiptRes);
    }
  };

  return (
    <div>
      <PageHeader
        title="Fee Collection Desk"
        subtitle="Manually record student fee payments (Cash, UPI, Bank Transfer, Cheque) with automatic IST timestamps"
        actions={
          canManage ? (
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                setEditingRecord(null);
                setFeeModalOpen(true);
              }}
            >
              <Plus size={16} /> New Student Fee Record
            </Button>
          ) : undefined
        }
      />

      <FeeFilter
        value={filter}
        onChange={setFilter}
        onReset={() => setFilter({ page: 1, limit: 25 })}
        classes={classes}
        academicYears={academicYears}
        showSection
        showStatus
      />

      {loading ? (
        <LoadingState message="Loading fee records..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : data ? (
        (() => {
          const unpaidRows = data.items.filter(
            (r) =>
              r.paymentStatus.toUpperCase() !== 'PAID' &&
              r.paymentStatus.toUpperCase() !== 'OVERPAID' &&
              r.balanceAmount > 0,
          );
          const selectedPayRecords = unpaidRows.filter((r) => selectedIds.includes(r.id));
          const selectedPayTotal = selectedPayRecords.reduce((sum, r) => sum + Number(r.balanceAmount ?? 0), 0);
          return (
            <>
              {canManage && data.items.length > 0 && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
                  <Button
                    type="button"
                    variant="accent"
                    disabled={selectedPayRecords.length === 0}
                    onClick={() => setCollectingRecords(selectedPayRecords)}
                  >
                    <CreditCard size={16} />{' '}
                    {selectedPayRecords.length > 0
                      ? `Pay (${selectedPayRecords.length} selected • ${formatCurrency(selectedPayTotal)})`
                      : 'Pay'}
                  </Button>
                </div>
              )}
              <StudentFeeTable
                rows={data.items}
                canManage={canManage}
                selectable={canManage}
                selectedIds={selectedIds}
                hideRowPayButton
                onToggleSelect={(rec, checked) =>
                  setSelectedIds((prev) =>
                    checked ? (prev.includes(rec.id) ? prev : [...prev, rec.id]) : prev.filter((id) => id !== rec.id),
                  )
                }
                onEditRecord={(rec) => {
                  setEditingRecord(rec);
                  setFeeModalOpen(true);
                }}
                onViewStudent={(rec) => navigate(`${ROUTES.BILLING_STUDENT_FEES}?studentId=${rec.studentId}`)}
              />
              <Pagination
                page={data.meta.page}
                totalPages={data.meta.totalPages}
                onPageChange={(page) => setFilter((prev) => ({ ...prev, page }))}
              />
            </>
          );
        })()
      ) : null}

      <Modal
        open={feeModalOpen}
        title={editingRecord ? 'Edit Fee Record' : 'Create Student Fee Record'}
        onClose={() => {
          setFeeModalOpen(false);
          setEditingRecord(null);
        }}
      >
        <FeeRecordForm
          existingRecord={editingRecord}
          students={students}
          feeStructures={feeStructures}
          academicYears={academicYears}
          onSubmitCreate={handleCreateFee}
          onSubmitUpdate={handleUpdateFee}
          onCancel={() => {
            setFeeModalOpen(false);
            setEditingRecord(null);
          }}
        />
      </Modal>

      <Modal
        open={collectingRecords.length > 0}
        title="Record Payment"
        onClose={() => setCollectingRecords([])}
      >
        {collectingRecords.length > 0 && (
          <PaymentRecordForm
            feeRecords={collectingRecords}
            onRecordPayment={handleRecordPayment}
            onRecordBatchPayments={handleRecordBatchPayments}
            onCancel={() => setCollectingRecords([])}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(receipt)}
        title={receipt ? `Official Fee Receipt — ${receipt.receiptNumber}` : 'Official Fee Receipt'}
        onClose={() => setReceipt(null)}
        maxWidth={720}
      >
        {receipt && <FeeReceipt receipt={receipt} onClose={() => setReceipt(null)} />}
      </Modal>
    </div>
  );
};
