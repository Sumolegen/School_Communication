import React from 'react';
import { CreditCard, Eye } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { DataTable, TableColumn } from '@/components/tables/DataTable';
import { FeeRecordItem } from '../types/billing.types';
import { formatCurrency, formatIstDate } from '../utils/billing.utils';
import { PaymentStatusBadge } from './PaymentStatusBadge';

interface OutstandingFeeTableProps {
  rows: FeeRecordItem[];
  onCollectPayment?: (record: FeeRecordItem) => void;
  onViewStudent?: (record: FeeRecordItem) => void;
  canManage?: boolean;
}

export const OutstandingFeeTable: React.FC<OutstandingFeeTableProps> = ({
  rows,
  onCollectPayment,
  onViewStudent,
  canManage = false,
}) => {
  const columns: TableColumn<FeeRecordItem>[] = [
    {
      key: 'student',
      header: 'Student',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.studentName}</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            Adm: {r.admissionNo}
            {r.student?.guardianPhone ? ` • Ph: ${r.student.guardianPhone}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Class',
      render: (r) => (
        <span>
          {r.className} - {r.sectionName}
        </span>
      ),
    },
    {
      key: 'category',
      header: 'Category & Due',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 500 }}>{r.feeCategory}</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {r.dueDate ? `Due: ${formatIstDate(r.dueDate)}` : r.academicYearName}
          </div>
        </div>
      ),
    },
    {
      key: 'finalFee',
      header: 'Final Fee',
      render: (r) => formatCurrency(r.finalFeeAmount),
    },
    {
      key: 'paid',
      header: 'Paid',
      render: (r) => formatCurrency(r.amountPaid),
    },
    {
      key: 'balance',
      header: 'Balance Due',
      render: (r) => (
        <span style={{ fontWeight: 700, color: 'var(--danger-text)' }}>{formatCurrency(r.balanceAmount)}</span>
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
      render: (r) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {canManage && onCollectPayment && (
            <Button type="button" size="sm" variant="accent" onClick={() => onCollectPayment(r)}>
              <CreditCard size={14} /> Collect
            </Button>
          )}
          {onViewStudent && (
            <Button type="button" size="sm" variant="outline" onClick={() => onViewStudent(r)}>
              <Eye size={14} /> View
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
      emptyTitle="No outstanding fee balances"
      emptyDescription="All authorized student fee records matching your filters are settled."
    />
  );
};
