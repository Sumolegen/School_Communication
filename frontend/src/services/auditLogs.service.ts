import { AuditLogEntry, PaginatedResponse, RoleCode } from '@/types';
import { apiClient } from './api';

export const auditLogsService = {
  listLogs: async (params?: {
    page?: number;
    limit?: number;
    actorUserId?: string;
    actorRole?: RoleCode;
    entityType?: string;
    classId?: string;
    search?: string;
  }) => {
    const { data } = await apiClient.get<PaginatedResponse<AuditLogEntry>>('/audit-logs', {
      params,
      timeout: 30000,
    });
    return data;
  },
};
