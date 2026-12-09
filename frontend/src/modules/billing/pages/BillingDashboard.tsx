import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Layers, Receipt, RotateCcw, TrendingUp, Users } from 'lucide-react';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { Button } from '@/components/common/Button';
import { PageHeader } from '@/components/navigation/PageHeader';
import { ROUTES } from '@/constants';
import { useAuth } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { studentsService } from '@/services/students.service';
import { AcademicYear, SchoolClass } from '@/types';
import { BillingSummary } from '../components/BillingSummary';
import { billingApi } from '../services/billing.api';
import { BillingDashboardResponse, BillingFilterParams } from '../types/billing.types';
import { formatCurrency, PAYMENT_METHOD_LABELS } from '../utils/billing.utils';

export const BillingDashboard: React.FC = () => {
  const { user } = useAuth();
  const [filter, setFilter] = useState<BillingFilterParams>({});
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [data, setData] = useState<BillingDashboardResponse | null>(null);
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

  return (
    <div>
      <PageHeader
        title="Billing & Fee Dashboard"
        subtitle="Overall fee statistics, collection progress, and payment summary (IST)"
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

      <div className="card no-print" style={{ marginBottom: 16, padding: 16 }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 12,
            alignItems: 'end',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'end', flex: 1 }}>
            <div style={{ minWidth: 190, flex: '1 1 190px' }}>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4, color: 'var(--text-secondary)' }}>
                Class
              </label>
              <select
                className="select"
                value={filter.classId ?? ''}
                onChange={(e) => setFilter((prev) => ({ ...prev, classId: e.target.value, page: 1 }))}
              >
                <option value="">All Authorized Classes</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ minWidth: 190, flex: '1 1 190px' }}>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4, color: 'var(--text-secondary)' }}>
                Academic Year
              </label>
              <select
                className="select"
                value={filter.academicYearId ?? ''}
                onChange={(e) => setFilter((prev) => ({ ...prev, academicYearId: e.target.value, page: 1 }))}
              >
                <option value="">All Academic Years</option>
                {academicYears.map((ay) => (
                  <option key={ay.id} value={ay.id}>
                    {ay.name} {ay.isCurrent ? '(Current)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setFilter({})}
              style={{ height: 42, padding: '0 12px' }}
              title="Reset Filters"
              aria-label="Reset Filters"
            >
              <RotateCcw size={15} />
            </Button>
          </div>

          {data && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 42 }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--success-bg)',
                  color: 'var(--success-text)',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                }}
              >
                <span>PAID</span>
                <span>{data.statusCounts.PAID}</span>
              </div>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--info-bg)',
                  color: 'var(--info-text)',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                }}
              >
                <span>PENDING</span>
                <span>{data.statusCounts.PENDING}</span>
              </div>
            </div>
          )}
        </div>
      </div>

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

          <div className="card">
            <h3 style={{ margin: '0 0 12px', color: 'var(--brand-primary)', fontSize: '1rem' }}>
              Collection by Payment Method
            </h3>
            <div className="grid-2" style={{ gap: 10 }}>
              {(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE'] as const).map((m) => {
                const row = data.methodBreakdown[m] ?? { amount: 0, count: 0 };
                return (
                  <div
                    key={m}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 14px',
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
        </>
      ) : null}
    </div>
  );
};
