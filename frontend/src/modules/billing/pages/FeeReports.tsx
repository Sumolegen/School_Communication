import React, { useCallback, useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { StatCard } from '@/components/cards/StatCard';
import { Button } from '@/components/common/Button';
import { PageHeader } from '@/components/navigation/PageHeader';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { studentsService } from '@/services/students.service';
import { AcademicYear, SchoolClass } from '@/types';
import { Modal } from '@/components/modals/Modal';
import { FeeReceipt } from '../components/FeeReceipt';
import { PaymentHistoryTable } from '../components/PaymentHistoryTable';
import { billingApi } from '../services/billing.api';
import {
  BillingFilterParams,
  FeeReceiptData,
  FeeReportResponse,
  PaymentMethod,
  PaymentRecordItem,
} from '../types/billing.types';
import {
  currentIstMonthKey,
  currentIstYearKey,
  formatCurrency,
  PAYMENT_METHOD_LABELS,
  todayIstIsoDate,
} from '../utils/billing.utils';

type ReportTab = 'daily' | 'monthly' | 'yearly' | 'class-wise';

export const FeeReports: React.FC = () => {
  const [reportType, setReportType] = useState<ReportTab>('daily');
  const [date, setDate] = useState(todayIstIsoDate());
  const [month, setMonth] = useState(currentIstMonthKey());
  const [year, setYear] = useState(currentIstYearKey());
  const [classId, setClassId] = useState('');
  const [academicYearId, setAcademicYearId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | ''>('');

  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [data, setData] = useState<FeeReportResponse | null>(null);
  const [receipt, setReceipt] = useState<FeeReceiptData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([studentsService.listClasses(), schoolService.listAcademicYears()])
      .then(([clsList, ayList]) => {
        setClasses(clsList);
        setAcademicYears(ayList);
      })
      .catch(() => {
        // Ignore dropdown init error
      });
  }, []);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: BillingFilterParams = {
        reportType,
        ...(reportType === 'daily' ? { date } : {}),
        ...(reportType === 'monthly' ? { month } : {}),
        ...(reportType === 'yearly' ? { year } : {}),
        ...(classId ? { classId } : {}),
        ...(academicYearId ? { academicYearId } : {}),
        ...(paymentMethod ? { paymentMethod } : {}),
      };
      const res = await billingApi.getReports(params);
      setData(res);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load fee reports.'));
    } finally {
      setLoading(false);
    }
  }, [reportType, date, month, year, classId, academicYearId, paymentMethod]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleExportCsv = () => {
    if (!data) return;
    const headers = [
      'Receipt Number',
      'Admission No',
      'Student Name',
      'Class',
      'Section',
      'Fee Category',
      'Amount Paid',
      'Payment Method',
      'Reference No',
      'Payment Date (IST)',
      'Payment Time (IST)',
      'Recorded By',
    ];
    const rows = data.payments.map((p) => [
      p.receiptNumber,
      p.feeRecord?.admissionNo ?? '',
      p.feeRecord?.studentName ?? '',
      p.feeRecord?.className ?? '',
      p.feeRecord?.sectionName ?? '',
      p.feeRecord?.feeCategory ?? '',
      String(p.amountPaid),
      PAYMENT_METHOD_LABELS[p.paymentMethod] ?? p.paymentMethod,
      p.referenceNumber ?? '',
      p.paymentDate,
      p.paymentTime,
      p.recordedBy?.fullName ?? '',
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fee-report-${reportType}-${data.periodLabel}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleViewReceipt = async (payment: PaymentRecordItem) => {
    try {
      const fullReceipt = await billingApi.getReceipt(payment.id);
      setReceipt(fullReceipt);
    } catch {
      // Ignore silent failure
    }
  };

  return (
    <div>
      <PageHeader
        title="Fee Collection Reports"
        subtitle="Daily, monthly, yearly, and class-wise financial collection reports in IST"
        actions={
          <>
            <Button type="button" variant="outline" onClick={handleExportCsv} disabled={!data || data.payments.length === 0}>
              <Download size={16} /> Export CSV
            </Button>
            <Button type="button" variant="primary" onClick={() => window.print()}>
              <Printer size={16} /> Print Report
            </Button>
          </>
        }
      />

      <div className="card no-print" style={{ marginBottom: 16, padding: 16 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          {(['daily', 'monthly', 'yearly', 'class-wise'] as ReportTab[]).map((tab) => (
            <Button
              key={tab}
              type="button"
              size="sm"
              variant={reportType === tab ? 'primary' : 'outline'}
              onClick={() => setReportType(tab)}
            >
              {tab === 'daily'
                ? 'Daily (IST)'
                : tab === 'monthly'
                  ? 'Monthly'
                  : tab === 'yearly'
                    ? 'Yearly'
                    : 'Class-Wise'}
            </Button>
          ))}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
            gap: 12,
          }}
        >
          {reportType === 'daily' && (
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4 }}>Date (IST)</label>
              <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          )}
          {reportType === 'monthly' && (
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4 }}>Month</label>
              <input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} />
            </div>
          )}
          {reportType === 'yearly' && (
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4 }}>Year</label>
              <input
                type="number"
                min="2020"
                max="2100"
                className="input"
                value={year}
                onChange={(e) => setYear(e.target.value)}
              />
            </div>
          )}

          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4 }}>Class</label>
            <select className="select" value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="">All Authorized Classes</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4 }}>Academic Year</label>
            <select className="select" value={academicYearId} onChange={(e) => setAcademicYearId(e.target.value)}>
              <option value="">All Academic Years</option>
              {academicYears.map((ay) => (
                <option key={ay.id} value={ay.id}>
                  {ay.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4 }}>Payment Method</label>
            <select
              className="select"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod | '')}
            >
              <option value="">All Methods</option>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CHEQUE">Cheque</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <LoadingState message="Generating report..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadReports} />
      ) : data ? (
        <>
          <div className="grid-4" style={{ marginBottom: 16 }}>
            <StatCard
              label={`Collected (${data.periodLabel})`}
              value={formatCurrency(data.summary.totalCollected)}
              subtext={`${data.summary.paymentCount} receipt(s)`}
              accent
            />
            <StatCard label="Cash Total" value={formatCurrency(data.summary.cashTotal)} />
            <StatCard label="UPI Total" value={formatCurrency(data.summary.upiTotal)} />
            <StatCard
              label="Bank / Cheque Total"
              value={formatCurrency(data.summary.bankTransferTotal + data.summary.chequeTotal)}
              subtext={`Bank: ${formatCurrency(data.summary.bankTransferTotal)} • Cheque: ${formatCurrency(data.summary.chequeTotal)}`}
            />
          </div>

          <div className="card" style={{ marginBottom: 20 }}>
            <h3 style={{ margin: '0 0 12px', color: 'var(--brand-primary)', fontSize: '1rem' }}>
              Class-Wise Collection &amp; Balance Report
            </h3>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Net Billed</th>
                    <th>Collected ({data.periodLabel})</th>
                    <th>Total Paid</th>
                    <th>Balance Due</th>
                    <th>Paid / Partial / Pending / Overpaid</th>
                  </tr>
                </thead>
                <tbody>
                  {data.classBreakdown.map((c) => (
                    <tr key={c.classId}>
                      <td style={{ fontWeight: 600 }}>{c.className}</td>
                      <td>{formatCurrency(c.totalFinalFees)}</td>
                      <td style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>
                        {formatCurrency(c.periodCollected)}
                      </td>
                      <td style={{ color: 'var(--success-text)' }}>{formatCurrency(c.totalCollectedAllTime)}</td>
                      <td style={{ color: c.totalBalance > 0 ? 'var(--danger-text)' : 'var(--text-secondary)' }}>
                        {formatCurrency(c.totalBalance)}
                      </td>
                      <td>
                        {c.paidCount} / {c.partiallyPaidCount} / {c.pendingCount} / {c.overpaidCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {data.timeline.length > 0 && (
            <div className="card" style={{ marginBottom: 20 }}>
              <h3 style={{ margin: '0 0 12px', color: 'var(--brand-primary)', fontSize: '1rem' }}>
                Date-Wise Breakdown (IST)
              </h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date (DD-MM-YYYY IST)</th>
                      <th>Payments Count</th>
                      <th>Collected Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.timeline.map((row) => (
                      <tr key={row.dateLabel}>
                        <td style={{ fontWeight: 600 }}>{row.dateLabel}</td>
                        <td>{row.count}</td>
                        <td style={{ fontWeight: 700, color: 'var(--success-text)' }}>{formatCurrency(row.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div>
            <h3 style={{ margin: '0 0 10px', color: 'var(--brand-primary)', fontSize: '1rem' }}>
              Matching Payment Receipts ({data.payments.length})
            </h3>
            <PaymentHistoryTable
              rows={data.payments}
              onViewReceipt={handleViewReceipt}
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
