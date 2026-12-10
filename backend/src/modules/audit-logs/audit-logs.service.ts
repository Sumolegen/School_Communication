import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@config/prisma.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { buildPaginatedResult, isVicePrincipalAllowedClass, normalizePagination, resolveEffectiveSchoolId, sortBySearchPrefix } from '@shared/utils';
import { AuditLogsQueryDto } from './audit-logs.dto';

export interface RecordAuditLogInput {
  schoolId?: string | null;
  actorUserId: string;
  actorRole: RoleCode;
  action: string;
  entityType: string;
  entityId?: string | null;
  classId?: string | null;
  sectionId?: string | null;
  description: string;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditLogsService {
  private readonly logger = new Logger(AuditLogsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(input: RecordAuditLogInput): Promise<void> {
    if (process.env.NODE_ENV === 'test') {
      await this.persistLog(input);
      return;
    }

    setImmediate(() => {
      void this.persistLog(input);
    });
  }

  private async persistLog(input: RecordAuditLogInput): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          schoolId: input.schoolId ?? null,
          actorUserId: input.actorUserId,
          actorRole: input.actorRole,
          action: input.action,
          entityType: input.entityType,
          entityId: input.entityId ?? null,
          classId: input.classId ?? null,
          sectionId: input.sectionId ?? null,
          description: input.description,
          metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to persist audit log (${input.action} on ${input.entityType}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async findAll(query: AuditLogsQueryDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user, query.schoolId);
    const { page, limit, skip } = normalizePagination(query.page, query.limit ?? 30);

    const where: Prisma.AuditLogWhereInput = {
      schoolId,
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(query.search
        ? {
            OR: [
              { description: { contains: query.search.trim(), mode: 'insensitive' } },
              { action: { contains: query.search.trim(), mode: 'insensitive' } },
              { actorUser: { fullName: { contains: query.search.trim(), mode: 'insensitive' } } },
              { schoolClass: { name: { contains: query.search.trim(), mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    if (user.role === RoleCode.VICE_PRINCIPAL) {
      if (
        query.actorRole &&
        query.actorRole !== RoleCode.SECRETARY
      ) {
        throw new ForbiddenException('Vice Principal can only monitor Secretary Staff 1, 2, and 3 activity logs.');
      }

      const secretaries = await this.prisma.staffProfile.findMany({
        where: {
          schoolId,
          user: { role: { code: RoleCode.SECRETARY } },
        },
        select: {
          userId: true,
          secretaryClassAssignments: {
            select: {
              schoolClass: { select: { id: true, name: true, displayOrder: true } },
            },
          },
        },
      });

      const monitoredSecretaryUserIds = secretaries
        .filter((sec) => {
          if (sec.secretaryClassAssignments.length === 0) return false;
          return sec.secretaryClassAssignments.every((a) => isVicePrincipalAllowedClass(a.schoolClass));
        })
        .map((sec) => sec.userId);

      const allowedClassIds = user.assignedClassIds ?? [];

      if (query.classId && !allowedClassIds.includes(query.classId)) {
        throw new ForbiddenException('Vice Principal cannot view logs for Classes 9 to 12.');
      }
      if (query.actorUserId && !monitoredSecretaryUserIds.includes(query.actorUserId)) {
        throw new ForbiddenException('Vice Principal can only monitor activities performed by Secretary Staff 1, 2, and 3.');
      }

      if (monitoredSecretaryUserIds.length === 0) {
        return buildPaginatedResult([], 0, page, limit);
      }

      where.actorRole = RoleCode.SECRETARY;
      where.actorUserId = query.actorUserId
        ? query.actorUserId
        : { in: monitoredSecretaryUserIds };

      if (query.classId) {
        where.classId = query.classId;
      } else {
        where.OR = [
          { classId: null },
          ...(allowedClassIds.length > 0 ? [{ classId: { in: allowedClassIds } }] : []),
        ];
      }
    } else {
      if (query.actorUserId) where.actorUserId = query.actorUserId;
      if (query.actorRole) where.actorRole = query.actorRole;
      if (query.classId) where.classId = query.classId;
    }

    const trimmedSearch = query.search?.trim();
    if (trimmedSearch) {
      const matched = await this.prisma.auditLog.findMany({
        where,
        include: {
          actorUser: { select: { id: true, fullName: true, phone: true, role: { select: { code: true, name: true } } } },
          schoolClass: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      const sorted = sortBySearchPrefix(matched, trimmedSearch, (l) => [
        l.actorUser?.fullName,
        l.schoolClass?.name,
        l.action,
        l.description,
      ]);
      return buildPaginatedResult(sorted.slice(skip, skip + limit), sorted.length, page, limit);
    }

    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: {
          actorUser: { select: { id: true, fullName: true, phone: true, role: { select: { code: true, name: true } } } },
          schoolClass: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return buildPaginatedResult(items, total, page, limit);
  }
}
