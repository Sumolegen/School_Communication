import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '@shared/decorators/current-user.decorator';
import { RequirePermissions } from '@shared/decorators/permissions.decorator';
import { Roles } from '@shared/decorators/roles.decorator';
import { RoleCode } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { AuditLogsQueryDto } from './audit-logs.dto';
import { AuditLogsService } from './audit-logs.service';

@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  @Roles(RoleCode.SUPER_ADMIN, RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN, RoleCode.VICE_PRINCIPAL)
  @RequirePermissions('AUDIT_LOG_VIEW')
  @Get()
  findAll(@Query() query: AuditLogsQueryDto, @CurrentUser() user: AuthUser) {
    return this.auditLogsService.findAll(query, user);
  }
}
