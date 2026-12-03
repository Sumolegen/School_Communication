import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { RelationshipType } from '@shared/enums';
import { IsPhoneNumberString } from '@shared/validators/is-phone.validator';

export class ParentsQueryDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsUUID()
  classId?: string;

  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @IsOptional()
  @IsBoolean()
  includeInactive?: boolean;

  @IsOptional()
  @IsString()
  schoolId?: string;
}

export class CreateParentDto {
  @IsString()
  fullName!: string;

  @IsPhoneNumberString()
  phone!: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  pinOrPassword?: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('4', { each: true })
  studentIds!: string[];

  @IsOptional()
  @IsEnum(RelationshipType)
  relationship?: RelationshipType;
}

export class UpdateParentDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsPhoneNumberString()
  phone?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  newPinOrPassword?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  addStudentIds?: string[];

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  removeStudentIds?: string[];

  @IsOptional()
  @IsEnum(RelationshipType)
  relationship?: RelationshipType;
}
