import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { AllowCrossTenant } from '@shared/decorators/school-scoped.decorator';
import { CurrentUser } from '@shared/decorators/current-user.decorator';
import { Roles } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { ParseUuidPipe } from '@shared/pipes/parse-uuid.pipe';
import {
  NotificationFeedQueryDto,
  ReplyTeacherQueryDto,
  SendTeacherQueryDto,
} from './communication-notifications.dto';
import { CommunicationNotificationsService } from './communication-notifications.service';

@Controller('communication/notifications')
export class CommunicationNotificationsController {
  constructor(private readonly service: CommunicationNotificationsService) {}

  @AllowCrossTenant()
  @Get()
  list(@Query() query: NotificationFeedQueryDto, @CurrentUser() user: AuthUser) {
    return this.service.list(query, user);
  }

  @AllowCrossTenant()
  @Get('unread-count')
  unreadCount(@CurrentUser() user: AuthUser) {
    return this.service.getUnreadCount(user);
  }

  @Roles(RoleCode.TEACHER)
  @Get('teacher-queries/sent')
  listSentTeacherQueries(@CurrentUser() user: AuthUser) {
    return this.service.listSentTeacherQueries(user);
  }

  @Roles(RoleCode.TEACHER)
  @Post('teacher-queries')
  sendTeacherQuery(@Body() dto: SendTeacherQueryDto, @CurrentUser() user: AuthUser) {
    return this.service.sendTeacherQuery(dto, user);
  }

  @AllowCrossTenant()
  @Post('read-all')
  markAllRead(@CurrentUser() user: AuthUser) {
    return this.service.markAllRead(user);
  }

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL)
  @Post(':id/reply')
  replyToTeacherQuery(
    @Param('id', ParseUuidPipe) id: string,
    @Body() dto: ReplyTeacherQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.replyToTeacherQuery(id, dto, user);
  }

  @AllowCrossTenant()
  @Post(':id/read')
  markRead(@Param('id', ParseUuidPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.markRead(id, user);
  }
}
