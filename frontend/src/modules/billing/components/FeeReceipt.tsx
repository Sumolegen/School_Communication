import React, { useRef, useState } from 'react';
import { Check, FileText, LayoutGrid, Printer, Receipt, Sparkles } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { BillingPaymentStatus, FeeReceiptData } from '../types/billing.types';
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
  receipts?: FeeReceiptData[];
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

function roundMoney(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function resolveCombinedStatus(items: FeeReceiptData[], balanceSum: number, paidSum: number): BillingPaymentStatus | undefined {
  if (items.length === 1) {
    return items[0].feeRecord?.paymentStatus;
  }
  if (balanceSum < 0) return 'OVERPAID';
  if (balanceSum === 0) return 'PAID';
  if (paidSum > 0) return 'PARTIALLY_PAID';
  return 'PENDING';
}

export const FeeReceipt: React.FC<FeeReceiptProps> = ({
  receipt,
  receipts,
  onClose,
  defaultTemplate = 'classic',
}) => {
  const [selectedTemplate, setSelectedTemplate] = useState<BillTemplateId>(defaultTemplate);
  const receiptPreviewRef = useRef<HTMLDivElement | null>(null);

  const items = receipts && receipts.length > 0 ? receipts : [receipt];
  const primary = items[0];
  const isMultiTerm = items.length > 1;

  const totalSum = roundMoney(items.reduce((sum, item) => sum + Number(item.feeRecord?.totalFeeAmount ?? 0), 0));
  const discountSum = roundMoney(items.reduce((sum, item) => sum + Number(item.feeRecord?.discountAmount ?? 0), 0));
  const finalSum = roundMoney(items.reduce((sum, item) => sum + Number(item.feeRecord?.finalFeeAmount ?? 0), 0));
  const paidNowSum = roundMoney(items.reduce((sum, item) => sum + Number(item.amountPaid ?? 0), 0));
  const balanceSum = roundMoney(items.reduce((sum, item) => sum + Number(item.feeRecord?.balanceAmount ?? 0), 0));
  const combinedStatus = resolveCombinedStatus(items, balanceSum, paidNowSum);

  const methodLabel = PAYMENT_METHOD_LABELS[primary.paymentMethod] ?? primary.paymentMethod;
  const recordedByName = primary.recordedBy?.fullName ?? 'Authorized Staff';
  const recordedByDesig = primary.recordedBy?.staffProfile?.designation
    ? ` (${primary.recordedBy.staffProfile.designation})`
    : '';
  const contactLine = [primary.school?.contactPhone, primary.school?.contactEmail].filter(Boolean).join(' • ');
  const receiptHeadline = isMultiTerm ? `${primary.receiptNumber} (+${items.length - 1})` : primary.receiptNumber;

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

    const safeReceiptNo = String(primary.receiptNumber ?? '').replace(/[&<>"]/g, '');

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

      {/* Live Single-Bill Preview (supports single or multiple selected term entries) */}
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
                  {primary.school?.name ?? 'School Fee Receipt'}
                </h2>
                {primary.school?.address && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {primary.school.address}
                  </div>
                )}
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>{contactLine}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  Official Fee Receipt
                </div>
                <div style={{ fontSize: '1.02rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
                  {receiptHeadline}
                </div>
                <div style={{ marginTop: 4 }}>
                  <PaymentDateTime
                    timestamp={primary.paidAt}
                    storedDate={primary.paymentDate}
                    storedTime={primary.paymentTime}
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
                  <strong>{primary.feeRecord?.studentName}</strong>
                </div>
                <div>Admission No: {primary.feeRecord?.admissionNo}</div>
                <div>
                  Class: {primary.feeRecord?.className} - {primary.feeRecord?.sectionName}
                </div>
                <div>Academic Year: {primary.feeRecord?.academicYearName}</div>
              </div>

              <div style={{ padding: 12, background: 'var(--bg-muted)', borderRadius: 'var(--radius-sm)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 700, marginBottom: 4 }}>
                  PAYMENT ENTRY DETAILS
                </div>
                <div>Method: {methodLabel}</div>
                <div>Reference No: {primary.referenceNumber || 'N/A'}</div>
                <div>
                  Recorded By: {recordedByName}
                  {recordedByDesig}
                </div>
                {primary.remarks && <div>Remarks: {primary.remarks}</div>}
              </div>
            </div>

            <div style={{ marginBottom: 14 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <thead>
                  <tr>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '24%' }}>Category</th>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '15%' }}>Total</th>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '14%' }}>Discount</th>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '15%' }}>Final Fee</th>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '17%' }}>Paid Now</th>
                    <th style={{ ...CLASSIC_TH_STYLE, width: '15%' }}>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td style={{ ...CLASSIC_TD_STYLE, fontWeight: 600 }}>
                        <div>{item.feeRecord?.feeCategory}</div>
                        {isMultiTerm && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                            {item.receiptNumber}
                          </div>
                        )}
                      </td>
                      <td style={CLASSIC_TD_STYLE}>{formatCurrency(item.feeRecord?.totalFeeAmount)}</td>
                      <td style={CLASSIC_TD_STYLE}>{formatCurrency(item.feeRecord?.discountAmount)}</td>
                      <td style={CLASSIC_TD_STYLE}>{formatCurrency(item.feeRecord?.finalFeeAmount)}</td>
                      <td style={{ ...CLASSIC_TD_STYLE, fontWeight: 700, color: 'var(--success-text)' }}>
                        {formatCurrency(item.amountPaid)}
                      </td>
                      <td style={{ ...CLASSIC_TD_STYLE, fontWeight: 700 }}>
                        {formatCurrency(item.feeRecord?.balanceAmount)}
                      </td>
                    </tr>
                  ))}
                  {isMultiTerm && (
                    <tr style={{ background: '#f8fafc', fontWeight: 700 }}>
                      <td style={{ ...CLASSIC_TD_STYLE, color: 'var(--brand-primary)' }}>
                        Total ({items.length} Terms)
                      </td>
                      <td style={CLASSIC_TD_STYLE}>{formatCurrency(totalSum)}</td>
                      <td style={CLASSIC_TD_STYLE}>{formatCurrency(discountSum)}</td>
                      <td style={CLASSIC_TD_STYLE}>{formatCurrency(finalSum)}</td>
                      <td style={{ ...CLASSIC_TD_STYLE, color: 'var(--success-text)' }}>
                        {formatCurrency(paidNowSum)}
                      </td>
                      <td style={CLASSIC_TD_STYLE}>{formatCurrency(balanceSum)}</td>
                    </tr>
                  )}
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
                {combinedStatus && <PaymentStatusBadge status={combinedStatus} />}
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
                  {primary.school?.name ?? 'School Fee Receipt'}
                </h2>
                {primary.school?.address && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{primary.school.address}</div>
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
                <div style={{ fontSize: '1.35rem', fontWeight: 800 }}>{formatCurrency(paidNowSum)}</div>
                <div style={{ fontSize: '0.75rem', opacity: 0.9, marginTop: 2 }}>{receiptHeadline}</div>
              </div>
            </div>

            <div className="grid-2" style={{ gap: 12, marginBottom: 16 }}>
              <div style={{ border: '1px solid var(--border-color)', borderRadius: 8, padding: 12, fontSize: '0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--brand-accent)', fontWeight: 700, marginBottom: 4 }}>
                  BILLED TO STUDENT
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--brand-primary)' }}>
                  {primary.feeRecord?.studentName}
                </div>
                <div>Admission: {primary.feeRecord?.admissionNo}</div>
                <div>
                  {primary.feeRecord?.className} - {primary.feeRecord?.sectionName} ({primary.feeRecord?.academicYearName})
                </div>
              </div>

              <div style={{ border: '1px solid var(--border-color)', borderRadius: 8, padding: 12, fontSize: '0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--brand-accent)', fontWeight: 700, marginBottom: 4 }}>
                  TRANSACTION SUMMARY
                </div>
                <div>Date &amp; Time: {primary.paymentDate} • {primary.paymentTime} IST</div>
                <div>Payment Mode: {methodLabel}</div>
                <div>Ref No: {primary.referenceNumber || 'Counter Receipt'}</div>
                <div>Staff: {recordedByName}</div>
              </div>
            </div>

            <div
              style={{
                borderRadius: 8,
                background: 'var(--bg-muted)',
                padding: '12px 14px',
                fontSize: '0.85rem',
                marginBottom: 12,
              }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '2fr 1fr 1fr 1fr',
                  gap: 8,
                  fontSize: '0.74rem',
                  color: 'var(--text-muted)',
                  fontWeight: 700,
                  paddingBottom: 6,
                  borderBottom: '1px solid var(--border-color)',
                }}
              >
                <span>Fee Structure</span>
                <span>Final Fee</span>
                <span>Paid Now</span>
                <span>Balance</span>
              </div>
              {items.map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '2fr 1fr 1fr 1fr',
                    gap: 8,
                    padding: '7px 0',
                    borderBottom: '1px solid rgba(203, 213, 225, 0.5)',
                  }}
                >
                  <strong>{item.feeRecord?.feeCategory}</strong>
                  <span>{formatCurrency(item.feeRecord?.finalFeeAmount)}</span>
                  <strong style={{ color: 'var(--success-text)' }}>{formatCurrency(item.amountPaid)}</strong>
                  <span>{formatCurrency(item.feeRecord?.balanceAmount)}</span>
                </div>
              ))}
              {isMultiTerm && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '2fr 1fr 1fr 1fr',
                    gap: 8,
                    paddingTop: 8,
                    fontWeight: 700,
                    color: 'var(--brand-primary)',
                  }}
                >
                  <span>Total ({items.length} Terms)</span>
                  <span>{formatCurrency(finalSum)}</span>
                  <span style={{ color: 'var(--success-text)' }}>{formatCurrency(paidNowSum)}</span>
                  <span>{formatCurrency(balanceSum)}</span>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                Status: {combinedStatus && <PaymentStatusBadge status={combinedStatus} />}
              </div>
              <span>{primary.remarks ? `Note: ${primary.remarks}` : contactLine || 'School Billing Desk'}</span>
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
                  {primary.school?.name ?? 'SCHOOL FEE RECEIPT'}
                </div>
                {primary.school?.address && <div style={{ fontSize: '0.72rem' }}>{primary.school.address}</div>}
                {contactLine && <div style={{ fontSize: '0.72rem' }}>{contactLine}</div>}
                <div style={{ marginTop: 4, fontWeight: 700 }}>--- FEE RECEIPT ---</div>
              </div>

              <div style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Receipt No:</span>
                  <strong>{receiptHeadline}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Date (IST):</span>
                  <span>{primary.paymentDate}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Time (IST):</span>
                  <span>{primary.paymentTime}</span>
                </div>
              </div>

              <div style={{ borderTop: '1px dashed #94a3b8', borderBottom: '1px dashed #94a3b8', padding: '8px 0', marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Student:</span>
                  <strong>{primary.feeRecord?.studentName}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Adm No:</span>
                  <span>{primary.feeRecord?.admissionNo}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Class:</span>
                  <span>{primary.feeRecord?.className} - {primary.feeRecord?.sectionName}</span>
                </div>
              </div>

              <div style={{ borderBottom: '1px dashed #94a3b8', paddingBottom: 8, marginBottom: 8 }}>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>TERMS PAID:</div>
                {items.map((item) => (
                  <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{item.feeRecord?.feeCategory}</span>
                    <strong>{formatCurrency(item.amountPaid)}</strong>
                  </div>
                ))}
              </div>

              <div style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Mode:</span>
                  <span>{methodLabel}</span>
                </div>
                {primary.referenceNumber && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Ref No:</span>
                    <span>{primary.referenceNumber}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Final Fee:</span>
                  <span>{formatCurrency(finalSum)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.94rem', fontWeight: 700, marginTop: 4 }}>
                  <span>PAID NOW:</span>
                  <span>{formatCurrency(paidNowSum)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                  <span>BALANCE DUE:</span>
                  <span>{formatCurrency(balanceSum)}</span>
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
                  {primary.school?.name ?? 'School Fee Voucher'}
                </div>
                {contactLine && <div style={{ fontSize: '0.74rem', opacity: 0.85 }}>{contactLine}</div>}
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.7rem', letterSpacing: '0.07em', textTransform: 'uppercase', opacity: 0.85 }}>
                  Payment Voucher
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{receiptHeadline}</div>
              </div>
            </div>

            <div className="grid-2" style={{ fontSize: '0.84rem', marginBottom: 14, gap: 12 }}>
              <div style={{ border: '1px solid var(--border-color)', borderRadius: 6, padding: 12 }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--brand-primary)', marginBottom: 4 }}>
                  STUDENT PARTICULARS
                </div>
                <div>
                  <strong>Name:</strong> {primary.feeRecord?.studentName}
                </div>
                <div>
                  <strong>Admission No:</strong> {primary.feeRecord?.admissionNo}
                </div>
                <div>
                  <strong>Class / Section:</strong> {primary.feeRecord?.className} - {primary.feeRecord?.sectionName}
                </div>
                <div>
                  <strong>Academic Year:</strong> {primary.feeRecord?.academicYearName}
                </div>
              </div>

              <div style={{ border: '1px solid var(--border-color)', borderRadius: 6, padding: 12 }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--brand-primary)', marginBottom: 4 }}>
                  PAYMENT PARTICULARS
                </div>
                <div>
                  <strong>Date / Time (IST):</strong> {primary.paymentDate} {primary.paymentTime}
                </div>
                <div>
                  <strong>Payment Mode:</strong> {methodLabel}
                </div>
                <div>
                  <strong>Reference No:</strong> {primary.referenceNumber || 'N/A'}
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
                padding: '10px 14px',
                fontSize: '0.84rem',
                marginBottom: 14,
              }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '2fr 1fr 1fr 1fr',
                  gap: 10,
                  fontSize: '0.72rem',
                  color: 'var(--text-muted)',
                  fontWeight: 700,
                  paddingBottom: 6,
                  borderBottom: '1px solid var(--border-color)',
                }}
              >
                <span>Fee Head</span>
                <span>Final Fee</span>
                <span>Amount Paid</span>
                <span>Balance Due</span>
              </div>
              {items.map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '2fr 1fr 1fr 1fr',
                    gap: 10,
                    padding: '7px 0',
                    borderBottom: '1px solid rgba(203, 213, 225, 0.5)',
                  }}
                >
                  <strong>{item.feeRecord?.feeCategory}</strong>
                  <span>{formatCurrency(item.feeRecord?.finalFeeAmount)}</span>
                  <strong style={{ color: 'var(--success-text)' }}>{formatCurrency(item.amountPaid)}</strong>
                  <span>{formatCurrency(item.feeRecord?.balanceAmount)}</span>
                </div>
              ))}
              {isMultiTerm && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '2fr 1fr 1fr 1fr',
                    gap: 10,
                    paddingTop: 8,
                    fontWeight: 700,
                    color: 'var(--brand-primary)',
                  }}
                >
                  <span>Total ({items.length} Terms)</span>
                  <span>{formatCurrency(finalSum)}</span>
                  <span style={{ color: 'var(--success-text)' }}>{formatCurrency(paidNowSum)}</span>
                  <span>{formatCurrency(balanceSum)}</span>
                </div>
              )}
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
                {combinedStatus && <PaymentStatusBadge status={combinedStatus} />}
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
