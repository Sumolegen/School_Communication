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
    let user;
    try {
      user = await withDbConnectionRetry(() =>
        this.prisma.user.findUnique({
          where: { id: payload.sub },
          include: {
            role: true,
            school: true,
            staffProfile: {
              include: {
                staffAssignments: {
                  include: {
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
                secretaryClassAssignments: {
                  include: {
                    schoolClass: {
                      select: {
                        id: true,
                        isActive: true,
                        sections: { select: { id: true } },
                      },
                    },
                  },
                },
              },
            },
            studentProfile: { select: { id: true, isActive: true } },
            parentLinks: {
              where: { student: { isActive: true } },
              select: { studentId: true },
            },
          },
        }),
      );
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
    let permissions: string[];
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

    const linkedStudentIds: string[] = [];
    if (role === RoleCode.PARENT) {
      linkedStudentIds.push(...user.parentLinks.map((l) => l.studentId));
    } else if (role === RoleCode.STUDENT && user.studentProfile?.isActive) {
      linkedStudentIds.push(user.studentProfile.id);
    }

    let assignedSectionIds: string[] = [];
    let assignedClassIds: string[] = [];

    if (role === RoleCode.TEACHER && user.staffProfile) {
      const secSet = new Set<string>();
      const clsSet = new Set<string>();
      for (const a of user.staffProfile.staffAssignments) {
        if (a.section?.schoolClass?.isActive !== false) {
          secSet.add(a.sectionId);
          if (a.section?.classId) clsSet.add(a.section.classId);
        }
      }
      for (const sec of user.staffProfile.classTeacherSections) {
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
      for (const sa of user.staffProfile.secretaryClassAssignments) {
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
      const schoolClasses = await withDbConnectionRetry(() =>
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
