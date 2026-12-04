import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PriorityLevel } from '@shared/enums';

export class NotificationFeedQueryDto {
  @IsOptional()
  @IsBoolean()
  unreadOnly?: boolean;

  @IsOptional()
  @IsEnum(PriorityLevel)
  priority?: PriorityLevel;

  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class SendTeacherQueryDto {
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  subject!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  message!: string;

  @IsOptional()
  @IsEnum(PriorityLevel)
  priority?: PriorityLevel;

  @IsOptional()
  @IsIn(['ADMIN', 'VICE_PRINCIPAL', 'ALL_ADMIN'])
  target?: 'ADMIN' | 'VICE_PRINCIPAL' | 'ALL_ADMIN';
}

export class ReplyTeacherQueryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  reply!: string;
}
