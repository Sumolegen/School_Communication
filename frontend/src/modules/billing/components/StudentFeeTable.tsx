import React from 'react';
import { CreditCard, Edit3, Eye } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { DataTable, TableColumn } from '@/components/tables/DataTable';
import { FeeRecordItem } from '../types/billing.types';
import { formatCurrency } from '../utils/billing.utils';
import { PaymentStatusBadge } from './PaymentStatusBadge';

interface StudentFeeTableProps {
  rows: FeeRecordItem[];
  onRecordPayment?: (record: FeeRecordItem) => void;
  onViewStudent?: (record: FeeRecordItem) => void;
  onEditRecord?: (record: FeeRecordItem) => void;
  canManage?: boolean;
  selectable?: boolean;
  selectedIds?: string[];
  onToggleSelect?: (record: FeeRecordItem, checked: boolean) => void;
  onToggleSelectAll?: (checked: boolean) => void;
  hideRowPayButton?: boolean;
}

const isFeeRecordPaid = (r: FeeRecordItem): boolean => {
  const normalizedStatus = r.paymentStatus.toUpperCase();
  return normalizedStatus === 'PAID' || normalizedStatus === 'OVERPAID' || r.balanceAmount <= 0;
};

export const StudentFeeTable: React.FC<StudentFeeTableProps> = ({
  rows,
  onRecordPayment,
  onViewStudent,
  onEditRecord,
  canManage = false,
  selectable = false,
  selectedIds = [],
  onToggleSelect,
  onToggleSelectAll,
  hideRowPayButton = false,
}) => {
  const unpaidRows = rows.filter((r) => !isFeeRecordPaid(r));
  const allUnpaidSelected = unpaidRows.length > 0 && unpaidRows.every((r) => selectedIds.includes(r.id));

  const columns: TableColumn<FeeRecordItem>[] = [
    ...(selectable
      ? [
          {
            key: 'select',
            header: onToggleSelectAll ? (
              <input
                type="checkbox"
                aria-label="Select all unpaid terms"
                checked={allUnpaidSelected}
                disabled={unpaidRows.length === 0}
                onChange={(e) => onToggleSelectAll(e.target.checked)}
              />
            ) : (
              ''
            ),
            render: (r: FeeRecordItem) => {
              const isPaid = isFeeRecordPaid(r);
              const isChecked = !isPaid && selectedIds.includes(r.id);
              return (
                <input
                  type="checkbox"
                  aria-label={`Select ${r.feeCategory}`}
                  checked={isChecked}
                  disabled={isPaid}
                  title={isPaid ? `${r.feeCategory} is already paid` : `Select ${r.feeCategory}`}
                  onChange={(e) => onToggleSelect?.(r, e.target.checked)}
                />
              );
            },
          } as TableColumn<FeeRecordItem>,
        ]
      : []),
    {
      key: 'student',
      header: 'Student',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{r.studentName}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Adm: {r.admissionNo}</div>
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Class & Year',
      render: (r) => (
        <div>
          <div>
            {r.className} - {r.sectionName}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{r.academicYearName}</div>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Fee Category',
      render: (r) => <span style={{ fontWeight: 500 }}>{r.feeCategory}</span>,
    },
    {
      key: 'total',
      header: 'Total / Discount',
      render: (r) => (
        <div>
          <div>{formatCurrency(r.totalFeeAmount)}</div>
          {r.discountAmount > 0 && (
            <div style={{ fontSize: '0.76rem', color: 'var(--success-text)' }}>
              -{formatCurrency(r.discountAmount)} disc.
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'final',
      header: 'Final Fee',
      render: (r) => <span style={{ fontWeight: 600 }}>{formatCurrency(r.finalFeeAmount)}</span>,
    },
    {
      key: 'paid',
      header: 'Amount Paid',
      render: (r) => <span style={{ color: 'var(--success-text)', fontWeight: 600 }}>{formatCurrency(r.amountPaid)}</span>,
    },
    {
      key: 'balance',
      header: 'Balance',
      render: (r) => (
        <span
          style={{
            fontWeight: 700,
            color:
              r.balanceAmount < 0
                ? 'var(--danger-text)'
                : r.balanceAmount > 0
                  ? 'var(--warning-text)'
                  : 'var(--success-text)',
          }}
        >
          {formatCurrency(r.balanceAmount)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <PaymentStatusBadge status={r.paymentStatus} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => {
        const isPaid = isFeeRecordPaid(r);
        return (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {onViewStudent && (
              <Button type="button" size="sm" variant="outline" onClick={() => onViewStudent(r)}>
                <Eye size={14} /> Details
              </Button>
            )}
            {canManage && !hideRowPayButton && !isPaid && onRecordPayment && (
              <Button type="button" size="sm" variant="accent" onClick={() => onRecordPayment(r)}>
                <CreditCard size={14} /> Pay
              </Button>
            )}
            {canManage && onEditRecord && (
              <Button type="button" size="sm" variant="outline" onClick={() => onEditRecord(r)}>
                <Edit3 size={14} />
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      emptyTitle="No student fee records found"
      emptyDescription="Try changing the filters or create a new fee record for an enrolled student."
    />
  );
};
