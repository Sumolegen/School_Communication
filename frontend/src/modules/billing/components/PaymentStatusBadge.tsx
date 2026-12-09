import React from 'react';
import { Badge } from '@/components/common/Badge';
import { BillingPaymentStatus } from '../types/billing.types';

interface PaymentStatusBadgeProps {
  status: BillingPaymentStatus | string;
}

export const PaymentStatusBadge: React.FC<PaymentStatusBadgeProps> = ({ status }) => {
  const normalized = status.toUpperCase();
  const isPaid = normalized === 'PAID' || normalized === 'OVERPAID';

  return isPaid ? <Badge variant="success">PAID</Badge> : <Badge variant="info">PENDING</Badge>;
};
