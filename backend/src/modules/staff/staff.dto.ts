import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import { RoleCode } from '@shared/enums';
import { IsPhoneNumberString } from '@shared/validators/is-phone.validator';

export class CreateStaffDto {
  @IsString()
  fullName!: string;

  @IsPhoneNumberString()
  phone!: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsString()
  employeeCode!: string;

  @IsString()
  designation!: string;

  @IsOptional()
  @IsString()
  qualification?: string;

  @IsOptional()
  @IsEnum(RoleCode)
  roleCode?: RoleCode;

  @IsOptional()
  @IsUUID()
  reportsToId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  assignedClassIds?: string[];

  @IsOptional()
  @IsBoolean()
  isTeacher?: boolean;

  @IsString()
  @IsNotEmpty({ message: 'Login PIN / Password is required.' })
  @Length(4, 32, { message: 'Login PIN / Password must be between 4 and 32 characters.' })
  pinOrPassword!: string;
}

export class UpdateStaffDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsPhoneNumberString()
  phone?: string;

  @IsOptional()
  @IsString()
  employeeCode?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  designation?: string;

  @IsOptional()
  @IsString()
  qualification?: string;

  @IsOptional()
  @IsEnum(RoleCode)
  roleCode?: RoleCode;

  @IsOptional()
  @IsUUID()
  reportsToId?: string | null;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  assignedClassIds?: string[];

  @IsOptional()
  @IsBoolean()
  isTeacher?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @Length(4, 32, { message: 'Login PIN / Password must be between 4 and 32 characters.' })
  newPinOrPassword?: string;
}

export class StaffQueryDto {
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
  @IsBoolean()
  teachersOnly?: boolean;

  @IsOptional()
  @IsEnum(RoleCode)
  roleCode?: RoleCode;

  @IsOptional()
  @IsUUID()
  studentId?: string;

  @IsOptional()
  @IsString()
  schoolId?: string;
}
