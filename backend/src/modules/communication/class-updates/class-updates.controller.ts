import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@shared/decorators/current-user.decorator';
import { RequirePermissions } from '@shared/decorators/permissions.decorator';
import { Roles } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { ParseUuidPipe } from '@shared/pipes/parse-uuid.pipe';
import { ClassUpdatesQueryDto, CreateClassUpdateDto, UpdateClassUpdateDto } from './class-updates.dto';
import { ClassUpdatesService } from './class-updates.service';

@Controller('communication/class-updates')
export class ClassUpdatesController {
  constructor(private readonly classUpdatesService: ClassUpdatesService) {}

  @Get()
  list(@Query() query: ClassUpdatesQueryDto, @CurrentUser() user: AuthUser) {
    return this.classUpdatesService.list(query, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL, RoleCode.TEACHER)
  @RequirePermissions('CLASS_UPDATE_PUBLISH')
  @Post()
  create(@Body() dto: CreateClassUpdateDto, @CurrentUser() user: AuthUser) {
    return this.classUpdatesService.create(dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL, RoleCode.TEACHER)
  @RequirePermissions('CLASS_UPDATE_PUBLISH')
  @Patch(':id')
  update(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: UpdateClassUpdateDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.classUpdatesService.update(id, dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL, RoleCode.TEACHER)
  @RequirePermissions('CLASS_UPDATE_PUBLISH')
  @Delete(':id')
  remove(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.classUpdatesService.remove(id, user);
  }
}
