import { ClassSection, PaginatedResponse, SchoolClass, StudentRecord } from '@/types';
import { readOfflineCache, saveOfflineCache, tokenStorage } from '@/utils';
import { apiClient } from './api';

const STUDENT_REQUEST_TIMEOUT_MS = 60000;
const inFlightGets = new Map<string, Promise<unknown>>();
const memoryStudentsCache = new Map<string, unknown>();

type ParentOption = { id: string; fullName: string; phone: string; email?: string | null };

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
    return `${json.sub ?? 'u'}_${json.schoolId ?? 'global'}_${json.role ?? 'r'}`;
  } catch {
    return token.slice(-16);
  }
}

function buildScopedKey(key: string): string {
  return `students_${getAuthCacheScope()}_${key}`;
}

function readCachedStudentsData<T>(key: string): T | null {
  const scoped = buildScopedKey(key);
  if (memoryStudentsCache.has(scoped)) {
    return memoryStudentsCache.get(scoped) as T;
  }
  const stored = readOfflineCache<T>(scoped);
  if (stored) {
    memoryStudentsCache.set(scoped, stored.data);
    return stored.data;
  }
  return null;
}

function writeCachedStudentsData<T>(key: string, data: T): void {
  const scoped = buildScopedKey(key);
  memoryStudentsCache.set(scoped, data);
  saveOfflineCache(scoped, data);
}

function clearStudentsCache(): void {
  memoryStudentsCache.clear();
  Object.keys(localStorage).forEach((k) => {
    if (k.startsWith('sc_cache_students_')) {
      localStorage.removeItem(k);
    }
  });
}

function dedupeGet<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const scoped = buildScopedKey(key);
  const existing = inFlightGets.get(scoped) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = fetcher().finally(() => {
    inFlightGets.delete(scoped);
  });
  inFlightGets.set(scoped, promise);
  return promise;
}

export const studentsService = {
  getCachedClasses: () => readCachedStudentsData<SchoolClass[]>('classes'),

  listClasses: () =>
    dedupeGet('classes', async () => {
      const { data } = await apiClient.get<SchoolClass[]>('/students/classes', {
        timeout: STUDENT_REQUEST_TIMEOUT_MS,
      });
      writeCachedStudentsData('classes', data);
      return data;
    }),

  getCachedSections: (): ClassSection[] | null => {
    const direct = readCachedStudentsData<ClassSection[]>('sections');
    if (direct) return direct;
    const clsList = readCachedStudentsData<SchoolClass[]>('classes');
    if (!clsList) return null;
    return clsList.flatMap((cls) =>
      (cls.sections ?? []).map((sec) => ({
        ...sec,
        schoolClass: sec.schoolClass ?? { id: cls.id, name: cls.name, displayOrder: cls.displayOrder },
      })),
    );
  },

  listSections: () =>
    dedupeGet('sections', async () => {
      const { data } = await apiClient.get<ClassSection[]>('/students/classes/sections', {
        timeout: STUDENT_REQUEST_TIMEOUT_MS,
      });
      writeCachedStudentsData('sections', data);
      return data;
    }),

  createClass: async (payload: { name: string; displayOrder?: number }) => {
    const { data } = await apiClient.post<SchoolClass>('/students/classes', payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsCache();
    return data;
  },
  createSection: async (payload: { classId: string; name: string; classTeacherId?: string }) => {
    const { data } = await apiClient.post<ClassSection>('/students/classes/sections', payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsCache();
    return data;
  },
  updateSection: async (id: string, payload: { name?: string; className?: string; classTeacherId?: string | null }) => {
    const { data } = await apiClient.patch<ClassSection>(`/students/classes/sections/${id}`, payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsCache();
    return data;
  },

  getCachedStudents: (params?: { sectionId?: string; search?: string; page?: number; limit?: number }) => {
    const key = `students:${params?.page ?? 1}:${params?.limit ?? ''}:${params?.sectionId ?? ''}:${params?.search ?? ''}`;
    const exact = readCachedStudentsData<PaginatedResponse<StudentRecord>>(key);
    if (exact) return exact;

    if (params?.limit === 100 && !params?.sectionId && !params?.search && (params?.page ?? 1) === 1) {
      const pageOne = readCachedStudentsData<PaginatedResponse<StudentRecord>>('students:1:::');
      if (pageOne && pageOne.meta.total <= pageOne.items.length) {
        return pageOne;
      }
    }
    return null;
  },

  listStudents: (params?: { sectionId?: string; search?: string; page?: number; limit?: number }) => {
    const key = `students:${params?.page ?? 1}:${params?.limit ?? ''}:${params?.sectionId ?? ''}:${params?.search ?? ''}`;
    return dedupeGet(key, async () => {
      const { data } = await apiClient.get<PaginatedResponse<StudentRecord>>('/students/profiles', {
        params,
        timeout: STUDENT_REQUEST_TIMEOUT_MS,
      });
      writeCachedStudentsData(key, data);
      return data;
    });
  },
  getStudent: (id: string) =>
    dedupeGet(`student:${id}`, async () => {
      const { data } = await apiClient.get<StudentRecord>(`/students/profiles/${id}`, {
        timeout: STUDENT_REQUEST_TIMEOUT_MS,
      });
      return data;
    }),
  createStudent: async (payload: {
    admissionNo: string;
    fullName: string;
    sectionId: string;
    rollNo?: string;
    gender?: string;
    bloodGroup?: string;
    guardianPhone?: string;
    parentFullName?: string;
    parentPin?: string;
    address?: string;
  }) => {
    const { data } = await apiClient.post<StudentRecord>('/students/profiles', payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsCache();
    return data;
  },
  updateStudent: async (
    id: string,
    payload: {
      fullName?: string;
      sectionId?: string;
      rollNo?: string;
      guardianPhone?: string;
      isActive?: boolean;
    },
  ) => {
    const { data } = await apiClient.patch<StudentRecord>(`/students/profiles/${id}`, payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsCache();
    return data;
  },

  getCachedParents: () => readCachedStudentsData<ParentOption[]>('parents'),

  listParents: () =>
    dedupeGet('parents', async () => {
      const { data } = await apiClient.get<PaginatedResponse<ParentOption>>('/users', {
        params: { roleCode: 'PARENT', limit: 100 },
        timeout: STUDENT_REQUEST_TIMEOUT_MS,
      });
      writeCachedStudentsData('parents', data.items);
      return data.items;
    }),
  linkParent: async (studentId: string, payload: {
    parentPhone: string;
    parentFullName: string;
    relationship?: 'FATHER' | 'MOTHER' | 'GUARDIAN';
    parentPin?: string;
  }) => {
    const { data } = await apiClient.post(`/students/profiles/${studentId}/parents`, payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsCache();
    return data;
  },
};
