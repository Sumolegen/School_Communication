import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { assertSectionAccess, getStudentOrParentSectionIds, resolveEffectiveSchoolId, toDateOnly } from '@shared/utils';
import { AddPhotosToAlbumDto, CreatePhotoAlbumDto, UpdatePhotoAlbumDto } from './photos.dto';

@Injectable()
export class PhotosService {
  private readonly inFlightAlbumCreates = new Map<string, Promise<unknown>>();

  constructor(private readonly prisma: PrismaService) {}

  async listAlbums(user: AuthUser, sectionId?: string) {
    const schoolId = resolveEffectiveSchoolId(user);
    const where: Record<string, unknown> = { schoolId };

    if (sectionId) {
      await assertSectionAccess(this.prisma, user, sectionId);
      where.sectionId = sectionId;
    } else if (user.role === RoleCode.PARENT || user.role === RoleCode.STUDENT) {
      const allowed = await getStudentOrParentSectionIds(this.prisma, user);
      where.OR = [{ sectionId: null }, { sectionId: { in: allowed.length ? allowed : ['__none__'] } }];
    } else if (
      user.role === RoleCode.VICE_PRINCIPAL ||
      user.role === RoleCode.SECRETARY ||
      user.role === RoleCode.TEACHER
    ) {
      where.OR = [
        { createdById: user.userId },
        { sectionId: null },
        { sectionId: { in: user.assignedSectionIds.length ? user.assignedSectionIds : ['__none__'] } },
      ];
    }

    return this.prisma.photoAlbum.findMany({
      where,
      orderBy: { eventDate: 'desc' },
      include: {
        section: { include: { schoolClass: true } },
        createdBy: { select: { id: true, fullName: true } },
        photos: {
          include: {
            file: { select: { id: true, originalName: true, mimeType: true, publicUrl: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  async createAlbum(dto: CreatePhotoAlbumDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const trimmedTitle = dto.title.trim();
    const trimmedDescription = dto.description?.trim() || null;
    const eventDate = toDateOnly(dto.eventDate);
    const sectionId = dto.sectionId ?? null;
    const photoSignature = (dto.photos ?? []).map((p) => `${p.fileId}:${p.caption ?? ''}`).join(',');

    const dedupeKey = [
      schoolId,
      user.userId,
      trimmedTitle,
      trimmedDescription ?? '',
      dto.eventDate,
      sectionId ?? '',
      photoSignature,
    ].join('|');

    const pending = this.inFlightAlbumCreates.get(dedupeKey);
    if (pending) {
      return pending;
    }

    const createPromise = (async () => {
      if (sectionId) {
        await assertSectionAccess(this.prisma, user, sectionId);
      }

      const recentDuplicate = await this.prisma.photoAlbum.findFirst({
        where: {
          schoolId,
          createdById: user.userId,
          title: trimmedTitle,
          description: trimmedDescription,
          eventDate,
          sectionId,
          createdAt: { gte: new Date(Date.now() - 10_000) },
        },
        include: {
          section: { include: { schoolClass: true } },
          createdBy: { select: { id: true, fullName: true } },
          photos: {
            include: {
              file: { select: { id: true, originalName: true, mimeType: true, publicUrl: true } },
            },
            orderBy: { createdAt: 'asc' },
          },
        },
      });
      if (recentDuplicate) {
        return recentDuplicate;
      }

      return this.prisma.$transaction(async (tx) => {
        const album = await tx.photoAlbum.create({
          data: {
            schoolId,
            title: trimmedTitle,
            description: trimmedDescription,
            eventDate,
            sectionId,
            createdById: user.userId,
          },
        });

        if (dto.photos?.length) {
          await tx.photoItem.createMany({
            data: dto.photos.map((p) => ({
              schoolId,
              albumId: album.id,
              fileId: p.fileId,
              caption: p.caption ?? null,
            })),
          });
        }

        return tx.photoAlbum.findUnique({
          where: { id: album.id },
          include: {
            section: { include: { schoolClass: true } },
            createdBy: { select: { id: true, fullName: true } },
            photos: {
              include: {
                file: { select: { id: true, originalName: true, mimeType: true, publicUrl: true } },
              },
              orderBy: { createdAt: 'asc' },
            },
          },
        });
      });
    })();

    this.inFlightAlbumCreates.set(dedupeKey, createPromise);
    try {
      return await createPromise;
    } finally {
      this.inFlightAlbumCreates.delete(dedupeKey);
    }
  }

  async addPhotos(albumId: string, dto: AddPhotosToAlbumDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const album = await this.prisma.photoAlbum.findFirst({ where: { id: albumId, schoolId } });
    if (!album) throw new NotFoundException('Photo album not found.');
    if ((user.role === RoleCode.TEACHER || user.role === RoleCode.VICE_PRINCIPAL) && album.createdById !== user.userId) {
      throw new ForbiddenException('You may only add photos to albums you created.');
    }
    if (album.sectionId) {
      await assertSectionAccess(this.prisma, user, album.sectionId);
    }

    await this.prisma.photoItem.createMany({
      data: dto.photos.map((p) => ({
        schoolId,
        albumId: album.id,
        fileId: p.fileId,
        caption: p.caption ?? null,
      })),
    });

    return this.prisma.photoAlbum.findUnique({
      where: { id: album.id },
      include: { photos: { include: { file: true } } },
    });
  }

  async updateAlbum(id: string, dto: UpdatePhotoAlbumDto, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.photoAlbum.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Photo album not found.');
    if (user.role === RoleCode.TEACHER && existing.createdById !== user.userId) {
      throw new ForbiddenException('Teachers may only edit photo albums they created.');
    }
    if (dto.sectionId) {
      await assertSectionAccess(this.prisma, user, dto.sectionId);
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.photoAlbum.update({
        where: { id },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
          ...(dto.eventDate !== undefined ? { eventDate: toDateOnly(dto.eventDate) } : {}),
          ...(dto.sectionId !== undefined ? { sectionId: dto.sectionId } : {}),
        },
      });

      if (dto.photos !== undefined) {
        await tx.photoItem.deleteMany({ where: { albumId: id, schoolId } });
        if (dto.photos.length > 0) {
          await tx.photoItem.createMany({
            data: dto.photos.map((p) => ({
              schoolId,
              albumId: id,
              fileId: p.fileId,
              caption: p.caption ?? null,
            })),
          });
        }
      }

      return tx.photoAlbum.findUnique({
        where: { id },
        include: {
          section: { include: { schoolClass: true } },
          createdBy: { select: { id: true, fullName: true } },
          photos: {
            include: {
              file: { select: { id: true, originalName: true, mimeType: true, publicUrl: true } },
            },
            orderBy: { createdAt: 'asc' },
          },
        },
      });
    });
  }

  async removeAlbum(id: string, user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const existing = await this.prisma.photoAlbum.findFirst({ where: { id, schoolId } });
    if (!existing) throw new NotFoundException('Photo album not found.');
    if (user.role === RoleCode.TEACHER && existing.createdById !== user.userId) {
      throw new ForbiddenException('Teachers may only delete photo albums they created.');
    }
    await this.prisma.photoAlbum.delete({ where: { id } });
    return { deleted: true, id };
  }
}
