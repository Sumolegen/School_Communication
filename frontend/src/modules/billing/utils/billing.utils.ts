import { BillingPaymentStatus, PaymentMethod } from '../types/billing.types';

const IST_TIMEZONE = 'Asia/Kolkata';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank Transfer',
  CHEQUE: 'Cheque',
};

export const PAYMENT_STATUS_LABELS: Record<BillingPaymentStatus, string> = {
  PENDING: 'PENDING',
  PARTIALLY_PAID: 'PARTIALLY PAID',
  PAID: 'PAID',
  OVERPAID: 'OVERPAID',
};

export const FEE_STRUCTURE_TERMS = ['Term - I', 'Term - II', 'Term - III'] as const;

export const COMMON_FEE_CATEGORIES: string[] = [...FEE_STRUCTURE_TERMS];

export function formatCurrency(amount?: number | null): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(num);
}

/**
 * Displays date in Indian Standard Time (Asia/Kolkata) in DD-MM-YYYY format.
 */
export function formatIstDate(value?: string | Date | null, storedDate?: string | null): string {
  if (storedDate && /^\d{2}-\d{2}-\d{4}$/.test(storedDate)) {
    return storedDate;
  }
  if (!value) return '—';
  const parsed = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(parsed.getTime())) return String(value);

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(parsed);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}-${get('month')}-${get('year')}`;
}

/**
 * Displays time in Indian Standard Time (Asia/Kolkata) in 12-hour AM/PM format.
 */
export function formatIstTime(value?: string | Date | null, storedTime?: string | null): string {
  if (storedTime && /(AM|PM)$/i.test(storedTime)) {
    return storedTime.toUpperCase();
  }
  if (!value) return '—';
  const parsed = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(parsed.getTime())) return String(value);

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(parsed);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('hour')}:${get('minute')}:${get('second')} ${get('dayPeriod').toUpperCase()}`;
}

export function formatIstDateTime(
  value?: string | Date | null,
  storedDate?: string | null,
  storedTime?: string | null,
): string {
  const dateStr = formatIstDate(value, storedDate);
  const timeStr = formatIstTime(value, storedTime);
  if (dateStr === '—' && timeStr === '—') return '—';
  if (timeStr === '—') return dateStr;
  return `${dateStr}, ${timeStr}`;
}

export function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/**
 * Accepts only valid numeric digits with up to 2 decimal places (blocks e, +, -, letters).
 */
export function isValidDecimalInput(raw: string): boolean {
  return /^\d*(\.\d{0,2})?$/.test(raw);
}

/**
 * Parses a strictly valid non-negative decimal amount string; returns null if blank or malformed.
 */
export function parseStrictAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? roundMoney(num) : null;
}

export function computeFinalFeePreview(totalFeeAmount: number, discountAmount: number): number {
  const total = Number.isFinite(totalFeeAmount) ? Math.max(0, totalFeeAmount) : 0;
  const discount = Number.isFinite(discountAmount) ? Math.max(0, Math.min(total, discountAmount)) : 0;
  return roundMoney(total - discount);
}

export function todayIstIsoDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function currentIstMonthKey(): string {
  return todayIstIsoDate().slice(0, 7);
}

export function currentIstYearKey(): string {
  return todayIstIsoDate().slice(0, 4);
}
