import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { isTransientDbConnectionError, PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { PermissionsService } from '@core/permissions/permissions.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { isVicePrincipalAllowedClass } from '@shared/utils';

interface JwtPayload {
  sub: string;
  schoolId: string | null;
  role: RoleCode;
}

const JWT_AUTH_CACHE_TTL_MS = 30_000;
const jwtAuthCache = new Map<string, { user: AuthUser; expiresAt: number }>();
const inFlightJwtValidations = new Map<string, Promise<AuthUser>>();

export function clearJwtAuthCache(userId?: string): void {
  if (!userId) {
    jwtAuthCache.clear();
    return;
  }
  const prefix = `${userId}:`;
  for (const key of jwtAuthCache.keys()) {
    if (key.startsWith(prefix)) {
      jwtAuthCache.delete(key);
    }
  }
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly permissionsService: PermissionsService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('auth.jwtSecret') ?? 'dev-school-communication-jwt-secret',
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    const cacheEnabled = process.env.NODE_ENV !== 'test';
    const cacheKey = `${payload.sub}:${payload.role}:${payload.schoolId ?? ''}`;

    if (cacheEnabled) {
      const cached = jwtAuthCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return { ...cached.user };
      }

      const existingInFlight = inFlightJwtValidations.get(cacheKey);
      if (existingInFlight) {
        return existingInFlight;
      }
    }

    const resolvePromise = this.resolveAuthUser(payload).then((authUser) => {
      if (cacheEnabled) {
        jwtAuthCache.set(cacheKey, {
          user: authUser,
          expiresAt: Date.now() + JWT_AUTH_CACHE_TTL_MS,
        });
      }
      return authUser;
    });

    if (cacheEnabled) {
      inFlightJwtValidations.set(cacheKey, resolvePromise);
    }

    try {
      return await resolvePromise;
    } finally {
      inFlightJwtValidations.delete(cacheKey);
    }
  }

  private async resolveAuthUser(payload: JwtPayload): Promise<AuthUser> {
    const isTeacher = payload.role === RoleCode.TEACHER;
    const isSecretary = payload.role === RoleCode.SECRETARY;
    const isParent = payload.role === RoleCode.PARENT;
    const isStudent = payload.role === RoleCode.STUDENT;
    const isVp = payload.role === RoleCode.VICE_PRINCIPAL && Boolean(payload.schoolId);

    let user: any;
    let permissions: string[] = [];
    let vpSchoolClasses: Array<{ id: string; name: string; displayOrder: number; sections: Array<{ id: string }> }> = [];

    try {
      const [dbUser, preloadedPerms, preloadedVpClasses] = await Promise.all([
        withDbConnectionRetry(() =>
          this.prisma.user.findUnique({
            where: { id: payload.sub },
            include: {
              role: true,
              school: true,
              staffProfile: {
                select: {
                  id: true,
                  isActive: true,
                  ...(isTeacher
                    ? {
                        staffAssignments: {
                          select: {
                            sectionId: true,
                            section: {
                              select: {
                                id: true,
                                classId: true,
                                schoolClass: { select: { isActive: true } },
                              },
                            },
                          },
                        },
                        classTeacherSections: {
                          select: {
                            id: true,
                            classId: true,
                            schoolClass: { select: { isActive: true } },
                          },
                        },
                      }
                    : {}),
                  ...(isSecretary
                    ? {
                        secretaryClassAssignments: {
                          select: {
                            classId: true,
                            schoolClass: {
                              select: {
                                id: true,
                                isActive: true,
                                sections: { select: { id: true } },
                              },
                            },
                          },
                        },
                      }
                    : {}),
                },
              },
              ...(isStudent ? { studentProfile: { select: { id: true, isActive: true } } } : {}),
              ...(isParent
                ? {
                    parentLinks: {
                      where: { student: { isActive: true } },
                      select: { studentId: true },
                    },
                  }
                : {}),
            },
          }),
        ),
        withDbConnectionRetry(() =>
          this.permissionsService.getEffectiveRolePermissions(payload.role, payload.schoolId),
        ),
        isVp
          ? withDbConnectionRetry(() =>
              this.prisma.schoolClass.findMany({
                where: { schoolId: payload.schoolId!, isActive: true },
                select: { id: true, name: true, displayOrder: true, sections: { select: { id: true } } },
              }),
            )
          : Promise.resolve([]),
      ]);

      user = dbUser;
      permissions = preloadedPerms;
      vpSchoolClasses = preloadedVpClasses;
    } catch (error) {
      if (isTransientDbConnectionError(error)) {
        throw new ServiceUnavailableException('Database connection temporarily unavailable. Please retry.');
      }
      throw error;
    }

    if (!user || !user.isActive || !user.isPreRegistered) {
      throw new UnauthorizedException('Account is inactive or not pre-registered.');
    }

    if (user.staffProfile && user.staffProfile.isActive === false) {
      throw new UnauthorizedException('Staff profile is deactivated.');
    }

    if (user.schoolId && user.school) {
      if (!user.school.isActive || user.school.subscriptionStatus === 'SUSPENDED') {
        throw new UnauthorizedException('School access is currently suspended or inactive.');
      }
    }

    const role = user.role.code as RoleCode;
    if (role !== payload.role || user.schoolId !== payload.schoolId) {
      try {
        permissions = await withDbConnectionRetry(() =>
          this.permissionsService.getEffectiveRolePermissions(role, user.schoolId),
        );
      } catch (error) {
        if (isTransientDbConnectionError(error)) {
          throw new ServiceUnavailableException('Database connection temporarily unavailable. Please retry.');
        }
        throw error;
      }
    }

    const linkedStudentIds: string[] = [];
    if (role === RoleCode.PARENT && Array.isArray(user.parentLinks)) {
      linkedStudentIds.push(...user.parentLinks.map((l: { studentId: string }) => l.studentId));
    } else if (role === RoleCode.STUDENT && user.studentProfile?.isActive) {
      linkedStudentIds.push(user.studentProfile.id);
    }

    let assignedSectionIds: string[] = [];
    let assignedClassIds: string[] = [];

    if (role === RoleCode.TEACHER && user.staffProfile) {
      const secSet = new Set<string>();
      const clsSet = new Set<string>();
      for (const a of user.staffProfile.staffAssignments ?? []) {
        if (a.section?.schoolClass?.isActive !== false) {
          secSet.add(a.sectionId);
          if (a.section?.classId) clsSet.add(a.section.classId);
        }
      }
      for (const sec of user.staffProfile.classTeacherSections ?? []) {
        if (sec.schoolClass?.isActive !== false) {
          secSet.add(sec.id);
          clsSet.add(sec.classId);
        }
      }
      assignedSectionIds = Array.from(secSet);
      assignedClassIds = Array.from(clsSet);
    } else if (role === RoleCode.SECRETARY && user.staffProfile) {
      const clsSet = new Set<string>();
      const secSet = new Set<string>();
      for (const sa of user.staffProfile.secretaryClassAssignments ?? []) {
        if (sa.schoolClass?.isActive) {
          clsSet.add(sa.classId);
          for (const sec of sa.schoolClass.sections) {
            secSet.add(sec.id);
          }
        }
      }
      assignedClassIds = Array.from(clsSet);
      assignedSectionIds = Array.from(secSet);
    } else if (role === RoleCode.VICE_PRINCIPAL && user.schoolId) {
      const schoolClasses =
        vpSchoolClasses.length > 0 || isVp
          ? vpSchoolClasses
          : await withDbConnectionRetry(() =>
              this.prisma.schoolClass.findMany({
                where: { schoolId: user.schoolId!, isActive: true },
                select: { id: true, name: true, displayOrder: true, sections: { select: { id: true } } },
              }),
            );
      const vpClasses = schoolClasses.filter((c) => isVicePrincipalAllowedClass(c));
      assignedClassIds = vpClasses.map((c) => c.id);
      assignedSectionIds = vpClasses.flatMap((c) => c.sections.map((s) => s.id));
    }

    return {
      userId: user.id,
      schoolId: user.schoolId,
      role,
      permissions,
      phone: user.phone,
      fullName: user.fullName,
      staffId: user.staffProfile?.id ?? null,
      studentId: user.studentProfile?.id ?? null,
      linkedStudentIds,
      assignedSectionIds,
      assignedClassIds,
    };
  }
}
