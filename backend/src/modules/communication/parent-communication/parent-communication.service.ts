import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { CoreNotificationsService } from '@core/notifications/notifications.service';
import { NotificationCategory, PriorityLevel, RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { assertStudentAccess, isFullSchoolAdmin, resolveEffectiveSchoolId } from '@shared/utils';
import { SendMessageDto, UpdateMessageDto } from './parent-communication.dto';

@Injectable()
export class ParentCommunicationService {
  private readonly logger = new Logger(ParentCommunicationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: CoreNotificationsService,
  ) {}

  async listThreads(user: AuthUser, studentId?: string) {
    const schoolId = resolveEffectiveSchoolId(user);
    const where: Record<string, unknown> = { schoolId, student: { isActive: true } };

    if (user.role === RoleCode.PARENT) {
      where.parentUserId = user.userId;
      if (studentId) {
        await assertStudentAccess(this.prisma, user, studentId);
        where.studentId = studentId;
      } else {
        where.studentId = { in: user.linkedStudentIds.length ? user.linkedStudentIds : ['__none__'] };
      }
    } else if (
      user.role === RoleCode.TEACHER ||
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.SECRETARY
    ) {
      where.teacherUserId = user.userId;
      where.student = {
        isActive: true,
        sectionId: { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] },
      };
    } else if (user.role === RoleCode.STUDENT) {
      where.studentId = user.studentId ?? '__none__';
    }

    const threads = await this.prisma.messageThread.findMany({
      where,
      orderBy: { lastMessageAt: 'desc' },
      include: {
        student: {
          select: {
            id: true,
            fullName: true,
            admissionNo: true,
            section: { include: { schoolClass: true } },
          },
        },
        // Never expose phone numbers in thread responses to protect teacher privacy
        parentUser: { select: { id: true, fullName: true } },
        teacherUser: { select: { id: true, fullName: true } },
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: {
            attachmentFile: { select: { id: true, originalName: true, publicUrl: true } },
          },
        },
      },
    });

    const unreadCounts = await this.prisma.message.groupBy({
      by: ['threadId'],
      where: {
        schoolId,
        receiverUserId: user.userId,
        isRead: false,
      },
      _count: { id: true },
    });
    const unreadMap = new Map(unreadCounts.map((u) => [u.threadId, u._count.id]));

    return threads.map((t) => ({
      ...t,
      lastMessage: t.messages[0] ?? null,
      unreadCount: unreadMap.get(t.id) ?? 0,
    }));
  }

  async getMessages(threadId: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const thread = await this.prisma.messageThread.findFirst({
      where: { id: threadId, schoolId },
      include: {
        student: { select: { id: true, fullName: true, admissionNo: true, sectionId: true, isActive: true } },
        parentUser: { select: { id: true, fullName: true } },
        teacherUser: { select: { id: true, fullName: true } },
      },
    });
    if (!thread || thread.student.isActive === false) {
      throw new NotFoundException('Message thread not found.');
    }

    const isParticipant = thread.parentUserId === user.userId || thread.teacherUserId === user.userId;
    if (!isParticipant && !isFullSchoolAdmin(user)) {
      throw new ForbiddenException('You are not a participant in this conversation thread.');
    }
    if (user.role === RoleCode.PARENT && !user.linkedStudentIds.includes(thread.studentId)) {
      throw new ForbiddenException('You are no longer linked to this student.');
    }
    if (
      (user.role === RoleCode.TEACHER ||
        user.role === RoleCode.VICE_PRINCIPAL ||
        user.role === RoleCode.SECRETARY) &&
      !user.assignedSectionIds.includes(thread.student.sectionId)
    ) {
      throw new ForbiddenException('You are no longer assigned to this student’s class.');
    }

    const messages = await this.prisma.message.findMany({
      where: { threadId: thread.id, schoolId },
      orderBy: { createdAt: 'asc' },
      include: {
        senderUser: { select: { id: true, fullName: true, role: { select: { code: true } } } },
        attachmentFile: { select: { id: true, originalName: true, mimeType: true, publicUrl: true } },
      },
    });

    return { thread, messages };
  }

  async markThreadRead(threadId: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const result = await this.prisma.message.updateMany({
      where: {
        schoolId,
        threadId,
        receiverUserId: user.userId,
        isRead: false,
      },
      data: { isRead: true, readAt: new Date() },
    });
    return { updated: result.count };
  }

  async getAvailableContacts(user: AuthUser, studentId?: string) {
    const schoolId = resolveEffectiveSchoolId(user);

    if (user.role === RoleCode.PARENT) {
      const targetStudentId = studentId ?? user.linkedStudentIds[0];
      if (!targetStudentId) return [];
      const student = await assertStudentAccess(this.prisma, user, targetStudentId);

      const [teachers, section] = await Promise.all([
        this.prisma.staffProfile.findMany({
          where: { schoolId, isActive: true, isTeacher: true },
          include: {
            user: { select: { id: true, fullName: true } },
            staffAssignments: {
              where: { sectionId: student.sectionId },
              include: { subject: { select: { id: true, name: true } } },
            },
          },
        }),
        this.prisma.section.findUnique({
          where: { id: student.sectionId },
          include: {
            classTeacher: {
              include: { user: { select: { id: true, fullName: true } } },
            },
          },
        }),
      ]);

      const teacherMap = new Map<string, { userId: string; fullName: string; designation: string; subjects: string[] }>();
      for (const t of teachers) {
        if (t.staffAssignments.length === 0) continue;
        const key = t.user.id;
        const entry = teacherMap.get(key) ?? {
          userId: t.user.id,
          fullName: t.user.fullName,
          designation: t.designation,
          subjects: [],
        };
        for (const assign of t.staffAssignments) {
          if (assign.subject && !entry.subjects.includes(assign.subject.name)) {
            entry.subjects.push(assign.subject.name);
          } else if (assign.isClassTeacher && !entry.subjects.includes('Class Teacher')) {
            entry.subjects.push('Class Teacher');
          }
        }
        teacherMap.set(key, entry);
      }
      if (section?.classTeacher?.isActive) {
        const ct = section.classTeacher;
        const key = ct.user.id;
        if (!teacherMap.has(key)) {
          teacherMap.set(key, {
            userId: ct.user.id,
            fullName: ct.user.fullName,
            designation: ct.designation,
            subjects: ['Class Teacher'],
          });
        }
      }
      return Array.from(teacherMap.values());
    }

    if (
      user.role === RoleCode.TEACHER ||
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.SECRETARY ||
      isFullSchoolAdmin(user)
    ) {
      const sectionIds = isFullSchoolAdmin(user)
        ? undefined
        : user.assignedSectionIds.length
          ? user.assignedSectionIds
          : ['__none__'];

      const students = await this.prisma.studentProfile.findMany({
        where: {
          schoolId,
          isActive: true,
          ...(sectionIds ? { sectionId: { in: sectionIds } } : {}),
        },
        include: {
          section: { include: { schoolClass: true } },
          parentLinks: {
            orderBy: [{ isPrimary: 'desc' }, { updatedAt: 'desc' }],
            include: {
              parentUser: { select: { id: true, fullName: true, phone: true } },
            },
          },
        },
        orderBy: { fullName: 'asc' },
      });

      return students.flatMap((stu) => {
        if (stu.parentLinks.length === 0) return [];
        const activeLink =
          (stu.guardianPhone
            ? stu.parentLinks.find((l) => l.parentUser.phone === stu.guardianPhone)
            : undefined) ?? stu.parentLinks[0];
        return [
          {
            studentId: stu.id,
            studentName: stu.fullName,
            className: `${stu.section.schoolClass.name} - ${stu.section.name}`,
            userId: activeLink.parentUser.id,
            fullName: activeLink.parentUser.fullName,
            relationship: activeLink.relationship,
          },
        ];
      });
    }

    return [];
  }

  private async assertMessagingAllowed(schoolId: string, user: AuthUser) {
    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) throw new NotFoundException('School not found.');

    if (user.role === RoleCode.STUDENT) {
      throw new ForbiddenException('Direct parent-teacher messaging is restricted to parents and teachers.');
    }

    if (user.role === RoleCode.PARENT) {
      if (school.messagingBroadcastOnly) {
        throw new ForbiddenException('School is currently configured for one-way broadcast messaging only.');
      }
      if (school.messagingStartHour !== null && school.messagingEndHour !== null) {
        const currentHour = new Date().getHours();
        if (currentHour < school.messagingStartHour || currentHour >= school.messagingEndHour) {
          throw new ForbiddenException(
            `Parent messaging is allowed only between ${school.messagingStartHour}:00 and ${school.messagingEndHour}:00.`,
          );
        }
      }
    }
  }

  async sendMessage(dto: SendMessageDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    await this.assertMessagingAllowed(schoolId, user);

    const trimmedBody = dto.body.trim();
    if (!trimmedBody) {
      throw new BadRequestException('Message body cannot be empty.');
    }

    let thread = dto.threadId
      ? await this.prisma.messageThread.findFirst({
          where: { id: dto.threadId, schoolId },
          include: {
            student: { select: { id: true, schoolId: true, sectionId: true, isActive: true } },
          },
        })
      : null;

    if (!thread) {
      if (!dto.studentId || !dto.receiverUserId) {
        throw new BadRequestException('Provide either threadId, or both studentId and receiverUserId.');
      }
      const student = await assertStudentAccess(this.prisma, user, dto.studentId);

      let parentUserId: string;
      let teacherUserId: string;

      if (user.role === RoleCode.PARENT) {
        parentUserId = user.userId;
        teacherUserId = dto.receiverUserId;
        const [teacherStaff, classTeacher] = await Promise.all([
          this.prisma.staffProfile.findFirst({
            where: { schoolId, isActive: true, userId: teacherUserId },
            include: {
              staffAssignments: { select: { sectionId: true } },
            },
          }),
          this.prisma.section.findFirst({
            where: { id: student.sectionId, classTeacher: { userId: teacherUserId, isActive: true } },
            select: { id: true },
          }),
        ]);
        const isAssignedToSection =
          Boolean(classTeacher) ||
          Boolean(teacherStaff?.staffAssignments.some((a) => a.sectionId === student.sectionId));
        if (!isAssignedToSection) {
          throw new ForbiddenException('Parents may only message teachers assigned to their child’s class.');
        }
      } else {
        teacherUserId = user.userId;
        parentUserId = dto.receiverUserId;
        const link = await this.prisma.parentStudentLink.findUnique({
          where: { parentUserId_studentId: { parentUserId, studentId: student.id } },
        });
        if (!link) {
          throw new ForbiddenException('Selected recipient is not a linked parent of this student.');
        }
      }

      const upsertedThread = await this.prisma.messageThread.upsert({
        where: {
          schoolId_studentId_parentUserId_teacherUserId: {
            schoolId,
            studentId: student.id,
            parentUserId,
            teacherUserId,
          },
        },
        update: {},
        create: {
          schoolId,
          studentId: student.id,
          parentUserId,
          teacherUserId,
        },
      });
      thread = {
        ...upsertedThread,
        student: { id: student.id, schoolId: student.schoolId, sectionId: student.sectionId, isActive: true },
      };
    } else {
      const isParticipant = thread.parentUserId === user.userId || thread.teacherUserId === user.userId;
      if (!isParticipant) {
        throw new ForbiddenException('You cannot post into this conversation thread.');
      }
      if (!thread.student || thread.student.isActive === false) {
        throw new NotFoundException('Student not found.');
      }
      if (user.role === RoleCode.PARENT && !user.linkedStudentIds.includes(thread.studentId)) {
        throw new ForbiddenException('Parents may only access their linked children.');
      }
      if (user.role === RoleCode.TEACHER && !user.assignedSectionIds.includes(thread.student.sectionId)) {
        throw new ForbiddenException('Teachers may only access students in their assigned classes.');
      }
    }

    const receiverUserId =
      thread.parentUserId === user.userId ? thread.teacherUserId : thread.parentUserId;

    const message = await this.prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          schoolId,
          threadId: thread.id,
          senderUserId: user.userId,
          receiverUserId,
          body: trimmedBody,
          attachmentFileId: dto.attachmentFileId ?? null,
        },
        include: {
          senderUser: { select: { id: true, fullName: true } },
          attachmentFile: { select: { id: true, originalName: true, publicUrl: true } },
        },
      });

      await tx.messageThread.update({
        where: { id: thread.id },
        data: { lastMessageAt: created.createdAt },
      });

      return created;
    });

    void this.notificationsService
      .dispatchToUsers({
        schoolId,
        recipientUserIds: [receiverUserId],
        studentId: thread.studentId,
        title: `New Message from ${user.fullName}`,
        body: trimmedBody.slice(0, 140),
        category: NotificationCategory.MESSAGE,
        priority: PriorityLevel.NORMAL,
        referenceType: 'MESSAGE_THREAD',
        referenceId: thread.id,
      })
      .catch((err) => {
        this.logger.warn(`Failed to dispatch message notification for thread ${thread.id}: ${err}`);
      });

    return message;
  }

  private async assertOwnedSentMessage(messageId: string, schoolId: string, user: AuthUser, action: 'edit' | 'delete') {
    await this.assertMessagingAllowed(schoolId, user);

    const existing = await this.prisma.message.findFirst({
      where: { id: messageId, schoolId },
      include: { thread: { select: { id: true, studentId: true, createdAt: true } } },
    });
    if (!existing) {
      throw new NotFoundException('Message not found.');
    }
    if (existing.senderUserId !== user.userId) {
      throw new ForbiddenException(`You can only ${action} messages you sent.`);
    }

    await assertStudentAccess(this.prisma, user, existing.thread.studentId);
    return existing;
  }

  async updateMessage(messageId: string, dto: UpdateMessageDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const trimmedBody = dto.body.trim();
    if (!trimmedBody) {
      throw new BadRequestException('Message body cannot be empty.');
    }

    const existing = await this.assertOwnedSentMessage(messageId, schoolId, user, 'edit');

    return this.prisma.message.update({
      where: { id: existing.id },
      data: { body: trimmedBody },
      include: {
        senderUser: { select: { id: true, fullName: true } },
        attachmentFile: { select: { id: true, originalName: true, publicUrl: true } },
      },
    });
  }

  async deleteMessage(messageId: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.assertOwnedSentMessage(messageId, schoolId, user, 'delete');

    await this.prisma.$transaction(async (tx) => {
      await tx.message.delete({ where: { id: existing.id } });
      const latest = await tx.message.findFirst({
        where: { threadId: existing.thread.id, schoolId },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      await tx.messageThread.update({
        where: { id: existing.thread.id },
        data: { lastMessageAt: latest?.createdAt ?? existing.thread.createdAt },
      });
    });

    return { deleted: true, id: existing.id, threadId: existing.thread.id };
  }
}
