import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { BillingPaymentMethodValue } from '../entities/payment-record.entity';

export class RecordPaymentDto {
  @ApiProperty()
  @IsUUID()
  feeRecordId!: string;

  @ApiProperty({ example: 5000 })
  @IsNumber()
  @Min(0.01)
  amountPaid!: number;

  @ApiProperty({ enum: BillingPaymentMethodValue })
  @IsEnum(BillingPaymentMethodValue)
  paymentMethod!: BillingPaymentMethodValue;

  @ApiPropertyOptional({ example: 'UTR1234567890' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceNumber?: string;

  @ApiPropertyOptional({ example: 'First installment paid by parent at office counter' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}
