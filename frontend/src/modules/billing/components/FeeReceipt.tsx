import React, { useRef, useState } from 'react';
import { Check, FileText, LayoutGrid, Printer, Receipt, Sparkles } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { FeeReceiptData } from '../types/billing.types';
import { formatCurrency, PAYMENT_METHOD_LABELS } from '../utils/billing.utils';
import { PaymentDateTime } from './PaymentDateTime';
import { PaymentStatusBadge } from './PaymentStatusBadge';

export type BillTemplateId = 'classic' | 'modern' | 'thermal' | 'voucher';

interface BillTemplateOption {
  id: BillTemplateId;
  name: string;
  subtitle: string;
  icon: React.ReactNode;
}

const BILL_TEMPLATES: BillTemplateOption[] = [
  {
    id: 'classic',
    name: '1. Classic School',
    subtitle: 'Formal bordered receipt',
    icon: <FileText size={16} />,
  },
  {
    id: 'modern',
    name: '2. Modern Clean',
    subtitle: 'Accent highlight summary',
    icon: <Sparkles size={16} />,
  },
  {
    id: 'thermal',
    name: '3. Counter Slip',
    subtitle: 'Compact 80mm thermal slip',
    icon: <Receipt size={16} />,
  },
  {
    id: 'voucher',
    name: '4. Voucher Receipt',
    subtitle: 'Structured accounts voucher',
    icon: <LayoutGrid size={16} />,
  },
];

interface FeeReceiptProps {
  receipt: FeeReceiptData;
  onClose?: () => void;
  defaultTemplate?: BillTemplateId;
}

const CLASSIC_TH_STYLE: React.CSSProperties = {
  textAlign: 'left',
  padding: '8px 8px',
  fontSize: '0.73rem',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.03em',
  color: '#475569',
  background: '#f1f5f9',
  borderBottom: '1px solid #cbd5e1',
};

const CLASSIC_TD_STYLE: React.CSSProperties = {
  padding: '9px 8px',
  fontSize: '0.84rem',
  borderBottom: '1px solid #e2e8f0',
};

export const FeeReceipt: React.FC<FeeReceiptProps> = ({
  receipt,
  onClose,
  defaultTemplate = 'classic',
}) => {
  const [selectedTemplate, setSelectedTemplate] = useState<BillTemplateId>(defaultTemplate);
  const receiptPreviewRef = useRef<HTMLDivElement | null>(null);

  const methodLabel = PAYMENT_METHOD_LABELS[receipt.paymentMethod] ?? receipt.paymentMethod;
  const recordedByName = receipt.recordedBy?.fullName ?? 'Authorized Staff';
  const recordedByDesig = receipt.recordedBy?.staffProfile?.designation
    ? ` (${receipt.recordedBy.staffProfile.designation})`
    : '';
  const contactLine = [receipt.school?.contactPhone, receipt.school?.contactEmail].filter(Boolean).join(' • ');

  const handlePrint = () => {
    const container = receiptPreviewRef.current;
    if (!container) {
      window.print();
      return;
    }

    const rootStyles = getComputedStyle(document.documentElement);
    const brandPrimary = rootStyles.getPropertyValue('--brand-primary').trim() || '#0F294A';
    const brandAccent = rootStyles.getPropertyValue('--brand-accent').trim() || '#D97706';

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      window.print();
      return;
    }

    const pageRule =
      selectedTemplate === 'thermal'
        ? '@page { size: 80mm auto; margin: 4mm; }'
        : '@page { size: A4; margin: 12mm; }';

    const safeReceiptNo = String(receipt.receiptNumber ?? '').replace(/[&<>"]/g, '');

    doc.open();
    doc.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Fee Receipt - ${safeReceiptNo}</title>
    <style>
      :root {
        --brand-primary: ${brandPrimary};
        --brand-accent: ${brandAccent};
        --border-color: #cbd5e1;
        --bg-muted: #f8fafc;
        --text-primary: #0f172a;
        --text-secondary: #475569;
        --text-muted: #64748b;
        --success-bg: #dcfce7;
        --success-text: #166534;
        --warning-bg: #fef3c7;
        --warning-text: #92400e;
        --info-bg: #dbeafe;
        --info-text: #1e40af;
        --danger-bg: #fee2e2;
        --danger-text: #991b1b;
        --radius-sm: 6px;
      }
      ${pageRule}
      * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { margin: 0; font-family: 'Segoe UI', Arial, sans-serif; color: var(--text-primary); background: #fff; }
      .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; }
      .badge-success { background: var(--success-bg); color: var(--success-text); }
      .badge-warning { background: var(--warning-bg); color: var(--warning-text); }
      .badge-info { background: var(--info-bg); color: var(--info-text); }
      .badge-danger { background: var(--danger-bg); color: var(--danger-text); }
    </style>
  </head>
  <body>${container.innerHTML}</body>
</html>`);
    doc.close();

    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        window.setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 1000);
      }
    }, 150);
  };

  return (
    <div>
      {/* 4 Selectable Bill Templates */}
      <div className="no-print" style={{ marginBottom: 16 }}>
        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>
          Select Bill Template to Print Receipt
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 8,
          }}
        >
          {BILL_TEMPLATES.map((tpl) => {
            const active = selectedTemplate === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setSelectedTemplate(tpl.id)}
                style={{
                  textAlign: 'left',
                  padding: '10px 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: active ? '2px solid var(--brand-primary)' : '1px solid var(--border-color)',
                  background: active ? 'rgba(15, 41, 74, 0.06)' : '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 4,
                    color: active ? 'var(--brand-primary)' : 'var(--text-primary)',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    {tpl.icon}
                    {tpl.name}
                  </span>
                  {active && <Check size={14} color="var(--brand-primary)" style={{ flexShrink: 0 }} />}
                </div>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{tpl.subtitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Single-Bill Preview */}
      <div ref={receiptPreviewRef}>
        {selectedTemplate === 'classic' && (
          <div
            className="card"
            style={{
              border: '2px solid var(--brand-primary)',
              padding: 20,
              background: '#ffffff',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                borderBottom: '2px solid var(--border-color)',
                paddingBottom: 12,
                marginBottom: 14,
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <h2 style={{ margin: 0, color: 'var(--brand-primary)', fontSize: '1.22rem' }}>
                  {receipt.school?.name ?? 'School Fee Receipt'}
                </h2>
                {receipt.school?.address && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {receipt.school.address}
                  </div>
                )}
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>{contactLine}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  Official Fee Receipt
                </div>
                <div style={{ fontSize: '1.02rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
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

            <div className="grid-2" style={{ marginBottom: 14, fontSize: '0.86rem' }}>
              <div style={{ padding: 12, background: 'var(--bg-muted)', borderRadius: 'var(--radius-sm)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 700, marginBottom: 4 }}>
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
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 700, marginBottom: 4 }}>
                  PAYMENT ENTRY DETAILS
                </div>
                <div>Method: {methodLabel}</div>
                <div>Reference No: {receipt.referenceNumber || 'N/A'}</div>
                <div>
                  Recorded By: {recordedByName}
                  {recordedByDesig}
                </div>
                {receipt.remarks && <div>Remarks: {receipt.remarks}</div>}
              </div>
            </div>

            <div style={{ marginBottom: 14 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <thead>
                  <tr>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '21%' }}>Category</th>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '15%' }}>Total</th>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '15%' }}>Discount</th>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '16%' }}>Final Fee</th>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '17%' }}>Paid Now</th>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '16%' }}>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ ...CLASSIC_TD_STYLE, fontWeight: 600 }}>{receipt.feeRecord?.feeCategory}</td>
                    <td style={CLASSIC_TD_STYLE}>{formatCurrency(receipt.feeRecord?.totalFeeAmount)}</td>
                    <td style={CLASSIC_TD_STYLE}>{formatCurrency(receipt.feeRecord?.discountAmount)}</td>
                    <td style={CLASSIC_TD_STYLE}>{formatCurrency(receipt.feeRecord?.finalFeeAmount)}</td>
                    <td style={{ ...CLASSIC_TD_STYLE, fontWeight: 700, color: 'var(--success-text)' }}>
                      {formatCurrency(receipt.amountPaid)}
                    </td>
                    <td style={{ ...CLASSIC_TD_STYLE, fontWeight: 700 }}>
                      {formatCurrency(receipt.feeRecord?.balanceAmount)}
                    </td>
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
                fontSize: '0.8rem',
                color: 'var(--text-secondary)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>Fee Status:</span>
                {receipt.feeRecord?.paymentStatus && <PaymentStatusBadge status={receipt.feeRecord.paymentStatus} />}
              </div>
              <div>Authorized School Billing Office • Signatory: __________________</div>
            </div>
          </div>
        )}

        {selectedTemplate === 'modern' && (
          <div
            style={{
              border: '1px solid var(--border-color)',
              borderTop: '6px solid var(--brand-accent)',
              borderRadius: 10,
              padding: 22,
              background: '#ffffff',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 14,
                flexWrap: 'wrap',
                marginBottom: 16,
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                    color: 'var(--brand-accent)',
                    textTransform: 'uppercase',
                  }}
                >
                  Fee Payment Receipt
                </div>
                <h2 style={{ margin: '2px 0 0', fontSize: '1.28rem', color: 'var(--brand-primary)' }}>
                  {receipt.school?.name ?? 'School Fee Receipt'}
                </h2>
                {receipt.school?.address && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{receipt.school.address}</div>
                )}
              </div>

              <div
                style={{
                  background: 'var(--brand-primary)',
                  color: '#ffffff',
                  padding: '12px 18px',
                  borderRadius: 8,
                  textAlign: 'right',
                  minWidth: 180,
                }}
              >
                <div style={{ fontSize: '0.72rem', opacity: 0.85, textTransform: 'uppercase' }}>Amount Received</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800 }}>{formatCurrency(receipt.amountPaid)}</div>
                <div style={{ fontSize: '0.75rem', opacity: 0.9, marginTop: 2 }}>{receipt.receiptNumber}</div>
              </div>
            </div>

            <div className="grid-2" style={{ gap: 12, marginBottom: 16 }}>
              <div style={{ border: '1px solid var(--border-color)', borderRadius: 8, padding: 12, fontSize: '0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--brand-accent)', fontWeight: 700, marginBottom: 4 }}>
                  BILLED TO STUDENT
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--brand-primary)' }}>
                  {receipt.feeRecord?.studentName}
                </div>
                <div>Admission: {receipt.feeRecord?.admissionNo}</div>
                <div>
                  {receipt.feeRecord?.className} - {receipt.feeRecord?.sectionName} ({receipt.feeRecord?.academicYearName})
                </div>
              </div>

              <div style={{ border: '1px solid var(--border-color)', borderRadius: 8, padding: 12, fontSize: '0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--brand-accent)', fontWeight: 700, marginBottom: 4 }}>
                  TRANSACTION SUMMARY
                </div>
                <div>Date &amp; Time: {receipt.paymentDate} • {receipt.paymentTime} IST</div>
                <div>Payment Mode: {methodLabel}</div>
                <div>Ref No: {receipt.referenceNumber || 'Counter Receipt'}</div>
                <div>Staff: {recordedByName}</div>
              </div>
            </div>

            <div
              style={{
                borderRadius: 8,
                background: 'var(--bg-muted)',
                padding: '12px 16px',
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
                fontSize: '0.86rem',
                marginBottom: 12,
              }}
            >
              <div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Fee Structure</div>
                <strong>{receipt.feeRecord?.feeCategory}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Final Fee</div>
                <strong>{formatCurrency(receipt.feeRecord?.finalFeeAmount)}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Total Paid</div>
                <strong style={{ color: 'var(--success-text)' }}>{formatCurrency(receipt.feeRecord?.amountPaid)}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Remaining Balance</div>
                <strong>{formatCurrency(receipt.feeRecord?.balanceAmount)}</strong>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                Status: {receipt.feeRecord?.paymentStatus && <PaymentStatusBadge status={receipt.feeRecord.paymentStatus} />}
              </div>
              <span>{receipt.remarks ? `Note: ${receipt.remarks}` : contactLine || 'School Billing Desk'}</span>
            </div>
          </div>
        )}

        {selectedTemplate === 'thermal' && (
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <div
              style={{
                width: '100%',
                maxWidth: 360,
                border: '1px dashed #475569',
                borderRadius: 6,
                padding: '18px 16px',
                background: '#ffffff',
                fontFamily: "'Consolas', 'Courier New', monospace",
                fontSize: '0.8rem',
                lineHeight: 1.5,
              }}
            >
              <div style={{ textAlign: 'center', borderBottom: '1px dashed #64748b', paddingBottom: 10, marginBottom: 10 }}>
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>
                  {receipt.school?.name ?? 'SCHOOL FEE RECEIPT'}
                </div>
                {receipt.school?.address && <div style={{ fontSize: '0.72rem' }}>{receipt.school.address}</div>}
                {contactLine && <div style={{ fontSize: '0.72rem' }}>{contactLine}</div>}
                <div style={{ marginTop: 4, fontWeight: 700 }}>--- FEE RECEIPT ---</div>
              </div>

              <div style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Receipt No:</span>
                  <strong>{receipt.receiptNumber}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Date (IST):</span>
                  <span>{receipt.paymentDate}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Time (IST):</span>
                  <span>{receipt.paymentTime}</span>
                </div>
              </div>

              <div style={{ borderTop: '1px dashed #94a3b8', borderBottom: '1px dashed #94a3b8', padding: '8px 0', marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Student:</span>
                  <strong>{receipt.feeRecord?.studentName}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Adm No:</span>
                  <span>{receipt.feeRecord?.admissionNo}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Class:</span>
                  <span>{receipt.feeRecord?.className} - {receipt.feeRecord?.sectionName}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Category:</span>
                  <span>{receipt.feeRecord?.feeCategory}</span>
                </div>
              </div>

              <div style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Mode:</span>
                  <span>{methodLabel}</span>
                </div>
                {receipt.referenceNumber && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Ref No:</span>
                    <span>{receipt.referenceNumber}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Final Fee:</span>
                  <span>{formatCurrency(receipt.feeRecord?.finalFeeAmount)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.94rem', fontWeight: 700, marginTop: 4 }}>
                  <span>PAID NOW:</span>
                  <span>{formatCurrency(receipt.amountPaid)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                  <span>BALANCE DUE:</span>
                  <span>{formatCurrency(receipt.feeRecord?.balanceAmount)}</span>
                </div>
              </div>

              <div style={{ borderTop: '1px dashed #64748b', paddingTop: 8, textAlign: 'center', fontSize: '0.73rem' }}>
                <div>Collected By: {recordedByName}</div>
                <div>Thank you! Retain slip for records.</div>
              </div>
            </div>
          </div>
        )}

        {selectedTemplate === 'voucher' && (
          <div
            style={{
              border: '1.5px solid var(--brand-primary)',
              borderRadius: 6,
              padding: 20,
              background: '#ffffff',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: 'var(--brand-primary)',
                color: '#ffffff',
                padding: '10px 14px',
                borderRadius: 4,
                marginBottom: 14,
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>
                  {receipt.school?.name ?? 'School Fee Voucher'}
                </div>
                {contactLine && <div style={{ fontSize: '0.74rem', opacity: 0.85 }}>{contactLine}</div>}
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.7rem', letterSpacing: '0.07em', textTransform: 'uppercase', opacity: 0.85 }}>
                  Payment Voucher
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{receipt.receiptNumber}</div>
              </div>
            </div>

            <div className="grid-2" style={{ fontSize: '0.84rem', marginBottom: 14, gap: 12 }}>
              <div style={{ border: '1px solid var(--border-color)', borderRadius: 6, padding: 12 }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--brand-primary)', marginBottom: 4 }}>
                  STUDENT PARTICULARS
                </div>
                <div>
                  <strong>Name:</strong> {receipt.feeRecord?.studentName}
                </div>
                <div>
                  <strong>Admission No:</strong> {receipt.feeRecord?.admissionNo}
                </div>
                <div>
                  <strong>Class / Section:</strong> {receipt.feeRecord?.className} - {receipt.feeRecord?.sectionName}
                </div>
                <div>
                  <strong>Academic Year:</strong> {receipt.feeRecord?.academicYearName}
                </div>
              </div>

              <div style={{ border: '1px solid var(--border-color)', borderRadius: 6, padding: 12 }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--brand-primary)', marginBottom: 4 }}>
                  PAYMENT PARTICULARS
                </div>
                <div>
                  <strong>Date / Time (IST):</strong> {receipt.paymentDate} {receipt.paymentTime}
                </div>
                <div>
                  <strong>Payment Mode:</strong> {methodLabel}
                </div>
                <div>
                  <strong>Reference No:</strong> {receipt.referenceNumber || 'N/A'}
                </div>
                <div>
                  <strong>Collected By:</strong> {recordedByName}
                  {recordedByDesig}
                </div>
              </div>
            </div>

            <div
              style={{
                border: '1px solid var(--border-color)',
                borderRadius: 6,
                background: 'var(--bg-muted)',
                padding: '12px 14px',
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: 10,
                fontSize: '0.84rem',
                marginBottom: 14,
              }}
            >
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Fee Head</div>
                <strong>{receipt.feeRecord?.feeCategory}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Final Fee</div>
                <strong>{formatCurrency(receipt.feeRecord?.finalFeeAmount)}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Amount Paid</div>
                <strong style={{ color: 'var(--success-text)' }}>{formatCurrency(receipt.amountPaid)}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Balance Due</div>
                <strong>{formatCurrency(receipt.feeRecord?.balanceAmount)}</strong>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 10,
                borderTop: '1px solid var(--border-color)',
                paddingTop: 10,
                fontSize: '0.8rem',
                color: 'var(--text-secondary)',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span>Status:</span>
                {receipt.feeRecord?.paymentStatus && <PaymentStatusBadge status={receipt.feeRecord.paymentStatus} />}
              </div>
              <div>Receiver&apos;s / Cashier&apos;s Signature: __________________</div>
            </div>
          </div>
        )}
      </div>

      <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
        {onClose && (
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        )}
        <Button type="button" variant="primary" onClick={handlePrint}>
          <Printer size={16} /> Print Bill Receipt
        </Button>
      </div>
    </div>
  );
};
