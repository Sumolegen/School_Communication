import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { IsDateOnlyString } from '@shared/validators/is-date-string-only.validator';

export class CreateFeeRecordDto {
  @ApiProperty()
  @IsUUID()
  studentId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  feeStructureId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  academicYearId?: string;

  @ApiProperty({ example: 'Tuition Fee' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  feeCategory!: string;

  @ApiProperty({ example: 15000 })
  @IsNumber()
  @Min(0.01, { message: 'Total fee amount must be greater than zero.' })
  totalFeeAmount!: number;

  @ApiPropertyOptional({ example: 1000, default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  discountAmount?: number;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsDateOnlyString()
  dueDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

export class CreateFeeStructureDto {
  @ApiProperty()
  @IsUUID()
  classId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  academicYearId?: string;

  @ApiProperty({ example: 'Tuition Fee' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  feeCategory!: string;

  @ApiProperty({ example: 18000 })
  @IsNumber()
  @Min(0)
  amount!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsDateOnlyString()
  dueDate?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  applyToExistingStudents?: boolean;
}

export class GenerateFeeRecordsDto {
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  overwriteExisting?: boolean;
}
