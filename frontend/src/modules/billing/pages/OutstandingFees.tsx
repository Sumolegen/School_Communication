import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Clock, Users } from 'lucide-react';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { StatCard } from '@/components/cards/StatCard';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { Pagination } from '@/components/tables/Pagination';
import { ROUTES } from '@/constants';
import { useDebounce, useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { studentsService } from '@/services/students.service';
import { AcademicYear, SchoolClass } from '@/types';
import { buildClassSectionSearchTokens, sortBySearchPrefix } from '@/utils';
import { FeeFilter } from '../components/FeeFilter';
import { FeeReceipt } from '../components/FeeReceipt';
import { OutstandingFeeTable } from '../components/OutstandingFeeTable';
import { PaymentRecordForm } from '../components/PaymentRecordForm';
import { billingApi } from '../services/billing.api';
import {
  BillingFilterParams,
  FeeReceiptData,
  FeeRecordItem,
  OutstandingFeesResponse,
  RecordPaymentPayload,
} from '../types/billing.types';
import { formatCurrency } from '../utils/billing.utils';

export const OutstandingFees: React.FC = () => {
  const navigate = useNavigate();
  const { showToast } = useNotifications();
  const { hasPermission } = usePermissions();
  const canManage = hasPermission('BILLING_MANAGE');

  const [filter, setFilter] = useState<BillingFilterParams>({ page: 1, limit: 25 });
  const debouncedSearch = useDebounce(filter.search ?? '', 250);

  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [data, setData] = useState<OutstandingFeesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [collectingRecord, setCollectingRecord] = useState<FeeRecordItem | null>(null);
  const [receipt, setReceipt] = useState<FeeReceiptData | null>(null);

  useEffect(() => {
    void Promise.all([studentsService.listClasses(), schoolService.listAcademicYears()])
      .then(([clsList, ayList]) => {
        setClasses(clsList);
        setAcademicYears(ayList);
      })
      .catch(() => {
        // Ignore dropdown load errors; main fetch surfaces API errors
      });
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await billingApi.listOutstandingFees({
        ...filter,
        search: debouncedSearch,
      });
      setData({
        ...res,
        items: sortBySearchPrefix(res.items, debouncedSearch, (r) => [
          r.studentName,
          r.admissionNo,
          r.feeCategory,
          ...buildClassSectionSearchTokens(r.className, r.sectionName),
        ]),
      });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load outstanding fees.'));
    } finally {
      setLoading(false);
    }
  }, [filter.classId, filter.sectionId, filter.academicYearId, filter.paymentStatus, filter.page, filter.limit, debouncedSearch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRecordPayment = async (payload: RecordPaymentPayload) => {
    const res = await billingApi.recordPayment(payload);
    showToast('success', `Payment ${res.payment.receiptNumber} recorded successfully.`);
    setCollectingRecord(null);
    await loadData();
    const receiptRes = await billingApi.getReceipt(res.payment.id);
    setReceipt(receiptRes);
  };

  return (
    <div>
      <PageHeader
        title="Outstanding Fee Balances"
        subtitle="Track students with pending or partially paid fee balances across authorized classes"
      />

      {data && (
        <div className="grid-4" style={{ marginBottom: 16 }}>
          <StatCard
            label="Total Outstanding Due"
            value={formatCurrency(data.summary.totalOutstandingAmount)}
            accent
            icon={<AlertCircle size={20} />}
          />
          <StatCard
            label="Students With Balance"
            value={data.summary.studentsWithDueCount}
            icon={<Users size={20} />}
          />
          <StatCard
            label="Pending (Zero Paid)"
            value={data.summary.pendingCount}
            icon={<Clock size={20} />}
          />
          <StatCard
            label="Partially Paid"
            value={data.summary.partiallyPaidCount}
            icon={<CheckCircle2 size={20} />}
          />
        </div>
      )}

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
        <LoadingState message="Loading outstanding balances..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : data ? (
        <>
          <OutstandingFeeTable
            rows={data.items}
            canManage={canManage}
            onCollectPayment={(rec) => setCollectingRecord(rec)}
            onViewStudent={(rec) => navigate(`${ROUTES.BILLING_STUDENT_FEES}?studentId=${rec.studentId}`)}
          />
          <Pagination
            page={data.meta.page}
            totalPages={data.meta.totalPages}
            onPageChange={(page) => setFilter((prev) => ({ ...prev, page }))}
          />
        </>
      ) : null}

      <Modal
        open={Boolean(collectingRecord)}
        title="Collect Outstanding Balance"
        onClose={() => setCollectingRecord(null)}
      >
        {collectingRecord && (
          <PaymentRecordForm
            feeRecord={collectingRecord}
            onRecordPayment={handleRecordPayment}
            onCancel={() => setCollectingRecord(null)}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(receipt)}
        title={receipt ? `Official Fee Receipt — ${receipt.receiptNumber}` : 'Fee Receipt'}
        onClose={() => setReceipt(null)}
        maxWidth={720}
      >
        {receipt && <FeeReceipt receipt={receipt} onClose={() => setReceipt(null)} />}
      </Modal>
    </div>
  );
};
