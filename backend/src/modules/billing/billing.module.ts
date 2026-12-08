import { Module } from '@nestjs/common';
import { BillingController } from './controllers/billing.controller';
import { BillingService } from './services/billing.service';
import { PaymentHistoryService } from './services/payment-history.service';

@Module({
  controllers: [BillingController],
  providers: [BillingService, PaymentHistoryService],
  exports: [BillingService, PaymentHistoryService],
})
export class BillingModule {}
