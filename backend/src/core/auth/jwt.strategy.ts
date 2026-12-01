import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { isTransientDbConnectionError, PrismaService, withDbConnectionRetry } from '@config/prisma.service';
import { PermissionsService } from '@core/permissions/permissions.service';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';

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
                  orderBy: { createdAt: 'desc' },
                  take: 1,
                  select: { sectionId: true },
                },
                classTeacherSections: { select: { id: true } },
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

    const assignedSectionIds: string[] = user.staffProfile
      ? user.staffProfile.staffAssignments.length > 0
        ? [user.staffProfile.staffAssignments[0].sectionId]
        : Array.from(new Set(user.staffProfile.classTeacherSections.map((s) => s.id)))
      : [];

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
    };
  }
}
