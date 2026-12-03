import { ClassSection, PaginatedResponse, SchoolClass, StudentRecord } from '@/types';
import { apiClient } from './api';

const STUDENT_REQUEST_TIMEOUT_MS = 60000;
const inFlightGets = new Map<string, Promise<unknown>>();

function dedupeGet<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inFlightGets.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = fetcher().finally(() => {
    inFlightGets.delete(key);
  });
  inFlightGets.set(key, promise);
  return promise;
}

export const studentsService = {
  listClasses: () =>
    dedupeGet('classes', async () => {
      const { data } = await apiClient.get<SchoolClass[]>('/students/classes', {
        timeout: STUDENT_REQUEST_TIMEOUT_MS,
      });
      return data;
    }),
  listSections: () =>
    dedupeGet('sections', async () => {
      const { data } = await apiClient.get<ClassSection[]>('/students/classes/sections', {
        timeout: STUDENT_REQUEST_TIMEOUT_MS,
      });
      return data;
    }),
  createClass: async (payload: { name: string; displayOrder?: number }) => {
    const { data } = await apiClient.post<SchoolClass>('/students/classes', payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    return data;
  },
  createSection: async (payload: { classId: string; name: string; classTeacherId?: string }) => {
    const { data } = await apiClient.post<ClassSection>('/students/classes/sections', payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    return data;
  },
  updateSection: async (id: string, payload: { name?: string; className?: string; classTeacherId?: string | null }) => {
    const { data } = await apiClient.patch<ClassSection>(`/students/classes/sections/${id}`, payload, {
      timeout: STUDENT_REQUEST_TIMEOUT_MS,
    });
    return data;
  },
  listStudents: (params?: { sectionId?: string; search?: string; page?: number; limit?: number }) => {
    const key = `students:${params?.page ?? 1}:${params?.limit ?? ''}:${params?.sectionId ?? ''}:${params?.search ?? ''}`;
    return dedupeGet(key, async () => {
      const { data } = await apiClient.get<PaginatedResponse<StudentRecord>>('/students/profiles', {
        params,
        timeout: STUDENT_REQUEST_TIMEOUT_MS,
      });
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
    return data;
  },
  listParents: () =>
    dedupeGet('parents', async () => {
      const { data } = await apiClient.get<
        PaginatedResponse<{ id: string; fullName: string; phone: string; email?: string | null }>
      >('/users', {
        params: { roleCode: 'PARENT', limit: 100 },
        timeout: STUDENT_REQUEST_TIMEOUT_MS,
      });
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
    return data;
  },
};
