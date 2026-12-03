import {
  AttendancePerformanceResponse,
  ClassPerformanceItem,
  StudentAnalyticsResponse,
  SubjectPerformanceItem,
} from '@/types';
import { apiClient } from './api';

const ANALYTICS_REQUEST_TIMEOUT_MS = 60000;
const inFlightAnalyticsGets = new Map<string, Promise<unknown>>();

function dedupeGet<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inFlightAnalyticsGets.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = fetcher().finally(() => {
    inFlightAnalyticsGets.delete(key);
  });
  inFlightAnalyticsGets.set(key, promise);
  return promise;
}

export const analyticsService = {
  getStudentPerformance: (studentId?: string) =>
    dedupeGet(`student-perf:${studentId ?? ''}`, async () => {
      const { data } = await apiClient.get<StudentAnalyticsResponse>('/analytics/student-performance', {
        params: studentId ? { studentId } : undefined,
        timeout: ANALYTICS_REQUEST_TIMEOUT_MS,
      });
      return data;
    }),

  getSubjectPerformance: (sectionId?: string) =>
    dedupeGet(`subject-perf:${sectionId ?? ''}`, async () => {
      const { data } = await apiClient.get<SubjectPerformanceItem[]>('/analytics/subject-performance', {
        params: sectionId ? { sectionId } : undefined,
        timeout: ANALYTICS_REQUEST_TIMEOUT_MS,
      });
      return data;
    }),

  getClassPerformance: (examTermId?: string) =>
    dedupeGet(`class-perf:${examTermId ?? ''}`, async () => {
      const { data } = await apiClient.get<ClassPerformanceItem[]>('/analytics/class-performance', {
        params: examTermId ? { examTermId } : undefined,
        timeout: ANALYTICS_REQUEST_TIMEOUT_MS,
      });
      return data;
    }),

  getAttendancePerformance: (month?: string) =>
    dedupeGet(`attendance-perf:${month ?? ''}`, async () => {
      const { data } = await apiClient.get<AttendancePerformanceResponse>('/analytics/attendance-performance', {
        params: month ? { month } : undefined,
        timeout: ANALYTICS_REQUEST_TIMEOUT_MS,
      });
      return data;
    }),
};
