import {
  AttendancePerformanceResponse,
  ClassPerformanceItem,
  StudentAnalyticsResponse,
  SubjectPerformanceItem,
} from '@/types';
import { readOfflineCache, saveOfflineCache, tokenStorage } from '@/utils';
import { apiClient } from './api';

const ANALYTICS_REQUEST_TIMEOUT_MS = 60000;
const inFlightAnalyticsGets = new Map<string, Promise<unknown>>();
const memoryAnalyticsCache = new Map<string, unknown>();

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
  return `analytics_${getAuthCacheScope()}_${key}`;
}

function readCachedAnalytics<T>(key: string): T | null {
  const scoped = buildScopedKey(key);
  if (memoryAnalyticsCache.has(scoped)) {
    return memoryAnalyticsCache.get(scoped) as T;
  }
  const stored = readOfflineCache<T>(scoped);
  if (stored) {
    memoryAnalyticsCache.set(scoped, stored.data);
    return stored.data;
  }
  return null;
}

function writeCachedAnalytics<T>(key: string, data: T): void {
  const scoped = buildScopedKey(key);
  memoryAnalyticsCache.set(scoped, data);
  saveOfflineCache(scoped, data);
}

function dedupeGet<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const scoped = buildScopedKey(key);
  const existing = inFlightAnalyticsGets.get(scoped) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = fetcher().finally(() => {
    inFlightAnalyticsGets.delete(scoped);
  });
  inFlightAnalyticsGets.set(scoped, promise);
  return promise;
}

export const analyticsService = {
  getCachedStudentPerformance: (studentId?: string) =>
    readCachedAnalytics<StudentAnalyticsResponse>(`student-perf:${studentId ?? ''}`),

  getStudentPerformance: (studentId?: string) => {
    const key = `student-perf:${studentId ?? ''}`;
    return dedupeGet(key, async () => {
      const { data } = await apiClient.get<StudentAnalyticsResponse>('/analytics/student-performance', {
        params: studentId ? { studentId } : undefined,
        timeout: ANALYTICS_REQUEST_TIMEOUT_MS,
      });
      writeCachedAnalytics(key, data);
      return data;
    });
  },

  getCachedSubjectPerformance: (sectionId?: string) =>
    readCachedAnalytics<SubjectPerformanceItem[]>(`subject-perf:${sectionId ?? ''}`),

  getSubjectPerformance: (sectionId?: string) => {
    const key = `subject-perf:${sectionId ?? ''}`;
    return dedupeGet(key, async () => {
      const { data } = await apiClient.get<SubjectPerformanceItem[]>('/analytics/subject-performance', {
        params: sectionId ? { sectionId } : undefined,
        timeout: ANALYTICS_REQUEST_TIMEOUT_MS,
      });
      writeCachedAnalytics(key, data);
      return data;
    });
  },

  getCachedClassPerformance: (examTermId?: string) =>
    readCachedAnalytics<ClassPerformanceItem[]>(`class-perf:${examTermId ?? ''}`),

  getClassPerformance: (examTermId?: string) => {
    const key = `class-perf:${examTermId ?? ''}`;
    return dedupeGet(key, async () => {
      const { data } = await apiClient.get<ClassPerformanceItem[]>('/analytics/class-performance', {
        params: examTermId ? { examTermId } : undefined,
        timeout: ANALYTICS_REQUEST_TIMEOUT_MS,
      });
      writeCachedAnalytics(key, data);
      return data;
    });
  },

  getCachedAttendancePerformance: (month?: string) =>
    readCachedAnalytics<AttendancePerformanceResponse>(`attendance-perf:${month ?? ''}`),

  getAttendancePerformance: (month?: string) => {
    const key = `attendance-perf:${month ?? ''}`;
    return dedupeGet(key, async () => {
      const { data } = await apiClient.get<AttendancePerformanceResponse>('/analytics/attendance-performance', {
        params: month ? { month } : undefined,
        timeout: ANALYTICS_REQUEST_TIMEOUT_MS,
      });
      writeCachedAnalytics(key, data);
      return data;
    });
  },
};
