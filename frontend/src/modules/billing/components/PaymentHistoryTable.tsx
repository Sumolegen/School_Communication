import React from 'react';
import { Edit3, History, Printer } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { DataTable, TableColumn } from '@/components/tables/DataTable';
import { PaymentRecordItem } from '../types/billing.types';
import { formatCurrency, PAYMENT_METHOD_LABELS } from '../utils/billing.utils';
import { PaymentDateTime } from './PaymentDateTime';

interface PaymentHistoryTableProps {
  rows: PaymentRecordItem[];
  onViewReceipt?: (payment: PaymentRecordItem) => void;
  onEditPayment?: (payment: PaymentRecordItem) => void;
  onViewAudit?: (payment: PaymentRecordItem) => void;
  canManage?: boolean;
  showAuditAction?: boolean;
  studentFallback?: {
    fullName: string;
    admissionNo: string;
    className?: string;
    sectionName?: string;
  };
}

export const PaymentHistoryTable: React.FC<PaymentHistoryTableProps> = ({
  rows,
  onViewReceipt,
  onEditPayment,
  onViewAudit,
  canManage = false,
  showAuditAction = true,
  studentFallback,
}) => {
  const columns: TableColumn<PaymentRecordItem>[] = [
    {
      key: 'receipt',
      header: 'Receipt / Ref',
      render: (p) => (
        <div>
          <div style={{ fontWeight: 700, color: 'var(--brand-primary)', fontSize: '0.86rem' }}>
            {p.receiptNumber}
          </div>
          {p.referenceNumber && (
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>Ref: {p.referenceNumber}</div>
          )}
          {(p._count?.auditRecords ?? 0) > 0 && (
            <div style={{ marginTop: 4 }}>
              <Badge variant="accent">Edited ×{p._count?.auditRecords}</Badge>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'student',
      header: 'Student',
      render: (p) => {
        const studentName = p.feeRecord?.studentName ?? studentFallback?.fullName ?? 'Student';
        const admissionNo = p.feeRecord?.admissionNo ?? studentFallback?.admissionNo ?? '';
        const classLabel = [
          p.feeRecord?.className ?? studentFallback?.className,
          p.feeRecord?.sectionName ?? studentFallback?.sectionName,
        ]
          .filter(Boolean)
          .join(' ');
        const subline = [admissionNo, classLabel].filter(Boolean).join(' • ');

        return (
          <div>
            <div style={{ fontWeight: 600 }}>{studentName}</div>
            {subline && <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{subline}</div>}
          </div>
        );
      },
    },
    {
      key: 'category',
      header: 'Fee Category',
      render: (p) => (
        <div>
          <div style={{ fontWeight: 500 }}>{p.feeRecord?.feeCategory ?? '—'}</div>
          {p.remarks && <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{p.remarks}</div>}
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount Paid',
      render: (p) =>
        p.amountPaid === 0 ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontWeight: 700, color: 'var(--danger-text)' }}>{formatCurrency(0)}</span>
            <Badge variant="danger">Reversed</Badge>
          </div>
        ) : (
          <span style={{ fontWeight: 700, color: 'var(--success-text)' }}>{formatCurrency(p.amountPaid)}</span>
        ),
    },
    {
      key: 'method',
      header: 'Method',
      render: (p) => <Badge variant="primary">{PAYMENT_METHOD_LABELS[p.paymentMethod] ?? p.paymentMethod}</Badge>,
    },
    {
      key: 'datetime',
      header: 'Payment Date & Time (IST)',
      render: (p) => (
        <PaymentDateTime timestamp={p.paidAt} storedDate={p.paymentDate} storedTime={p.paymentTime} />
      ),
    },
    {
      key: 'recordedBy',
      header: 'Recorded By',
      render: (p) => (
        <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
          {p.recordedBy?.fullName ?? 'Staff'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (p) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'nowrap', alignItems: 'center' }}>
          {onViewReceipt && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              style={{ padding: '6px 9px' }}
              title="View Receipt"
              aria-label="Receipt"
              onClick={() => onViewReceipt(p)}
            >
              <Printer size={15} />
            </Button>
          )}
          {showAuditAction && onViewAudit && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              style={{ padding: '6px 9px' }}
              title="View Audit History"
              aria-label="Audit"
              onClick={() => onViewAudit(p)}
            >
              <History size={15} />
            </Button>
          )}
          {canManage && onEditPayment && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              style={{ padding: '6px 9px' }}
              title="Edit Payment"
              aria-label="Edit"
              onClick={() => onEditPayment(p)}
            >
              <Edit3 size={15} />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      emptyTitle="No payment entries found"
      emptyDescription="Manual fee payments recorded by authorized staff will appear here with automatic IST timestamps."
    />
  );
};
