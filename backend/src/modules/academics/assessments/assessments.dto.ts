import { IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { IsDateOnlyString } from '@shared/validators/is-date-string-only.validator';

export class CreateAssessmentDto {
  @IsUUID()
  examTermId!: string;

  @IsUUID()
  sectionId!: string;

  @IsUUID()
  subjectId!: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsNumber()
  @Min(1)
  maxMarks!: number;

  @IsNumber()
  @Min(0)
  passMarks!: number;

  @IsDateOnlyString()
  examDate!: string;
}

export class AssessmentsQueryDto {
  @IsOptional()
  @IsUUID()
  examTermId?: string;

  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @IsOptional()
  @IsUUID()
  subjectId?: string;
}

export class UpdateAssessmentDto {
  @IsOptional()
  @IsUUID()
  examTermId?: string;

  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  maxMarks?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  passMarks?: number;

  @IsOptional()
  @IsDateOnlyString()
  examDate?: string;
}
