import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { CoreNotificationsService } from '@core/notifications/notifications.service';
import { NotificationCategory, PriorityLevel, RoleCode, TargetScope } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  assertSectionAccess,
  buildPaginatedResult,
  getStudentOrParentSectionIds,
  normalizePagination,
  resolveEffectiveSchoolId,
  sortBySearchPrefix,
  toDateOnly,
} from '@shared/utils';
import { CircularsQueryDto, CreateCircularDto, UpdateCircularDto } from './circulars.dto';

@Injectable()
export class CircularsService {
  private readonly logger = new Logger(CircularsService.name);
  private readonly inFlightCreates = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: CoreNotificationsService,
  ) {}

  async list(query: CircularsQueryDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const { page, limit, skip } = normalizePagination(query.page, query.limit);

    const where: Record<string, unknown> = {
      schoolId,
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.fromDate || query.toDate
        ? {
            circularDate: {
              ...(query.fromDate ? { gte: toDateOnly(query.fromDate) } : {}),
              ...(query.toDate ? { lte: toDateOnly(query.toDate) } : {}),
            },
          }
        : {}),
    };

    if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      const sectionIds = await getStudentOrParentSectionIds(this.prisma, user);
      where.AND = [
        {
          OR: [
            { targetScope: TargetScope.ENTIRE_SCHOOL },
            { sectionId: { in: sectionIds.length ? sectionIds : ['__none__'] } },
          ],
        },
      ];
    } else if (
      user.role === RoleCode.SECRETARY ||
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.TEACHER
    ) {
      where.AND = [
        {
          OR: [
            { publishedById: user.userId },
            { targetScope: TargetScope.ENTIRE_SCHOOL },
            { sectionId: { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] } },
          ],
        },
      ];
    }

    const includeCircular = {
      file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true, publicUrl: true } },
      section: { include: { schoolClass: true } },
      publishedBy: { select: { id: true, fullName: true } },
    };

    const trimmedSearch = query.search?.trim();
    if (trimmedSearch) {
      const matched = await this.prisma.circular.findMany({
        where,
        orderBy: { circularDate: 'desc' },
        include: includeCircular,
      });
      const sorted = sortBySearchPrefix(matched, trimmedSearch, (c) => [c.title, c.description]);
      return buildPaginatedResult(sorted.slice(skip, skip + limit), sorted.length, page, limit);
    }

    const [items, total] = await Promise.all([
      this.prisma.circular.findMany({
        where,
        skip,
        take: limit,
        orderBy: { circularDate: 'desc' },
        include: includeCircular,
      }),
      this.prisma.circular.count({ where }),
    ]);

    return buildPaginatedResult(items, total, page, limit);
  }

  async create(dto: CreateCircularDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const trimmedTitle = dto.title.trim();
    const trimmedDescription = dto.description?.trim() || null;
    const circularDate = toDateOnly(dto.circularDate);
    const scope = dto.targetScope ?? TargetScope.ENTIRE_SCHOOL;
    const sectionId = dto.sectionId ?? null;

    if (sectionId) {
      await assertSectionAccess(this.prisma, user, sectionId);
    }

    const dedupeKey = [
      schoolId,
      user.userId,
      trimmedTitle,
      trimmedDescription ?? '',
      dto.circularDate,
      dto.fileId,
      scope,
      sectionId ?? '',
    ].join('|');

    const pending = this.inFlightCreates.get(dedupeKey);
    if (pending) {
      return pending;
    }

    const createPromise = (async () => {
      const file = await this.prisma.fileAsset.findFirst({ where: { id: dto.fileId, schoolId } });
      if (!file) throw new NotFoundException('Circular file attachment not found in this school.');

      const recentDuplicate = await this.prisma.circular.findFirst({
        where: {
          schoolId,
          publishedById: user.userId,
          title: trimmedTitle,
          description: trimmedDescription,
          circularDate,
          fileId: file.id,
          targetScope: scope,
          sectionId,
          createdAt: { gte: new Date(Date.now() - 10_000) },
        },
        include: {
          file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true, publicUrl: true } },
          section: { include: { schoolClass: true } },
          publishedBy: { select: { id: true, fullName: true } },
        },
      });
      if (recentDuplicate) {
        return recentDuplicate;
      }

      const circular = await this.prisma.circular.create({
        data: {
          schoolId,
          title: trimmedTitle,
          description: trimmedDescription,
          circularDate,
          fileId: file.id,
          targetScope: scope,
          sectionId,
          publishedById: user.userId,
        },
        include: {
          file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true, publicUrl: true } },
          section: { include: { schoolClass: true } },
          publishedBy: { select: { id: true, fullName: true } },
        },
      });

      void this.notificationsService
        .dispatchToScope({
          schoolId,
          targetScope: scope,
          sectionIds: sectionId ? [sectionId] : undefined,
          excludeUserId: user.userId,
          title: `Official Circular: ${circular.title}`,
          body: circular.description ?? 'A new circular has been published.',
          category: NotificationCategory.CIRCULAR,
          priority: PriorityLevel.NORMAL,
          referenceType: 'CIRCULAR',
          referenceId: circular.id,
        })
        .catch((err) => {
          this.logger.warn(`Failed to dispatch circular notification for ${circular.id}: ${err}`);
        });

      return circular;
    })();

    this.inFlightCreates.set(dedupeKey, createPromise);
    try {
      return await createPromise;
    } finally {
      this.inFlightCreates.delete(dedupeKey);
    }
  }

  async update(id: string, dto: UpdateCircularDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.circular.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Circular not found.');
    if ((user.role === RoleCode.TEACHER || user.role === RoleCode.VICE_PRINCIPAL) && existing.publishedById !== user.userId) {
      throw new ForbiddenException('You may only edit circulars you published.');
    }
    if (dto.sectionId) {
      await assertSectionAccess(this.prisma, user, dto.sectionId);
    }

    if (dto.fileId) {
      const file = await this.prisma.fileAsset.findFirst({ where: { id: dto.fileId, schoolId } });
      if (!file) throw new NotFoundException('Circular file attachment not found in this school.');
    }

    return this.prisma.circular.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
        ...(dto.circularDate !== undefined ? { circularDate: toDateOnly(dto.circularDate) } : {}),
        ...(dto.fileId !== undefined ? { fileId: dto.fileId } : {}),
        ...(dto.targetScope !== undefined ? { targetScope: dto.targetScope } : {}),
        ...(dto.sectionId !== undefined ? { sectionId: dto.sectionId } : {}),
      },
      include: {
        file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true, publicUrl: true } },
        section: { include: { schoolClass: true } },
        publishedBy: { select: { id: true, fullName: true } },
      },
    });
  }

  async remove(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.circular.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Circular not found.');
    if ((user.role === RoleCode.TEACHER || user.role === RoleCode.VICE_PRINCIPAL) && existing.publishedById !== user.userId) {
      throw new ForbiddenException('You may only delete circulars they published.');
    }
    await this.prisma.circular.delete({ where: { id } });
    return { deleted: true, id };
  }
}
