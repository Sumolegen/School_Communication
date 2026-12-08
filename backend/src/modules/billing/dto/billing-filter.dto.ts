import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBooleanString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { BillingPaymentStatusValue } from '../entities/fee-record.entity';
import { BillingPaymentMethodValue } from '../entities/payment-record.entity';
import { IsDateOnlyString } from '@shared/validators/is-date-string-only.validator';

export class BillingFilterDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  schoolId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  feeRecordId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  academicYearId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  feeCategory?: string;

  @ApiPropertyOptional({ enum: BillingPaymentStatusValue })
  @IsOptional()
  @IsEnum(BillingPaymentStatusValue)
  paymentStatus?: BillingPaymentStatusValue;

  @ApiPropertyOptional({ enum: BillingPaymentMethodValue })
  @IsOptional()
  @IsEnum(BillingPaymentMethodValue)
  paymentMethod?: BillingPaymentMethodValue;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBooleanString()
  outstandingOnly?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBooleanString()
  isActive?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @IsDateOnlyString()
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsDateOnlyString()
  endDate?: string;

  @ApiPropertyOptional({ enum: ['daily', 'monthly', 'yearly', 'class-wise'] })
  @IsOptional()
  @IsString()
  reportType?: 'daily' | 'monthly' | 'yearly' | 'class-wise';

  @ApiPropertyOptional({ example: '2026-12-08' })
  @IsOptional()
  @IsDateOnlyString()
  date?: string;

  @ApiPropertyOptional({ example: '2026-12' })
  @IsOptional()
  @IsString()
  @MaxLength(7)
  month?: string;

  @ApiPropertyOptional({ example: '2026' })
  @IsOptional()
  @IsString()
  @MaxLength(4)
  year?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 25 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}
