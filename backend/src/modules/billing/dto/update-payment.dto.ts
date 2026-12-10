import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { BillingPaymentMethodValue } from '../entities/payment-record.entity';

export class UpdatePaymentDto {
  @ApiPropertyOptional({ example: 4500 })
  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Updated amount paid cannot be negative.' })
  amountPaid?: number;

  @ApiPropertyOptional({ enum: BillingPaymentMethodValue })
  @IsOptional()
  @IsEnum(BillingPaymentMethodValue)
  paymentMethod?: BillingPaymentMethodValue;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceNumber?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string | null;

  @ApiProperty({ example: 'Correction for duplicate bank entry / overpaid adjustment' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
