import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { AuthUser } from '@shared/interfaces';
import { buildPaginatedResult, normalizePagination, resolveEffectiveSchoolId } from '@shared/utils';
import { NotificationFeedQueryDto } from './communication-notifications.dto';

@Injectable()
export class CommunicationNotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: NotificationFeedQueryDto, user: AuthUser) {
    const schoolId = user.schoolId ? resolveEffectiveSchoolId(user) : undefined;
    const { page, limit, skip } = normalizePagination(query.page, query.limit);

    const where: Record<string, unknown> = {
      recipientUserId: user.userId,
      ...(schoolId ? { schoolId } : {}),
      ...(query.unreadOnly ? { isRead: false } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
    };

    const [items, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({
        where: { recipientUserId: user.userId, ...(schoolId ? { schoolId } : {}), isRead: false },
      }),
    ]);

    return {
      ...buildPaginatedResult(items, total, page, limit),
      unreadCount,
    };
  }

  async getUnreadCount(user: AuthUser) {
    const count = await this.prisma.notification.count({
      where: {
        recipientUserId: user.userId,
        ...(user.schoolId ? { schoolId: user.schoolId } : {}),
        isRead: false,
      },
    });
    return { unreadCount: count };
  }

  async markRead(id: string, user: AuthUser) {
    const now = new Date();
    const result = await this.prisma.notification.updateMany({
      where: { id, recipientUserId: user.userId },
      data: { isRead: true, readAt: now },
    });
    if (result.count === 0) throw new NotFoundException('Notification not found.');

    return { id, isRead: true, readAt: now };
  }

  async markAllRead(user: AuthUser) {
    const result = await this.prisma.notification.updateMany({
      where: { recipientUserId: user.userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updated: result.count };
  }
}
