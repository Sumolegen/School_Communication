import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { NotificationCategory, PriorityLevel, RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { buildPaginatedResult, normalizePagination, resolveEffectiveSchoolId } from '@shared/utils';
import {
  NotificationFeedQueryDto,
  ReplyTeacherQueryDto,
  SendTeacherQueryDto,
} from './communication-notifications.dto';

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

  async sendTeacherQuery(dto: SendTeacherQueryDto, user: AuthUser) {
    if (user.role !== RoleCode.TEACHER) {
      throw new ForbiddenException('Only teachers can send queries to school administration here.');
    }
    const schoolId = resolveEffectiveSchoolId(user);
    const trimmedSubject = dto.subject.trim();
    const trimmedMessage = dto.message.trim();
    if (!trimmedSubject || !trimmedMessage) {
      throw new BadRequestException('Subject and question message cannot be empty.');
    }

    const target = dto.target ?? 'ADMIN';
    const targetRoleCodes: RoleCode[] =
      target === 'VICE_PRINCIPAL'
        ? [RoleCode.VICE_PRINCIPAL]
        : target === 'ALL_ADMIN'
          ? [RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL]
          : [RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN];

    const recipients = await this.prisma.user.findMany({
      where: {
        schoolId,
        isActive: true,
        isPreRegistered: true,
        role: { code: { in: targetRoleCodes } },
      },
      select: {
        id: true,
        fullName: true,
        role: { select: { code: true } },
      },
    });

    if (recipients.length === 0) {
      throw new BadRequestException(
        target === 'VICE_PRINCIPAL'
          ? 'No active Vice Principal account was found in your school.'
          : 'No active Principal or School Admin account was found in your school.',
      );
    }

    const title = /^teacher query:/i.test(trimmedSubject)
      ? trimmedSubject
      : `Teacher Query: ${trimmedSubject}`;
    const body = `From: ${user.fullName} (Teacher • ${user.phone})\n\n${trimmedMessage}`;
    const priority = dto.priority ?? PriorityLevel.NORMAL;

    const result = await this.prisma.notification.createMany({
      data: recipients.map((r) => ({
        schoolId,
        recipientUserId: r.id,
        title,
        body,
        category: NotificationCategory.MESSAGE,
        priority,
        referenceType: 'TEACHER_QUERY',
        referenceId: user.userId,
      })),
    });

    return {
      sentCount: result.count,
      title,
      recipients: recipients.map((r) => ({
        id: r.id,
        fullName: r.fullName,
        role: r.role.code,
      })),
    };
  }

  async listSentTeacherQueries(user: AuthUser) {
    if (user.role !== RoleCode.TEACHER) {
      throw new ForbiddenException('Only teachers can view their sent queries.');
    }
    const schoolId = resolveEffectiveSchoolId(user);
    const rows = await this.prisma.notification.findMany({
      where: {
        schoolId,
        referenceType: 'TEACHER_QUERY',
        referenceId: user.userId,
      },
      include: {
        recipientUser: {
          select: {
            id: true,
            fullName: true,
            role: { select: { code: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });

    const grouped = new Map<
      string,
      {
        id: string;
        title: string;
        body: string;
        priority: string;
        createdAt: Date;
        isRead: boolean;
        recipients: Array<{ id: string; fullName: string; role: string; isRead: boolean }>;
      }
    >();

    for (const row of rows) {
      const bucketKey = `${row.title}::${row.body}::${Math.floor(row.createdAt.getTime() / 2000)}`;
      const existing = grouped.get(bucketKey);
      const recipientInfo = {
        id: row.recipientUser.id,
        fullName: row.recipientUser.fullName,
        role: row.recipientUser.role.name,
        isRead: row.isRead,
      };
      if (!existing) {
        grouped.set(bucketKey, {
          id: row.id,
          title: row.title,
          body: row.body,
          priority: row.priority,
          createdAt: row.createdAt,
          isRead: row.isRead,
          recipients: [recipientInfo],
        });
      } else {
        existing.isRead = existing.isRead || row.isRead;
        existing.recipients.push(recipientInfo);
      }
    }

    return Array.from(grouped.values());
  }

  async replyToTeacherQuery(notificationId: string, dto: ReplyTeacherQueryDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const trimmedReply = dto.reply.trim();
    if (!trimmedReply) {
      throw new BadRequestException('Reply message cannot be empty.');
    }

    const original = await this.prisma.notification.findFirst({
      where: { id: notificationId, recipientUserId: user.userId, schoolId },
    });
    if (!original) {
      throw new NotFoundException('Notification not found.');
    }
    if (original.referenceType !== 'TEACHER_QUERY' || !original.referenceId) {
      throw new BadRequestException('Replies can only be sent for Teacher Query notifications.');
    }

    const teacherUser = await this.prisma.user.findFirst({
      where: { id: original.referenceId, schoolId, isActive: true },
      select: { id: true, fullName: true },
    });
    if (!teacherUser) {
      throw new NotFoundException('Target teacher account is no longer active.');
    }

    const replyTitle = `Admin Reply: ${original.title.replace(/^Teacher Query:\s*/i, '')}`;
    const senderLabel = user.role === RoleCode.VICE_PRINCIPAL ? 'Vice Principal' : 'School Admin / Principal';
    const replyBody = `From: ${user.fullName} (${senderLabel})\n\n${trimmedReply}`;

    const [, replyNotification] = await Promise.all([
      original.isRead
        ? Promise.resolve(original)
        : this.prisma.notification.update({
            where: { id: original.id },
            data: { isRead: true, readAt: new Date() },
          }),
      this.prisma.notification.create({
        data: {
          schoolId,
          recipientUserId: teacherUser.id,
          title: replyTitle,
          body: replyBody,
          category: NotificationCategory.MESSAGE,
          priority: PriorityLevel.NORMAL,
          referenceType: 'ADMIN_QUERY_REPLY',
          referenceId: user.userId,
        },
      }),
    ]);

    return {
      repliedTo: teacherUser.fullName,
      notificationId: replyNotification.id,
    };
  }
}
