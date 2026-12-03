import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@shared/decorators/current-user.decorator';
import { RequireAnyPermission } from '@shared/decorators/permissions.decorator';
import { Roles } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { ParseUuidPipe } from '@shared/pipes/parse-uuid.pipe';
import { CreateStaffDto, StaffQueryDto, UpdateStaffDto } from './staff.dto';
import { StaffService } from './staff.service';

@Controller('staff')
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  @Get()
  findAll(@Query() query: StaffQueryDto, @CurrentUser() user: AuthUser) {
    return this.staffService.findAll(query, user);
  }

  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.PRINCIPAL,
    RoleCode.SCHOOL_ADMIN,
    RoleCode.VICE_PRINCIPAL,
    RoleCode.SECRETARY,
  )
  @Get('hierarchy')
  getHierarchy(@CurrentUser() user: AuthUser, @Query('schoolId') schoolId?: string) {
    return this.staffService.getHierarchy(user, schoolId);
  }

  @Get(':id')
  findOne(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.staffService.findOne(id, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL)
  @RequireAnyPermission('STAFF_MANAGE', 'TEACHER_MANAGE')
  @Post()
  create(
    @Body() dto: CreateStaffDto,
    @CurrentUser() user: AuthUser,
    @Query('schoolId') schoolId?: string,
  ) {
    return this.staffService.create(dto, user, schoolId);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL)
  @RequireAnyPermission('STAFF_MANAGE', 'TEACHER_MANAGE')
  @Patch(':id')
  update(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: UpdateStaffDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.staffService.update(id, dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL)
  @RequireAnyPermission('STAFF_MANAGE', 'TEACHER_MANAGE')
  @Delete(':id')
  remove(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.staffService.remove(id, user);
  }
}
