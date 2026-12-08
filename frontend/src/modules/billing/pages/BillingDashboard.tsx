import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowRight, Layers, Receipt, TrendingUp, Users } from 'lucide-react';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { Button } from '@/components/common/Button';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { ROUTES } from '@/constants';
import { useAuth } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { studentsService } from '@/services/students.service';
import { AcademicYear, SchoolClass } from '@/types';
import { BillingSummary } from '../components/BillingSummary';
import { FeeFilter } from '../components/FeeFilter';
import { FeeReceipt } from '../components/FeeReceipt';
import { PaymentHistoryTable } from '../components/PaymentHistoryTable';
import { billingApi } from '../services/billing.api';
import {
  BillingDashboardResponse,
  BillingFilterParams,
  FeeReceiptData,
  PaymentRecordItem,
} from '../types/billing.types';
import { formatCurrency, PAYMENT_METHOD_LABELS } from '../utils/billing.utils';

export const BillingDashboard: React.FC = () => {
  const { user } = useAuth();
  const [filter, setFilter] = useState<BillingFilterParams>({});
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [data, setData] = useState<BillingDashboardResponse | null>(null);
  const [receipt, setReceipt] = useState<FeeReceiptData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (user?.role === 'PARENT') return;
    setLoading(true);
    setError(null);
    try {
      const [dashboardRes, clsList, ayList] = await Promise.all([
        billingApi.getDashboard(filter),
        studentsService.listClasses(),
        schoolService.listAcademicYears(),
      ]);
      setData(dashboardRes);
      setClasses(clsList);
      setAcademicYears(ayList);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load billing dashboard.'));
    } finally {
      setLoading(false);
    }
  }, [filter, user?.role]);

  useEffect(() => {
    if (user?.role === 'PARENT') return;
    void loadData();
  }, [loadData, user?.role]);

  if (user?.role === 'PARENT') {
    return <Navigate to={ROUTES.BILLING_STUDENT_FEES} replace />;
  }

  const handleOpenReceipt = async (payment: PaymentRecordItem) => {
    try {
      const res = await billingApi.getReceipt(payment.id);
      setReceipt(res);
    } catch {
      // Ignored; error toast handled elsewhere if needed
    }
  };

  return (
    <div>
      <PageHeader
        title="Billing & Fee Dashboard"
        subtitle="Manual school fee tracking, collection progress, balances, and receipts (IST)"
        actions={
          <>
            <Link to={ROUTES.BILLING_COLLECTION}>
              <Button type="button" variant="accent">
                <Receipt size={16} /> Record Payment
              </Button>
            </Link>
            <Link to={ROUTES.BILLING_FEE_STRUCTURE}>
              <Button type="button" variant="outline">
                <Layers size={16} /> Fee Structure
              </Button>
            </Link>
            <Link to={ROUTES.BILLING_OUTSTANDING}>
              <Button type="button" variant="outline">
                <Users size={16} /> Outstanding
              </Button>
            </Link>
            <Link to={ROUTES.BILLING_REPORTS}>
              <Button type="button" variant="outline">
                <TrendingUp size={16} /> Reports
              </Button>
            </Link>
          </>
        }
      />

      <FeeFilter
        value={filter}
        onChange={setFilter}
        onReset={() => setFilter({})}
        classes={classes}
        academicYears={academicYears}
        showSearch={false}
      />

      {loading ? (
        <LoadingState message="Loading billing overview..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : data ? (
        <>
          <BillingSummary
            totalFinalFees={data.totalFinalFees}
            totalCollected={data.totalCollected}
            totalPendingBalance={data.totalPendingBalance}
            todayCollected={data.todayCollected}
            monthCollected={data.monthCollected}
            overpaidAmount={data.overpaidAmount}
            collectionRatePercent={data.collectionRatePercent}
            totalRecords={data.statusCounts.totalRecords}
            paymentCount={data.paymentCount}
          />

          <div className="grid-2" style={{ marginBottom: 20 }}>
            <div className="card">
              <h3 style={{ margin: '0 0 12px', color: 'var(--brand-primary)', fontSize: '1rem' }}>
                Fee Status Breakdown
              </h3>
              <div className="grid-2" style={{ gap: 10 }}>
                <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--success-bg)' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--success-text)', fontWeight: 600 }}>PAID</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--success-text)' }}>
                    {data.statusCounts.PAID}
                  </div>
                </div>
                <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--warning-bg)' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--warning-text)', fontWeight: 600 }}>
                    PARTIALLY PAID
                  </div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--warning-text)' }}>
                    {data.statusCounts.PARTIALLY_PAID}
                  </div>
                </div>
                <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--info-bg)' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--info-text)', fontWeight: 600 }}>PENDING</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--info-text)' }}>
                    {data.statusCounts.PENDING}
                  </div>
                </div>
                <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--danger-bg)' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--danger-text)', fontWeight: 600 }}>OVERPAID</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--danger-text)' }}>
                    {data.statusCounts.OVERPAID}
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <h3 style={{ margin: '0 0 12px', color: 'var(--brand-primary)', fontSize: '1rem' }}>
                Collection by Payment Method
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE'] as const).map((m) => {
                  const row = data.methodBreakdown[m] ?? { amount: 0, count: 0 };
                  return (
                    <div
                      key={m}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-muted)',
                      }}
                    >
                      <div>
                        <span style={{ fontWeight: 600 }}>{PAYMENT_METHOD_LABELS[m]}</span>
                        <span style={{ marginLeft: 8, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          ({row.count} entries)
                        </span>
                      </div>
                      <span style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>
                        {formatCurrency(row.amount)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="card" style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, color: 'var(--brand-primary)', fontSize: '1rem' }}>
                Class-Wise Fee Summary
              </h3>
              <Link to={ROUTES.BILLING_REPORTS} style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--brand-accent-hover)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                Full Class Reports <ArrowRight size={14} />
              </Link>
            </div>
            {data.classBreakdown.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No class fee records yet.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Class</th>
                      <th>Students</th>
                      <th>Net Billed</th>
                      <th>Collected</th>
                      <th>Balance</th>
                      <th>Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.classBreakdown.map((c) => (
                      <tr key={c.classId}>
                        <td style={{ fontWeight: 600 }}>{c.className}</td>
                        <td>{c.studentCount}</td>
                        <td>{formatCurrency(c.finalFeeAmount)}</td>
                        <td style={{ color: 'var(--success-text)', fontWeight: 600 }}>
                          {formatCurrency(c.amountPaid)}
                        </td>
                        <td style={{ color: c.balanceAmount > 0 ? 'var(--danger-text)' : 'var(--text-secondary)', fontWeight: 600 }}>
                          {formatCurrency(c.balanceAmount)}
                        </td>
                        <td>{c.collectionRatePercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, color: 'var(--brand-primary)', fontSize: '1rem' }}>
                Recent Manual Payment Entries
              </h3>
              <Link to={ROUTES.BILLING_PAYMENT_HISTORY} style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--brand-accent-hover)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                View Full History <ArrowRight size={14} />
              </Link>
            </div>
            <PaymentHistoryTable
              rows={data.recentPayments}
              onViewReceipt={handleOpenReceipt}
              showAuditAction={false}
            />
          </div>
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
    </div>
  );
};
