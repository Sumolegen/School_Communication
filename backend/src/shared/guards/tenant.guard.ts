import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ALLOW_CROSS_TENANT_KEY } from '../decorators/school-scoped.decorator';
import { RoleCode } from '../enums';
import { AuthUser } from '../interfaces';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const allowCrossTenant = this.reflector.getAllAndOverride<boolean>(ALLOW_CROSS_TENANT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest<{
      user?: AuthUser;
      headers?: Record<string, string | string[] | undefined>;
      params?: Record<string, string>;
      query?: Record<string, string>;
      body?: Record<string, unknown>;
    }>();

    const user = request.user;
    if (!user) {
      return true;
    }

    if (user.role === RoleCode.SUPER_ADMIN) {
      const rawSchoolHeader = request.headers?.['x-school-id'];
      const headerSchoolId = Array.isArray(rawSchoolHeader) ? rawSchoolHeader[0] : rawSchoolHeader;
      if (!user.schoolId && typeof headerSchoolId === 'string' && UUID_REGEX.test(headerSchoolId.trim())) {
        user.schoolId = headerSchoolId.trim();
      }
      if (allowCrossTenant) {
        return true;
      }
      return true;
    }

    if (!user.schoolId) {
      throw new ForbiddenException('Tenant school context is missing from user session.');
    }

    const requestedSchoolId =
      request.params?.schoolId ??
      request.query?.schoolId ??
      (typeof request.body?.schoolId === 'string' ? request.body.schoolId : undefined);

    if (requestedSchoolId && requestedSchoolId !== user.schoolId) {
      throw new ForbiddenException('Cross-school tenant access is strictly forbidden.');
    }

    return true;
  }
}
