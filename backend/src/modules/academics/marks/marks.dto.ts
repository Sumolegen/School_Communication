import { IsArray, IsEnum, IsNumber, IsOptional, IsString, IsUUID, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ExamTermType } from '@shared/enums';

export class StudentMarkEntryDto {
  @IsUUID()
  studentId!: string;

  @IsNumber()
  @Min(0)
  marksObtained!: number;

  @IsOptional()
  @IsString()
  remarks?: string;
}

export class BulkEnterMarksDto {
  @IsUUID()
  assessmentId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StudentMarkEntryDto)
  entries!: StudentMarkEntryDto[];
}

export class StudentSubjectTermMarkDto {
  @IsOptional()
  @IsUUID()
  examTermId?: string;

  @IsEnum(ExamTermType)
  termType!: ExamTermType;

  @IsString()
  termName!: string;

  @IsUUID()
  subjectId!: string;

  @IsNumber()
  @Min(0)
  marksObtained!: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  maxMarks?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  passMarks?: number;

  @IsOptional()
  @IsString()
  remarks?: string;
}

export class SaveStudentMarksMatrixDto {
  @IsUUID()
  studentId!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StudentSubjectTermMarkDto)
  entries!: StudentSubjectTermMarkDto[];
}
