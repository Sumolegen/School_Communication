import {
  ClassSection,
  PaginatedResponse,
  ParentAccountRecord,
  SchoolClass,
  StudentRecord,
  StudentStatus,
} from '@/types';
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
    const schoolScope = tokenStorage.getSuperAdminSchoolId() ?? 'default';
    return `${json.sub ?? 'u'}_${json.schoolId ?? schoolScope}_${json.role ?? 'r'}`;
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

function clearStudentsCacheBySuffixes(suffixPrefixes: string[]): void {
  for (const key of memoryStudentsCache.keys()) {
    if (suffixPrefixes.some((p) => key.includes(`_${p}`))) {
      memoryStudentsCache.delete(key);
    }
  }
  Object.keys(localStorage).forEach((k) => {
    if (k.startsWith('sc_cache_students_') && suffixPrefixes.some((p) => k.includes(`_${p}`))) {
      localStorage.removeItem(k);
    }
  });
}

export function clearStudentsDataCache(): void {
  clearStudentsCacheBySuffixes(['students:', 'student:', 'parents']);
}

export function clearStudentsCache(): void {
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
  clearCache: clearStudentsCache,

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

  updateClass: async (id: string, payload: { name?: string; displayOrder?: number; isActive?: boolean }) => {
    const { data } = await apiClient.patch<SchoolClass>(`/students/classes/${id}`, payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsCache();
    return data;
  },

  assignSecretaryToClass: async (classId: string, staffId: string | null) => {
    const { data } = await apiClient.patch(`/students/classes/${classId}/secretary`, { staffId }, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsCache();
    return data;
  },

  promoteStudents: async (payload: { studentIds: string[]; targetSectionId: string }) => {
    const { data } = await apiClient.post<{
      promotedCount: number;
      targetSection: { id: string; name: string; className: string; academicYearName: string };
    }>('/students/classes/promote', payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsCache();
    return data;
  },

  createSection: async (payload: {
    classId: string;
    academicYearId?: string;
    name: string;
    classTeacherId?: string;
  }) => {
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

  getNextAdmissionNo: async () => {
    const { data } = await apiClient.get<{ admissionNo: string }>('/students/profiles/next-admission-no', {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    return data.admissionNo;
  },

  getCachedStudents: (params?: {
    classId?: string;
    sectionId?: string;
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const key = `students:${params?.page ?? 1}:${params?.limit ?? ''}:${params?.classId ?? ''}:${params?.sectionId ?? ''}:${params?.status ?? ''}:${params?.search ?? ''}`;
    const exact = readCachedStudentsData<PaginatedResponse<StudentRecord>>(key);
    if (exact) return exact;

    if (
      params?.limit === 100 &&
      !params?.classId &&
      !params?.sectionId &&
      !params?.status &&
      !params?.search &&
      (params?.page ?? 1) === 1
    ) {
      const pageOne = readCachedStudentsData<PaginatedResponse<StudentRecord>>('students:1:::::');
      if (pageOne && pageOne.meta.total <= pageOne.items.length) {
        return pageOne;
      }
    }
    return null;
  },

  listStudents: (params?: {
    classId?: string;
    sectionId?: string;
    academicYearId?: string;
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const key = `students:${params?.page ?? 1}:${params?.limit ?? ''}:${params?.classId ?? ''}:${params?.sectionId ?? ''}:${params?.status ?? ''}:${params?.search ?? ''}`;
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
    admissionNo?: string;
    fullName: string;
    sectionId: string;
    rollNo?: string;
    dateOfBirth?: string;
    gender?: string;
    bloodGroup?: string;
    guardianPhone?: string;
    parentFullName?: string;
    parentRelationship?: 'FATHER' | 'MOTHER' | 'GUARDIAN';
    parentPin?: string;
    address?: string;
    status?: StudentStatus;
  }) => {
    const { data } = await apiClient.post<
      StudentRecord & { generatedParentCredentials?: { phone: string; temporaryPin: string } | null }
    >('/students/profiles', payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsDataCache();
    return data;
  },

  updateStudent: async (
    id: string,
    payload: {
      fullName?: string;
      sectionId?: string;
      rollNo?: string;
      dateOfBirth?: string;
      gender?: string;
      bloodGroup?: string;
      guardianPhone?: string;
      address?: string;
      status?: StudentStatus;
      isActive?: boolean;
    },
  ) => {
    const { data } = await apiClient.patch<StudentRecord>(`/students/profiles/${id}`, payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsDataCache();
    return data;
  },

  getCachedParents: () => readCachedStudentsData<ParentOption[]>('parents'),

  listParents: () =>
    dedupeGet('parents', async () => {
      const { data } = await apiClient.get<PaginatedResponse<ParentAccountRecord>>('/parents', {
        params: { limit: 100 },
        timeout: STUDENT_REQUEST_TIMEOUT_MS,
      });
      const opts: ParentOption[] = data.items.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        phone: p.phone,
        email: p.email,
      }));
      writeCachedStudentsData('parents', opts);
      return opts;
    }),

  listParentAccounts: (params?: {
    search?: string;
    classId?: string;
    sectionId?: string;
    includeInactive?: boolean;
    page?: number;
    limit?: number;
  }) =>
    apiClient
      .get<PaginatedResponse<ParentAccountRecord>>('/parents', {
        params,
        timeout: STUDENT_REQUEST_TIMEOUT_MS,
      })
      .then((res) => res.data),

  createParentAccount: async (payload: {
    fullName: string;
    phone: string;
    email?: string;
    pinOrPassword?: string;
    studentIds: string[];
    relationship?: 'FATHER' | 'MOTHER' | 'GUARDIAN';
  }) => {
    const { data } = await apiClient.post<{
      parent: ParentAccountRecord;
      temporaryPin: string | null;
    }>('/parents', payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsDataCache();
    return data;
  },

  updateParentAccount: async (
    id: string,
    payload: {
      fullName?: string;
      phone?: string;
      email?: string;
      isActive?: boolean;
      newPinOrPassword?: string;
      addStudentIds?: string[];
      removeStudentIds?: string[];
      relationship?: 'FATHER' | 'MOTHER' | 'GUARDIAN';
    },
  ) => {
    const { data } = await apiClient.patch<ParentAccountRecord>(`/parents/${id}`, payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsDataCache();
    return data;
  },

  linkParent: async (
    studentId: string,
    payload: {
      parentPhone: string;
      parentFullName: string;
      relationship?: 'FATHER' | 'MOTHER' | 'GUARDIAN';
      parentPin?: string;
    },
  ) => {
    const { data } = await apiClient.post(`/students/profiles/${studentId}/parents`, payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    clearStudentsDataCache();
    return data;
  },
};
