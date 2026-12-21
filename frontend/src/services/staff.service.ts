import { PaginatedResponse, RoleCode, StaffAssignment, StaffHierarchyResponse, StaffMember } from '@/types';
import { readOfflineCache, saveOfflineCache, tokenStorage } from '@/utils';
import { apiClient } from './api';

const STAFF_REQUEST_TIMEOUT_MS = 60000;
const inFlightStaffGets = new Map<string, Promise<unknown>>();
const memoryStaffCache = new Map<string, unknown>();

function getAuthCacheScope(): string {
  const token = tokenStorage.getAccessToken();
  if (!token) return 'anon';
  try {
    const part = token.split('.')[1];
    if (!part) return 'anon';
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as {
      sub?: string;
      schoolId?: string | null;
      role?: string;
    };
    const schoolScope = tokenStorage.getSuperAdminSchoolId() ?? 'default';
    return `${json.sub ?? 'u'}_${json.schoolId ?? schoolScope}_${json.role ?? 'r'}`;
  } catch {
    return token.slice(-16);
  }
}

function buildScopedKey(key: string): string {
  return `staff_${getAuthCacheScope()}_${key}`;
}

function readCachedStaff<T>(key: string): T | null {
  const scoped = buildScopedKey(key);
  if (memoryStaffCache.has(scoped)) {
    return memoryStaffCache.get(scoped) as T;
  }
  const stored = readOfflineCache<T>(scoped);
  if (stored) {
    memoryStaffCache.set(scoped, stored.data);
    return stored.data;
  }
  return null;
}

function writeCachedStaff<T>(key: string, data: T): void {
  const scoped = buildScopedKey(key);
  memoryStaffCache.set(scoped, data);
  saveOfflineCache(scoped, data);
}

export function clearStaffCache(): void {
  memoryStaffCache.clear();
  Object.keys(localStorage).forEach((k) => {
    if (k.startsWith('sc_cache_staff_')) {
      localStorage.removeItem(k);
    }
  });
}

function dedupeGet<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const scoped = buildScopedKey(key);
  const existing = inFlightStaffGets.get(scoped) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = fetcher().finally(() => {
    inFlightStaffGets.delete(scoped);
  });
  inFlightStaffGets.set(scoped, promise);
  return promise;
}

export const staffService = {
  clearCache: clearStaffCache,

  getCachedStaff: (params?: {
    search?: string;
    teachersOnly?: boolean;
    roleCode?: RoleCode;
    studentId?: string;
    page?: number;
    limit?: number;
  }) => {
    const key = `list:${params?.page ?? 1}:${params?.limit ?? ''}:${params?.teachersOnly ?? ''}:${params?.roleCode ?? ''}:${params?.studentId ?? ''}:${params?.search ?? ''}`;
    return readCachedStaff<PaginatedResponse<StaffMember>>(key);
  },

  listStaff: (params?: {
    search?: string;
    teachersOnly?: boolean;
    roleCode?: RoleCode;
    studentId?: string;
    page?: number;
    limit?: number;
  }) => {
    const key = `list:${params?.page ?? 1}:${params?.limit ?? ''}:${params?.teachersOnly ?? ''}:${params?.roleCode ?? ''}:${params?.studentId ?? ''}:${params?.search ?? ''}`;
    return dedupeGet(key, async () => {
      const { data } = await apiClient.get<PaginatedResponse<StaffMember>>('/staff', {
        params,
        timeout: STAFF_REQUEST_TIMEOUT_MS,
      });
      writeCachedStaff(key, data);
      return data;
    });
  },

  getHierarchy: () =>
    dedupeGet('hierarchy', async () => {
      const { data } = await apiClient.get<StaffHierarchyResponse>('/staff/hierarchy', {
        timeout: STAFF_REQUEST_TIMEOUT_MS,
      });
      return data;
    }),

  createStaff: async (payload: {
    fullName: string;
    phone: string;
    email?: string;
    employeeCode: string;
    designation: string;
    qualification?: string;
    roleCode?: RoleCode;
    reportsToId?: string;
    assignedClassIds?: string[];
    isTeacher?: boolean;
    pinOrPassword: string;
  }) => {
    const { data } = await apiClient.post<StaffMember>('/staff', payload, {
      timeout: STAFF_REQUEST_TIMEOUT_MS,
    });
    clearStaffCache();
    return data;
  },

  updateStaff: async (
    id: string,
    payload: {
      fullName?: string;
      phone?: string;
      employeeCode?: string;
      email?: string;
      designation?: string;
      qualification?: string;
      roleCode?: RoleCode;
      reportsToId?: string | null;
      assignedClassIds?: string[];
      isTeacher?: boolean;
      isActive?: boolean;
      newPinOrPassword?: string;
    },
  ) => {
    const { data } = await apiClient.patch<StaffMember>(`/staff/${id}`, payload, {
      timeout: STAFF_REQUEST_TIMEOUT_MS,
    });
    clearStaffCache();
    return data;
  },

  deleteStaff: async (id: string) => {
    await apiClient.delete(`/staff/${id}`, {
      timeout: STAFF_REQUEST_TIMEOUT_MS,
    });
    clearStaffCache();
  },

  listAssignments: (params?: { staffId?: string; sectionId?: string }) => {
    const key = `assignments:${params?.staffId ?? ''}:${params?.sectionId ?? ''}`;
    return dedupeGet(key, async () => {
      const { data } = await apiClient.get<StaffAssignment[]>('/staff/assignments', {
        params,
        timeout: STAFF_REQUEST_TIMEOUT_MS,
      });
      return data;
    });
  },

  getMyAssignments: () =>
    dedupeGet('assignments:me', async () => {
      const { data } = await apiClient.get<StaffAssignment[]>('/staff/assignments/me', {
        timeout: STAFF_REQUEST_TIMEOUT_MS,
      });
      return data;
    }),

  createAssignment: async (payload: {
    staffId: string;
    sectionId: string;
    subjectId?: string;
    isClassTeacher?: boolean;
  }) => {
    const { data } = await apiClient.post<StaffAssignment>('/staff/assignments', payload, {
      timeout: STAFF_REQUEST_TIMEOUT_MS,
    });
    clearStaffCache();
    return data;
  },

  deleteAssignment: async (id: string) => {
    await apiClient.delete(`/staff/assignments/${id}`, {
      timeout: STAFF_REQUEST_TIMEOUT_MS,
    });
    clearStaffCache();
  },
};
