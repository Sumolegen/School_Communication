import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import {
  buildPaginatedResult,
  encryptCredentialSecret,
  generateTemporaryPin,
  hashSecret,
  normalizePagination,
  resolveEffectiveSchoolId,
  sortBySearchPrefix,
} from '@shared/utils';
import { CreateUserDto, UpdateOwnProfileDto, UpdateUserDto, UsersQueryDto } from './users.dto';

const USER_PUBLIC_SELECT = {
  id: true,
  schoolId: true,
  phone: true,
  fullName: true,
  email: true,
  avatarUrl: true,
  isPreRegistered: true,
  isActive: true,
  lastLoginAt: true,
  deletionRequestedAt: true,
  createdAt: true,
  updatedAt: true,
  role: {
    select: { id: true, code: true, name: true },
  },
};

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async findAll(query: UsersQueryDto, user: AuthUser) {
    const schoolId =
      user.role === RoleCode.SUPER_ADMIN && !query.schoolId
        ? undefined
        : resolveEffectiveSchoolId(user, query.schoolId);

    const { page, limit, skip } = normalizePagination(query.page, query.limit);

    const where: Record<string, unknown> = {
      ...(schoolId ? { schoolId } : {}),
      ...(query.roleCode ? { role: { code: query.roleCode } } : {}),
      ...(query.search
        ? {
            OR: [
              { fullName: { contains: query.search, mode: 'insensitive' } },
              { phone: { contains: query.search } },
              { email: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const trimmedSearch = query.search?.trim();
    if (trimmedSearch) {
      const matched = await this.prisma.user.findMany({
        where,
        select: USER_PUBLIC_SELECT,
        orderBy: { createdAt: 'desc' },
      });
      const sorted = sortBySearchPrefix(matched, trimmedSearch, (u) => [u.fullName, u.phone, u.email]);
      return buildPaginatedResult(sorted.slice(skip, skip + limit), sorted.length, page, limit);
    }

    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: USER_PUBLIC_SELECT,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.count({ where }),
    ]);

    return buildPaginatedResult(items, total, page, limit);
  }

  async findOne(id: string, user: AuthUser) {
    const record = await this.prisma.user.findUnique({
      where: { id },
      select: USER_PUBLIC_SELECT,
    });
    if (!record) throw new NotFoundException('User not found.');
    if (user.role !== RoleCode.SUPER_ADMIN && record.schoolId !== user.schoolId) {
      throw new ForbiddenException('Cross-school user access is forbidden.');
    }
    return record;
  }

  async create(dto: CreateUserDto, user: AuthUser) {
    if (dto.roleCode === RoleCode.SUPER_ADMIN && user.role !== RoleCode.SUPER_ADMIN) {
      throw new ForbiddenException('Only Platform Super Admin can create Super Admin users.');
    }

    const schoolId =
      dto.roleCode === RoleCode.SUPER_ADMIN ? null : resolveEffectiveSchoolId(user, dto.schoolId);

    const role = await this.prisma.role.findUnique({ where: { code: dto.roleCode } });
    if (!role) throw new BadRequestException(`Unknown role code "${dto.roleCode}".`);

    const cleanPhone = dto.phone.replace(/[\s\-+]/g, '');
    const existing = await this.prisma.user.findFirst({
      where: { schoolId, phone: cleanPhone },
    });
    if (existing) {
      throw new ConflictException('A user with this mobile number is already registered in this school.');
    }

    const generatedPin = dto.pinOrPassword?.trim() || generateTemporaryPin(6);
    const pinOrPasswordHash = await hashSecret(generatedPin);
    const pinOrPasswordEncrypted = encryptCredentialSecret(generatedPin);

    const created = await this.prisma.user.create({
      data: {
        schoolId,
        roleId: role.id,
        phone: cleanPhone,
        fullName: dto.fullName.trim(),
        email: dto.email?.trim() || null,
        pinOrPasswordHash,
        pinOrPasswordEncrypted,
        isPreRegistered: true,
        isActive: true,
      },
      select: USER_PUBLIC_SELECT,
    });

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'USER_CREATE',
      entityType: 'USER',
      entityId: created.id,
      description: `Created user ${created.fullName} with role ${dto.roleCode}.`,
      metadata: { roleCode: dto.roleCode },
    });

    return created;
  }

  async update(id: string, dto: UpdateUserDto, user: AuthUser) {
    const existing = await this.prisma.user.findUnique({
      where: { id },
      include: { role: { select: { code: true } } },
    });
    if (!existing) throw new NotFoundException('User not found.');
    if (user.role !== RoleCode.SUPER_ADMIN && existing.schoolId !== user.schoolId) {
      throw new ForbiddenException('Cross-school user modification is forbidden.');
    }

    if (existing.role.code === RoleCode.SUPER_ADMIN && user.role !== RoleCode.SUPER_ADMIN) {
      throw new ForbiddenException('Cannot modify Platform Super Admin account.');
    }

    if (existing.id === user.userId && dto.isActive === false) {
      throw new ForbiddenException('You cannot deactivate your own active account.');
    }

    if (dto.roleCode) {
      if (dto.roleCode === RoleCode.SUPER_ADMIN && user.role !== RoleCode.SUPER_ADMIN) {
        throw new ForbiddenException('Cannot assign Super Admin role.');
      }
      if (existing.id === user.userId && dto.roleCode !== existing.role.code) {
        throw new ForbiddenException('You cannot change your own role.');
      }
    }

    let roleId: string | undefined;
    if (dto.roleCode && dto.roleCode !== existing.role.code) {
      const targetRole = await this.prisma.role.findUnique({ where: { code: dto.roleCode } });
      if (!targetRole) throw new BadRequestException(`Unknown role code "${dto.roleCode}".`);
      roleId = targetRole.id;
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
        ...(dto.email !== undefined ? { email: dto.email.trim() || null } : {}),
        ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.fcmToken !== undefined ? { fcmToken: dto.fcmToken } : {}),
        ...(roleId !== undefined ? { roleId } : {}),
      },
      select: USER_PUBLIC_SELECT,
    });

    await this.auditLogs.log({
      schoolId: existing.schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: dto.isActive === false ? 'USER_DEACTIVATE' : 'USER_UPDATE',
      entityType: 'USER',
      entityId: updated.id,
      description: `Updated user ${updated.fullName}${dto.roleCode ? ` (role: ${dto.roleCode})` : ''}.`,
      metadata: {
        isActive: dto.isActive,
        roleCode: dto.roleCode,
      },
    });

    return updated;
  }

  async updateOwnProfile(dto: UpdateOwnProfileDto, user: AuthUser) {
    const data: Record<string, unknown> = {
      ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
      ...(dto.email !== undefined ? { email: dto.email.trim() || null } : {}),
      ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
      ...(dto.fcmToken !== undefined ? { fcmToken: dto.fcmToken } : {}),
    };
    if (dto.newPinOrPassword) {
      data.pinOrPasswordHash = await hashSecret(dto.newPinOrPassword);
      data.pinOrPasswordEncrypted = encryptCredentialSecret(dto.newPinOrPassword);
    }

    return this.prisma.user.update({
      where: { id: user.userId },
      data,
      select: USER_PUBLIC_SELECT,
    });
  }

  async requestAccountDeletion(user: AuthUser) {
    return this.prisma.user.update({
      where: { id: user.userId },
      data: { deletionRequestedAt: new Date() },
      select: USER_PUBLIC_SELECT,
    });
  }
}
