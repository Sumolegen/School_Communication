import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { RoleCode } from '../enums';
import { AuthUser } from '../interfaces';

const BILLING_STAFF_ALLOWED_PREFIXES: Array<{ prefix: string; getOnly?: boolean }> = [
  { prefix: '/billing' },
  { prefix: '/auth' },
  { prefix: '/school/config', getOnly: true },
  { prefix: '/users/me', getOnly: true },
  { prefix: '/academic-years', getOnly: true },
  { prefix: '/students/classes', getOnly: true },
  { prefix: '/students/profiles', getOnly: true },
];

function isBillingStaffAllowedRequest(rawPath: string, method?: string): boolean {
  const pathOnly = rawPath.split('?')[0].replace(/\/+$/, '');
  const normalized = pathOnly.startsWith('/api/v1/')
    ? pathOnly.slice('/api/v1'.length)
    : pathOnly === '/api/v1'
      ? '/'
      : pathOnly;
  const httpMethod = (method ?? 'GET').toUpperCase();

  return BILLING_STAFF_ALLOWED_PREFIXES.some((rule) => {
    const matched = normalized === rule.prefix || normalized.startsWith(`${rule.prefix}/`);
    if (!matched) return false;
    return rule.getOnly ? httpMethod === 'GET' : true;
  });
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      user?: AuthUser;
      path?: string;
      originalUrl?: string;
      url?: string;
      method?: string;
    }>();
    const user = request?.user;
    const rawPath = request?.originalUrl ?? request?.path ?? request?.url;

    if (user?.role === RoleCode.BILLING_STAFF && typeof rawPath === 'string' && rawPath.length > 0) {
      if (!isBillingStaffAllowedRequest(rawPath, request.method)) {
        throw new ForbiddenException('Billing Staff can only access the Billing module.');
      }
    }

    const requiredRoles = this.reflector.getAllAndOverride<RoleCode[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    if (!user || !requiredRoles.includes(user.role)) {
      throw new ForbiddenException('You do not have the required role for this resource.');
    }
    return true;
  }
}
