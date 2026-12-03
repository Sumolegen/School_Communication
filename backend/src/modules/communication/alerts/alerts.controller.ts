import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@shared/decorators/current-user.decorator';
import { RequirePermissions } from '@shared/decorators/permissions.decorator';
import { Roles } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { ParseUuidPipe } from '@shared/pipes/parse-uuid.pipe';
import { UpdateAnnouncementDto } from '../announcements/announcements.dto';
import { CreateAlertDto } from './alerts.dto';
import { AlertsService } from './alerts.service';

@Controller('communication/alerts')
export class AlertsController {
  constructor(private readonly alertsService: AlertsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('studentId') studentId?: string,
  ) {
    return this.alertsService.list(user, page, limit, studentId);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN)
  @RequirePermissions('ALERT_PUBLISH')
  @Post()
  create(@Body() dto: CreateAlertDto, @CurrentUser() user: AuthUser) {
    return this.alertsService.create(dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN)
  @RequirePermissions('ALERT_PUBLISH')
  @Patch(':id')
  update(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: UpdateAnnouncementDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.alertsService.update(id, dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN)
  @RequirePermissions('ALERT_PUBLISH')
  @Delete(':id')
  remove(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.alertsService.remove(id, user);
  }
}
