import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { AuditLogsService } from '@modules/audit-logs/audit-logs.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { resolveEffectiveSchoolId } from '@shared/utils';
import { UpsertSchoolPermissionOverrideDto } from './permissions.dto';

@Injectable()
export class PermissionsService {
  private readonly permissionsCache = new Map<string, { permissions: string[]; expiresAt: number }>();
  private readonly inFlightPermissions = new Map<string, Promise<string[]>>();
  private readonly cacheTtlMs = 60_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  findAllCatalog() {
    return this.prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] });
  }

  async getEffectiveRolePermissions(roleCode: RoleCode, schoolId?: string | null): Promise<string[]> {
    const cacheKey = `${roleCode}:${schoolId ?? 'global'}`;
    const cached = this.permissionsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.permissions;
    }

    const existingInFlight = this.inFlightPermissions.get(cacheKey);
    if (existingInFlight) {
      return existingInFlight;
    }

    const loader = (async () => {
      const role = await this.prisma.role.findUnique({
        where: { code: roleCode },
        include: {
          rolePermissions: { include: { permission: { select: { code: true } } } },
          ...(schoolId
            ? {
                schoolOverrides: {
                  where: { schoolId },
                  include: { permission: { select: { code: true } } },
                },
              }
            : {}),
        },
      });
      if (!role) return [];

      const set = new Set<string>(role.rolePermissions.map((rp) => rp.permission.code));

      const overrides =
        (role as unknown as { schoolOverrides?: Array<{ granted: boolean; permission: { code: string } }> })
          .schoolOverrides ?? [];
      if (schoolId && overrides.length > 0) {
        for (const override of overrides) {
          if (override.granted) {
            set.add(override.permission.code);
          } else {
            set.delete(override.permission.code);
          }
        }
      }

      const result = Array.from(set).sort();
      this.permissionsCache.set(cacheKey, { permissions: result, expiresAt: Date.now() + this.cacheTtlMs });
      return result;
    })();

    this.inFlightPermissions.set(cacheKey, loader);
    try {
      return await loader;
    } finally {
      this.inFlightPermissions.delete(cacheKey);
    }
  }

  async getSchoolOverrides(user: AuthUser, schoolIdParam?: string) {
    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);
    return this.prisma.schoolPermissionOverride.findMany({
      where: { schoolId },
      include: {
        role: { select: { code: true, name: true } },
        permission: { select: { code: true, module: true, description: true } },
      },
      orderBy: [{ roleId: 'asc' }, { permissionId: 'asc' }],
    });
  }

  async upsertSchoolOverride(dto: UpsertSchoolPermissionOverrideDto, user: AuthUser, schoolIdParam?: string) {
    if (dto.roleCode === RoleCode.SUPER_ADMIN || dto.roleCode === RoleCode.PRINCIPAL) {
      throw new ForbiddenException('Cannot modify Platform Super Admin or Principal permissions.');
    }

    if (dto.permissionCode === 'PLATFORM_SCHOOL_MANAGE' && user.role !== RoleCode.SUPER_ADMIN) {
      throw new ForbiddenException('Cannot grant platform-level school management permission.');
    }

    if (
      dto.granted &&
      (dto.permissionCode === 'PERMISSION_MANAGE' || dto.permissionCode === 'STAFF_HIERARCHY_MANAGE') &&
      dto.roleCode !== RoleCode.SCHOOL_ADMIN
    ) {
      throw new BadRequestException(
        `Permission "${dto.permissionCode}" is reserved strictly for the Principal / School Admin role.`,
      );
    }

    const schoolId = resolveEffectiveSchoolId(user, schoolIdParam);
    const [role, permission] = await Promise.all([
      this.prisma.role.findUnique({ where: { code: dto.roleCode } }),
      this.prisma.permission.findUnique({ where: { code: dto.permissionCode } }),
    ]);

    if (!role) throw new NotFoundException(`Role "${dto.roleCode}" not found.`);
    if (!permission) throw new NotFoundException(`Permission "${dto.permissionCode}" not found.`);

    const saved = await this.prisma.schoolPermissionOverride.upsert({
      where: {
        schoolId_roleId_permissionId: {
          schoolId,
          roleId: role.id,
          permissionId: permission.id,
        },
      },
      update: { granted: dto.granted },
      create: {
        schoolId,
        roleId: role.id,
        permissionId: permission.id,
        granted: dto.granted,
      },
      include: {
        role: { select: { code: true, name: true } },
        permission: { select: { code: true, description: true } },
      },
    });
    this.permissionsCache.delete(`${dto.roleCode}:${schoolId}`);

    await this.auditLogs.log({
      schoolId,
      actorUserId: user.userId,
      actorRole: user.role,
      action: dto.granted ? 'PERMISSION_GRANT' : 'PERMISSION_REVOKE',
      entityType: 'PERMISSION',
      entityId: saved.id,
      description: `${dto.granted ? 'Granted' : 'Revoked'} permission ${dto.permissionCode} for role ${dto.roleCode}.`,
      metadata: { roleCode: dto.roleCode, permissionCode: dto.permissionCode, granted: dto.granted },
    });

    return saved;
  }
}
