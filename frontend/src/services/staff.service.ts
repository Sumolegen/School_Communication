import { PaginatedResponse, StaffAssignment, StaffMember } from '@/types';
import { apiClient } from './api';

const STAFF_REQUEST_TIMEOUT_MS = 60000;
const inFlightStaffGets = new Map<string, Promise<unknown>>();

function dedupeGet<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inFlightStaffGets.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = fetcher().finally(() => {
    inFlightStaffGets.delete(key);
  });
  inFlightStaffGets.set(key, promise);
  return promise;
}

export const staffService = {
  listStaff: (params?: { search?: string; teachersOnly?: boolean; page?: number; limit?: number }) => {
    const key = `staff:${params?.page ?? 1}:${params?.limit ?? ''}:${params?.teachersOnly ?? ''}:${params?.search ?? ''}`;
    return dedupeGet(key, async () => {
      const { data } = await apiClient.get<PaginatedResponse<StaffMember>>('/staff', {
        params,
        timeout: STAFF_REQUEST_TIMEOUT_MS,
      });
      return data;
    });
  },

  createStaff: async (payload: {
    fullName: string;
    phone: string;
    email?: string;
    employeeCode: string;
    designation: string;
    qualification?: string;
    isTeacher?: boolean;
    pinOrPassword?: string;
  }) => {
    const { data } = await apiClient.post<StaffMember>('/staff', payload, {
      timeout: STAFF_REQUEST_TIMEOUT_MS,
    });
    return data;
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
    return data;
  },

  deleteAssignment: async (id: string) => {
    await apiClient.delete(`/staff/assignments/${id}`, {
      timeout: STAFF_REQUEST_TIMEOUT_MS,
    });
  },
};
