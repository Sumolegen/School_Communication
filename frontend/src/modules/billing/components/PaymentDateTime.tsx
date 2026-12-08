import React from 'react';
import { Clock } from 'lucide-react';
import { formatIstDate, formatIstTime } from '../utils/billing.utils';

interface PaymentDateTimeProps {
  timestamp?: string | Date | null;
  storedDate?: string | null;
  storedTime?: string | null;
  inline?: boolean;
  showZoneLabel?: boolean;
}

export const PaymentDateTime: React.FC<PaymentDateTimeProps> = ({
  timestamp,
  storedDate,
  storedTime,
  inline = false,
  showZoneLabel = false,
}) => {
  const dateText = formatIstDate(timestamp, storedDate);
  const timeText = formatIstTime(timestamp, storedTime);

  if (inline) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
        <Clock size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        <span>
          {dateText} • {timeText}
          {showZoneLabel ? ' (IST)' : ''}
        </span>
      </span>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, lineHeight: 1.3 }}>
      <span style={{ fontWeight: 600, fontSize: '0.86rem', color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
        {dateText}
      </span>
      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
        {timeText}
        {showZoneLabel ? ' (IST)' : ''}
      </span>
    </div>
  );
};
