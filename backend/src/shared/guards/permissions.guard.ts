import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ANY_PERMISSIONS_KEY, PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { RoleCode } from '../enums';
import { AuthUser } from '../interfaces';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const anyPermissions = this.reflector.getAllAndOverride<string[]>(ANY_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const hasRequired = requiredPermissions && requiredPermissions.length > 0;
    const hasAnyRule = anyPermissions && anyPermissions.length > 0;

    if (!hasRequired && !hasAnyRule) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException('Missing authenticated user.');
    }
    if (user.role === RoleCode.SUPER_ADMIN) {
      return true;
    }

    if (hasRequired) {
      const hasAll = requiredPermissions.every((perm) => user.permissions.includes(perm));
      if (!hasAll) {
        throw new ForbiddenException(`Missing required permissions: ${requiredPermissions.join(', ')}`);
      }
    }

    if (hasAnyRule) {
      const hasOne = anyPermissions.some((perm) => user.permissions.includes(perm));
      if (!hasOne) {
        throw new ForbiddenException(`Missing required permission (one of): ${anyPermissions.join(', ')}`);
      }
    }

    return true;
  }
}
