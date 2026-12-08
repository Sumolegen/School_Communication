import React from 'react';
import { AlertCircle, CheckCircle2, IndianRupee, Wallet } from 'lucide-react';
import { StatCard } from '@/components/cards/StatCard';
import { formatCurrency } from '../utils/billing.utils';

interface BillingSummaryProps {
  totalFinalFees: number;
  totalCollected: number;
  totalPendingBalance: number;
  todayCollected?: number;
  monthCollected?: number;
  overpaidAmount?: number;
  collectionRatePercent?: number;
  totalRecords?: number;
  paymentCount?: number;
}

export const BillingSummary: React.FC<BillingSummaryProps> = ({
  totalFinalFees,
  totalCollected,
  totalPendingBalance,
  todayCollected,
  monthCollected,
  overpaidAmount = 0,
  collectionRatePercent,
  totalRecords,
  paymentCount,
}) => (
  <div className="grid-4" style={{ marginBottom: 20 }}>
    <StatCard
      label="Net Billed Fees"
      value={formatCurrency(totalFinalFees)}
      subtext={totalRecords !== undefined ? `${totalRecords} fee record(s)` : undefined}
      icon={<Wallet size={20} />}
    />
    <StatCard
      label="Total Collected"
      value={formatCurrency(totalCollected)}
      accent
      subtext={
        collectionRatePercent !== undefined
          ? `${collectionRatePercent}% collected${paymentCount !== undefined ? ` (${paymentCount} receipts)` : ''}`
          : undefined
      }
      icon={<CheckCircle2 size={20} />}
    />
    <StatCard
      label="Outstanding Balance"
      value={formatCurrency(totalPendingBalance)}
      subtext={overpaidAmount > 0 ? `Overpaid adjustment due: ${formatCurrency(overpaidAmount)}` : 'Unpaid fee balance'}
      icon={<AlertCircle size={20} />}
    />
    <StatCard
      label={todayCollected !== undefined ? "Today's Collection (IST)" : 'Billing Summary'}
      value={formatCurrency(todayCollected ?? totalCollected)}
      subtext={monthCollected !== undefined ? `This month: ${formatCurrency(monthCollected)}` : undefined}
      icon={<IndianRupee size={20} />}
    />
  </div>
);
