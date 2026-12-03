import { ForbiddenException, Injectable } from '@nestjs/common';
import { AnnouncementKind, PriorityLevel, RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { UpdateAnnouncementDto } from '../announcements/announcements.dto';
import { AnnouncementsService } from '../announcements/announcements.service';
import { CreateAlertDto } from './alerts.dto';

@Injectable()
export class AlertsService {
  constructor(private readonly announcementsService: AnnouncementsService) {}

  private assertAdminRole(user: AuthUser): void {
    if (
      user.role !== RoleCode.PRINCIPAL &&
      user.role !== RoleCode.SCHOOL_ADMIN &&
      user.role !== RoleCode.SUPER_ADMIN
    ) {
      throw new ForbiddenException('Only administrators are allowed to manage school alerts.');
    }
  }

  list(user: AuthUser, page?: number, limit?: number, studentId?: string) {
    return this.announcementsService.list(
      { kind: AnnouncementKind.ALERT, page, limit, studentId },
      user,
    );
  }

  create(dto: CreateAlertDto, user: AuthUser) {
    this.assertAdminRole(user);
    return this.announcementsService.create(
      {
        ...dto,
        kind: AnnouncementKind.ALERT,
        priority: dto.priority ?? PriorityLevel.URGENT,
      },
      user,
    );
  }

  update(id: string, dto: UpdateAnnouncementDto, user: AuthUser) {
    this.assertAdminRole(user);
    return this.announcementsService.update(id, dto, user);
  }

  remove(id: string, user: AuthUser) {
    this.assertAdminRole(user);
    return this.announcementsService.remove(id, user);
  }
}
