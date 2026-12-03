import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@shared/decorators/current-user.decorator';
import { RequirePermissions } from '@shared/decorators/permissions.decorator';
import { Roles } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { ParseUuidPipe } from '@shared/pipes/parse-uuid.pipe';
import { AnnouncementsQueryDto, CreateAnnouncementDto, UpdateAnnouncementDto } from './announcements.dto';
import { AnnouncementsService } from './announcements.service';

@Controller('announcements')
export class AnnouncementsController {
  constructor(private readonly announcementsService: AnnouncementsService) { }

  @Get()
  list(@Query() query: AnnouncementsQueryDto, @CurrentUser() user: AuthUser) {
    return this.announcementsService.list(query, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL)
  @RequirePermissions('ANNOUNCEMENT_PUBLISH')
  @Post()
  create(@Body() dto: CreateAnnouncementDto, @CurrentUser() user: AuthUser) {
    return this.announcementsService.create(dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL)
  @RequirePermissions('ANNOUNCEMENT_PUBLISH')
  @Patch(':id')
  update(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: UpdateAnnouncementDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.announcementsService.update(id, dto, user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL)
  @RequirePermissions('ANNOUNCEMENT_PUBLISH')
  @Delete(':id')
  remove(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.announcementsService.remove(id, user);
  }

  @Post(':id/read')
  markAsRead(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.announcementsService.markAsRead(id, user);
  }
}
