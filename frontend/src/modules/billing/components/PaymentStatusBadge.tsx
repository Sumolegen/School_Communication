import React from 'react';
import { Badge } from '@/components/common/Badge';
import { BillingPaymentStatus } from '../types/billing.types';
import { PAYMENT_STATUS_LABELS } from '../utils/billing.utils';

interface PaymentStatusBadgeProps {
  status: BillingPaymentStatus | string;
}

export const PaymentStatusBadge: React.FC<PaymentStatusBadgeProps> = ({ status }) => {
  const normalized = status.toUpperCase() as BillingPaymentStatus;
  const label = PAYMENT_STATUS_LABELS[normalized] ?? normalized;

  if (normalized === 'PAID') {
    return <Badge variant="success">{label}</Badge>;
  }
  if (normalized === 'PARTIALLY_PAID') {
    return <Badge variant="warning">{label}</Badge>;
  }
  if (normalized === 'OVERPAID') {
    return <Badge variant="danger">{label}</Badge>;
  }
  return <Badge variant="info">{label}</Badge>;
};
