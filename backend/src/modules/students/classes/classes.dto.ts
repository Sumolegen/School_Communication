import { ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';

export class CreateClassDto {
  @IsString()
  @MaxLength(60)
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  displayOrder?: number;
}

export class CreateSectionDto {
  @IsUUID()
  classId!: string;

  @IsOptional()
  @IsUUID()
  academicYearId?: string;

  @IsString()
  @MaxLength(30)
  name!: string;

  @IsOptional()
  @IsUUID()
  classTeacherId?: string;
}

export class UpdateClassDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  displayOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateSectionDto {
  @IsOptional()
  @IsString()
  @MaxLength(30)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  className?: string;

  @IsOptional()
  @IsUUID()
  classTeacherId?: string | null;
}

export class AssignSecretaryToClassDto {
  @IsOptional()
  @IsUUID()
  staffId?: string | null;
}

export class PromoteStudentsDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('4', { each: true })
  studentIds!: string[];

  @IsUUID()
  targetSectionId!: string;
}
