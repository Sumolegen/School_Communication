import React, { useState } from 'react';
import { Clock, Info } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { FormField } from '@/components/forms/FormField';
import {
  FeeRecordItem,
  PaymentMethod,
  PaymentRecordItem,
  RecordPaymentPayload,
  UpdatePaymentPayload,
} from '../types/billing.types';
import {
  formatCurrency,
  isValidDecimalInput,
  parseStrictAmount,
  roundMoney,
} from '../utils/billing.utils';
import { PaymentDateTime } from './PaymentDateTime';

interface PaymentRecordFormProps {
  feeRecord?: FeeRecordItem | null;
  feeRecords?: FeeRecordItem[];
  existingPayment?: PaymentRecordItem | null;
  onRecordPayment?: (payload: RecordPaymentPayload) => Promise<void>;
  onRecordBatchPayments?: (
    records: FeeRecordItem[],
    details: { paymentMethod: PaymentMethod; referenceNumber?: string; remarks?: string },
  ) => Promise<void>;
  onUpdatePayment?: (paymentId: string, payload: UpdatePaymentPayload) => Promise<void>;
  onCancel: () => void;
}

export const PaymentRecordForm: React.FC<PaymentRecordFormProps> = ({
  feeRecord,
  feeRecords,
  existingPayment,
  onRecordPayment,
  onRecordBatchPayments,
  onUpdatePayment,
  onCancel,
}) => {
  const isEditing = Boolean(existingPayment);
  const selectedList = feeRecords && feeRecords.length > 0 ? feeRecords : feeRecord ? [feeRecord] : [];
  const isBatchMulti = !isEditing && selectedList.length > 1;
  const activeSingleRecord = !isBatchMulti ? (selectedList[0] ?? feeRecord ?? null) : null;
  const batchTotalAmount = selectedList.reduce((sum, r) => sum + Number(r.balanceAmount ?? 0), 0);

  const initialAmount = existingPayment
    ? String(existingPayment.amountPaid)
    : isBatchMulti
      ? String(batchTotalAmount)
      : activeSingleRecord && activeSingleRecord.balanceAmount > 0
        ? String(activeSingleRecord.balanceAmount)
        : '';

  const [amountPaid, setAmountPaid] = useState(initialAmount);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    existingPayment?.paymentMethod ?? 'CASH',
  );
  const [referenceNumber, setReferenceNumber] = useState(existingPayment?.referenceNumber ?? '');
  const [remarks, setRemarks] = useState(existingPayment?.remarks ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const parsedAmount = parseStrictAmount(amountPaid);
  const hasValidAmount = parsedAmount !== null;
  const amountNum = parsedAmount ?? 0;
  const remainingAfterPayment =
    !isEditing && !isBatchMulti && activeSingleRecord && hasValidAmount && amountNum > 0
      ? roundMoney(activeSingleRecord.balanceAmount - amountNum)
      : null;

  const editDelta =
    isEditing && existingPayment && hasValidAmount
      ? roundMoney(amountNum - existingPayment.amountPaid)
      : null;
  const projectedFeeBalanceOnEdit =
    isEditing && existingPayment?.feeRecord?.balanceAmount !== undefined && hasValidAmount
      ? roundMoney(existingPayment.feeRecord.balanceAmount + existingPayment.amountPaid - amountNum)
      : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isBatchMulti) {
      if (!hasValidAmount) {
        setError('Please enter a valid numeric amount.');
        return;
      }
      if (!isEditing && amountNum <= 0) {
        setError('Payment amount must be greater than zero.');
        return;
      }
      if (isEditing && amountNum < 0) {
        setError('Updated payment amount cannot be negative.');
        return;
      }
    }

    if (isEditing && reason.trim().length < 3) {
      setError('Please enter a clear Reason for Modification (at least 3 characters).');
      return;
    }

    setSubmitting(true);
    try {
      if (isEditing && existingPayment && onUpdatePayment) {
        await onUpdatePayment(existingPayment.id, {
          amountPaid: amountNum,
          paymentMethod,
          referenceNumber: referenceNumber.trim() || null,
          remarks: remarks.trim() || null,
          reason: reason.trim(),
        });
      } else if (isBatchMulti && onRecordBatchPayments) {
        await onRecordBatchPayments(selectedList, {
          paymentMethod,
          referenceNumber: referenceNumber.trim() || undefined,
          remarks: remarks.trim() || undefined,
        });
      } else if (activeSingleRecord && onRecordPayment) {
        await onRecordPayment({
          feeRecordId: activeSingleRecord.id,
          amountPaid: amountNum,
          paymentMethod,
          referenceNumber: referenceNumber.trim() || undefined,
          remarks: remarks.trim() || undefined,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save payment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      {isBatchMulti && (() => {
        const sameStudent = selectedList.every((r) => r.studentId === selectedList[0]?.studentId);
        return (
          <div
            style={{
              padding: 14,
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-muted)',
              marginBottom: 14,
              fontSize: '0.86rem',
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: 6 }}>
              {sameStudent
                ? `${selectedList[0].studentName} (${selectedList[0].admissionNo}) — Selected Terms`
                : `Selected Bills (${selectedList.length})`}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
              {selectedList.map((rec) => (
                <div key={rec.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>
                    {sameStudent ? rec.feeCategory : `${rec.studentName} (${rec.feeCategory})`}
                  </span>
                  <strong>{formatCurrency(rec.balanceAmount)}</strong>
                </div>
              ))}
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                borderTop: '1px solid var(--border-color)',
                paddingTop: 6,
                color: 'var(--brand-primary)',
                fontWeight: 700,
              }}
            >
              <span>Total Amount</span>
              <span>{formatCurrency(batchTotalAmount)}</span>
            </div>
          </div>
        );
      })()}

      {!isBatchMulti && activeSingleRecord && !isEditing && (
        <div
          style={{
            padding: 14,
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-muted)',
            marginBottom: 14,
            fontSize: '0.86rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <strong>{activeSingleRecord.studentName}</strong> ({activeSingleRecord.admissionNo})
              <div style={{ color: 'var(--text-secondary)' }}>
                {activeSingleRecord.className} - {activeSingleRecord.sectionName} • {activeSingleRecord.feeCategory}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div>Final Fee: {formatCurrency(activeSingleRecord.finalFeeAmount)}</div>
              <div style={{ color: 'var(--warning-text)', fontWeight: 700 }}>
                Balance Due: {formatCurrency(activeSingleRecord.balanceAmount)}
              </div>
            </div>
          </div>
        </div>
      )}

      {isEditing && existingPayment && (
        <div
          style={{
            padding: 12,
            borderRadius: 'var(--radius-sm)',
            background: 'var(--info-bg)',
            color: 'var(--info-text)',
            marginBottom: 14,
            fontSize: '0.84rem',
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 4 }}>
            Receipt {existingPayment.receiptNumber} — Original Timestamp Preserved
          </div>
          <PaymentDateTime
            timestamp={existingPayment.paidAt}
            storedDate={existingPayment.paymentDate}
            storedTime={existingPayment.paymentTime}
            inline
            showZoneLabel
          />
          <div style={{ marginTop: 4, fontSize: '0.78rem' }}>
            Original payment date & time remain immutable. Every edit creates an audit entry.
          </div>
        </div>
      )}

      {!isBatchMulti && (
        <FormField label={isEditing ? 'Amount Paid (INR) — Enter 0 to Reverse Payment' : 'Amount Paid (INR)'} required>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              inputMode="decimal"
              className="input"
              value={amountPaid}
              onChange={(e) => {
                if (isValidDecimalInput(e.target.value)) {
                  setAmountPaid(e.target.value);
                }
              }}
              placeholder={isEditing ? 'Enter corrected amount or 0 to reverse' : 'Enter amount received'}
              required
            />
            {isEditing && existingPayment && existingPayment.amountPaid > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setAmountPaid('0');
                  if (!reason.trim()) {
                    setReason('Payment reversed');
                  }
                }}
                style={{ whiteSpace: 'nowrap' }}
              >
                Reverse Full (₹0)
              </Button>
            )}
            {!isEditing && activeSingleRecord && activeSingleRecord.balanceAmount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAmountPaid(String(activeSingleRecord.balanceAmount))}
                style={{ whiteSpace: 'nowrap' }}
              >
                Pay Full ({formatCurrency(activeSingleRecord.balanceAmount)})
              </Button>
            )}
          </div>
        </FormField>
      )}

      {isEditing && existingPayment && hasValidAmount && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            background: amountNum === 0 ? 'var(--danger-bg)' : 'var(--bg-muted)',
            color: amountNum === 0 ? 'var(--danger-text)' : 'var(--text-secondary)',
            fontSize: '0.82rem',
            marginBottom: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div style={{ fontWeight: 700 }}>
            {amountNum === 0
              ? `Full Reversal: ${formatCurrency(existingPayment.amountPaid)} -> ₹0`
              : editDelta !== null && editDelta < 0
                ? `Partial Reversal: reducing payment by ${formatCurrency(Math.abs(editDelta))}`
                : editDelta !== null && editDelta > 0
                  ? `Increasing payment by ${formatCurrency(editDelta)}`
                  : 'Payment amount unchanged'}
          </div>
          {projectedFeeBalanceOnEdit !== null && (
            <div>
              Calculated Fee Balance After Update:{' '}
              <strong>{formatCurrency(projectedFeeBalanceOnEdit)}</strong>
            </div>
          )}
        </div>
      )}

      {remainingAfterPayment !== null && amountNum > 0 && (
        <div
          style={{
            padding: '8px 12px',
            borderRadius: 'var(--radius-sm)',
            background: remainingAfterPayment < 0 ? 'var(--danger-bg)' : 'var(--bg-muted)',
            color: remainingAfterPayment < 0 ? 'var(--danger-text)' : 'var(--text-secondary)',
            fontSize: '0.82rem',
            marginBottom: 14,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Info size={15} />
          {remainingAfterPayment < 0 ? (
            <span>
              Warning: This exceeds remaining balance by {formatCurrency(Math.abs(remainingAfterPayment))} and will
              mark the record as OVERPAID.
            </span>
          ) : remainingAfterPayment === 0 ? (
            <span>This payment settles the full balance (Status will become PAID).</span>
          ) : (
            <span>Remaining balance after this payment: {formatCurrency(remainingAfterPayment)}</span>
          )}
        </div>
      )}

      <div className="grid-2">
        <FormField label="Payment Method" required>
          <select
            className="select"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
          >
            <option value="CASH">Cash</option>
            <option value="UPI">UPI</option>
            <option value="BANK_TRANSFER">Bank Transfer</option>
            <option value="CHEQUE">Cheque</option>
          </select>
        </FormField>

        <FormField label="Transaction / Reference No. (Optional)">
          <input
            className="input"
            value={referenceNumber}
            onChange={(e) => setReferenceNumber(e.target.value)}
            placeholder="UTR / Cheque / Receipt ref"
          />
        </FormField>
      </div>

      <FormField label="Payment Remarks (Optional)">
        <textarea
          className="textarea"
          rows={2}
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          placeholder="Manual fee desk notes (e.g. Paid by father at office counter)..."
        />
      </FormField>

      {isEditing && (
        <FormField label="Reason for Modification" required>
          <textarea
            className="textarea"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Explain why the payment amount/method/reference is being corrected..."
            required
          />
        </FormField>
      )}

      {!isEditing && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: '0.8rem',
            color: 'var(--text-muted)',
            marginBottom: 14,
          }}
        >
          <Clock size={14} />
          <span>Payment Date &amp; Time will be captured automatically on the server in IST (DD-MM-YYYY, 12h AM/PM).</span>
        </div>
      )}

      {error && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--danger-bg)',
            color: 'var(--danger-text)',
            fontSize: '0.85rem',
            marginBottom: 12,
          }}
        >
          {error}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={submitting}>
          {submitting
            ? 'Saving...'
            : isEditing
              ? hasValidAmount && amountNum === 0
                ? 'Reverse Payment & Log Audit'
                : 'Save Adjustment & Audit Log'
              : 'Record Payment'}
        </Button>
      </div>
    </form>
  );
};
