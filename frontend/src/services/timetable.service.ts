import { DayOfWeek, TimetableEntryItem } from '@/types';
import { readOfflineCache, saveOfflineCache } from '@/utils';
import { apiClient } from './api';

function clearTimetableCache(): void {
  Object.keys(localStorage).forEach((key) => {
    if (key.startsWith('sc_cache_timetable_')) {
      localStorage.removeItem(key);
    }
  });
}

export const timetableService = {
  getSchedule: async (params?: { sectionId?: string; teacherStaffId?: string; scope?: 'SECTION' | 'MY_SCHEDULE' }) => {
    const query: Record<string, string> = {};
    if (params?.sectionId) query.sectionId = params.sectionId;
    if (params?.teacherStaffId) query.teacherStaffId = params.teacherStaffId;
    if (params?.scope) query.scope = params.scope;

    const cacheKey = `timetable_${params?.scope ?? 'SECTION'}_${params?.sectionId ?? 'all'}_${params?.teacherStaffId ?? 'all'}`;
    try {
      const { data } = await apiClient.get<TimetableEntryItem[]>('/timetable', {
        params: Object.keys(query).length ? query : undefined,
      });
      saveOfflineCache(cacheKey, data);
      return data;
    } catch (err) {
      const cached = readOfflineCache<TimetableEntryItem[]>(cacheKey, 14);
      if (cached) return cached.data;
      throw err;
    }
  },

  upsertEntry: async (payload: {
    sectionId: string;
    dayOfWeek: DayOfWeek;
    periodNo: number;
    startTime: string;
    endTime: string;
    subjectId: string;
    teacherStaffId: string;
  }) => {
    const { data } = await apiClient.post<TimetableEntryItem>('/timetable', payload);
    clearTimetableCache();
    return data;
  },

  removeEntry: async (id: string) => {
    await apiClient.delete(`/timetable/${id}`);
    clearTimetableCache();
  },
};
