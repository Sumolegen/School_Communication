import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { CurrentUser } from '@shared/decorators/current-user.decorator';
import { RequirePermissions } from '@shared/decorators/permissions.decorator';
import { Roles } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { ParseUuidPipe } from '@shared/pipes/parse-uuid.pipe';
import { BulkGradeScaleDto, GradeScaleDto } from './grades.dto';
import { GradesService } from './grades.service';

@Controller('academics/grades')
export class GradesController {
  constructor(private readonly gradesService: GradesService) {}

  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.gradesService.findAll(user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN)
  @RequirePermissions('EXAM_MANAGE')
  @Post()
  upsertOne(@Body() dto: GradeScaleDto, @CurrentUser() user: AuthUser) {
    return this.gradesService.upsertOne(dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN)
  @RequirePermissions('EXAM_MANAGE')
  @Put('bulk')
  replaceBulk(@Body() dto: BulkGradeScaleDto, @CurrentUser() user: AuthUser) {
    return this.gradesService.replaceBulk(dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN)
  @RequirePermissions('EXAM_MANAGE')
  @Delete(':id')
  remove(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.gradesService.remove(id, user);
  }
}
