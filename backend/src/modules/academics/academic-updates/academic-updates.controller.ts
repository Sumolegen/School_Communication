import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@shared/decorators/current-user.decorator';
import { RequirePermissions } from '@shared/decorators/permissions.decorator';
import { Roles } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { ParseUuidPipe } from '@shared/pipes/parse-uuid.pipe';
import { CreateAcademicUpdateDto, UpdateAcademicUpdateDto } from './academic-updates.dto';
import { AcademicUpdatesService } from './academic-updates.service';

@Controller('academics/academic-updates')
export class AcademicUpdatesController {
  constructor(private readonly service: AcademicUpdatesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('studentId') studentId?: string) {
    return this.service.list(user, studentId);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL, RoleCode.TEACHER)
  @RequirePermissions('MARKS_ENTER')
  @Post()
  create(@Body() dto: CreateAcademicUpdateDto, @CurrentUser() user: AuthUser) {
    return this.service.create(dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL, RoleCode.TEACHER)
  @RequirePermissions('MARKS_ENTER')
  @Patch(':id')
  update(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: UpdateAcademicUpdateDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.update(id, dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL, RoleCode.TEACHER)
  @RequirePermissions('MARKS_ENTER')
  @Delete(':id')
  remove(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.remove(id, user);
  }
}
