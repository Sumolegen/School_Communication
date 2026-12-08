import React from 'react';
import { Printer } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { FeeReceiptData } from '../types/billing.types';
import { formatCurrency, PAYMENT_METHOD_LABELS } from '../utils/billing.utils';
import { PaymentDateTime } from './PaymentDateTime';
import { PaymentStatusBadge } from './PaymentStatusBadge';

interface FeeReceiptProps {
  receipt: FeeReceiptData;
  onClose?: () => void;
}

export const FeeReceipt: React.FC<FeeReceiptProps> = ({ receipt, onClose }) => {
  const handlePrint = () => {
    window.print();
  };

  return (
    <div>
      <div
        className="card"
        style={{
          border: '2px solid var(--brand-primary)',
          padding: 24,
          background: '#ffffff',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            borderBottom: '2px solid var(--border-color)',
            paddingBottom: 14,
            marginBottom: 16,
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h2 style={{ margin: 0, color: 'var(--brand-primary)', fontSize: '1.25rem' }}>
              {receipt.school?.name ?? 'School Fee Receipt'}
            </h2>
            {receipt.school?.address && (
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                {receipt.school.address}
              </div>
            )}
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 2 }}>
              {[receipt.school?.contactPhone, receipt.school?.contactEmail].filter(Boolean).join(' • ')}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Official Fee Receipt
            </div>
            <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
              {receipt.receiptNumber}
            </div>
            <div style={{ marginTop: 4 }}>
              <PaymentDateTime
                timestamp={receipt.paidAt}
                storedDate={receipt.paymentDate}
                storedTime={receipt.paymentTime}
                showZoneLabel
              />
            </div>
          </div>
        </div>

        <div className="grid-2" style={{ marginBottom: 16, fontSize: '0.88rem' }}>
          <div style={{ padding: 12, background: 'var(--bg-muted)', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700, marginBottom: 4 }}>
              STUDENT DETAILS
            </div>
            <div>
              <strong>{receipt.feeRecord?.studentName}</strong>
            </div>
            <div>Admission No: {receipt.feeRecord?.admissionNo}</div>
            <div>
              Class: {receipt.feeRecord?.className} - {receipt.feeRecord?.sectionName}
            </div>
            <div>Academic Year: {receipt.feeRecord?.academicYearName}</div>
          </div>

          <div style={{ padding: 12, background: 'var(--bg-muted)', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700, marginBottom: 4 }}>
              PAYMENT ENTRY DETAILS
            </div>
            <div>Method: {PAYMENT_METHOD_LABELS[receipt.paymentMethod] ?? receipt.paymentMethod}</div>
            <div>Reference No: {receipt.referenceNumber || 'N/A'}</div>
            <div>
              Recorded By: {receipt.recordedBy?.fullName ?? 'Authorized Staff'}
              {receipt.recordedBy?.staffProfile?.designation ? ` (${receipt.recordedBy.staffProfile.designation})` : ''}
            </div>
            {receipt.remarks && <div>Remarks: {receipt.remarks}</div>}
          </div>
        </div>

        <div className="table-wrap" style={{ marginBottom: 16 }}>
          <table className="table">
            <thead>
              <tr>
                <th>Fee Category</th>
                <th>Total Fee</th>
                <th>Discount</th>
                <th>Final Fee</th>
                <th>This Receipt Paid</th>
                <th>Current Fee Balance</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ fontWeight: 600 }}>{receipt.feeRecord?.feeCategory}</td>
                <td>{formatCurrency(receipt.feeRecord?.totalFeeAmount)}</td>
                <td>{formatCurrency(receipt.feeRecord?.discountAmount)}</td>
                <td>{formatCurrency(receipt.feeRecord?.finalFeeAmount)}</td>
                <td style={{ fontWeight: 700, color: 'var(--success-text)' }}>{formatCurrency(receipt.amountPaid)}</td>
                <td style={{ fontWeight: 700 }}>{formatCurrency(receipt.feeRecord?.balanceAmount)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            borderTop: '1px dashed var(--border-color)',
            paddingTop: 12,
            fontSize: '0.82rem',
            color: 'var(--text-secondary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>Fee Status:</span>
            {receipt.feeRecord?.paymentStatus && <PaymentStatusBadge status={receipt.feeRecord.paymentStatus} />}
          </div>
          <div>Manual Counter Entry • Authorized School Billing Office</div>
        </div>
      </div>

      <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
        {onClose && (
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        )}
        <Button type="button" variant="primary" onClick={handlePrint}>
          <Printer size={16} /> Print Receipt
        </Button>
      </div>
    </div>
  );
};
