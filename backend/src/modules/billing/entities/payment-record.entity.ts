import { randomBytes } from 'crypto';

export enum BillingPaymentMethodValue {
  CASH = 'CASH',
  UPI = 'UPI',
  BANK_TRANSFER = 'BANK_TRANSFER',
  CHEQUE = 'CHEQUE',
}

export interface PaymentRecordEntity {
  id: string;
  schoolId: string;
  studentId: string;
  feeRecordId: string;
  receiptNumber: string;
  amountPaid: number;
  paymentMethod: BillingPaymentMethodValue | string;
  referenceNumber: string | null;
  remarks: string | null;
  paidAt: Date;
  paymentDate: string;
  paymentTime: string;
  recordedById: string;
  createdAt: Date;
  updatedAt: Date;
}

const IST_TIMEZONE = 'Asia/Kolkata';

export function formatIstDateDdMmYyyy(date: Date | string): string {
  const parsed = typeof date === 'string' ? new Date(date) : date;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(parsed);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}-${get('month')}-${get('year')}`;
}

export function formatIstTime12Hour(date: Date | string): string {
  const parsed = typeof date === 'string' ? new Date(date) : date;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(parsed);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('hour')}:${get('minute')}:${get('second')} ${get('dayPeriod').toUpperCase()}`;
}

export function getIstDateIso(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function getIstDateRangeBounds(
  startDate?: string,
  endDate?: string,
): { start?: Date; end?: Date } {
  return {
    start: startDate ? new Date(`${startDate}T00:00:00.000+05:30`) : undefined,
    end: endDate ? new Date(`${endDate}T23:59:59.999+05:30`) : undefined,
  };
}

export function getIstMonthRangeBounds(monthInput?: string): { monthKey: string; start: Date; end: Date } {
  const todayIso = getIstDateIso();
  const [defaultYear, defaultMonth] = todayIso.split('-').map(Number);

  let year = defaultYear;
  let month = defaultMonth;
  if (monthInput && /^\d{4}-\d{2}$/.test(monthInput)) {
    const [y, m] = monthInput.split('-').map(Number);
    if (m >= 1 && m <= 12) {
      year = y;
      month = m;
    }
  }

  const mm = String(month).padStart(2, '0');
  const lastDay = String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0');

  return {
    monthKey: `${year}-${mm}`,
    start: new Date(`${year}-${mm}-01T00:00:00.000+05:30`),
    end: new Date(`${year}-${mm}-${lastDay}T23:59:59.999+05:30`),
  };
}

export function getIstYearRangeBounds(yearInput?: string): { yearKey: string; start: Date; end: Date } {
  const todayIso = getIstDateIso();
  const defaultYear = todayIso.slice(0, 4);
  const year = yearInput && /^\d{4}$/.test(yearInput) ? yearInput : defaultYear;

  return {
    yearKey: year,
    start: new Date(`${year}-01-01T00:00:00.000+05:30`),
    end: new Date(`${year}-12-31T23:59:59.999+05:30`),
  };
}

export function generateReceiptNumber(now: Date = new Date()): string {
  const yyyymmdd = getIstDateIso(now).replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `RCP-${yyyymmdd}-${suffix}`;
}
