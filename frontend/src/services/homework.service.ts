import { HomeworkItem, PaginatedResponse } from '@/types';
import { readOfflineCache, saveOfflineCache } from '@/utils';
import { apiClient } from './api';

function clearHomeworkCache(): void {
  Object.keys(localStorage).forEach((key) => {
    if (key.startsWith('sc_cache_homework_')) {
      localStorage.removeItem(key);
    }
  });
}

export const homeworkService = {
  list: async (
    params?: { sectionId?: string; subjectId?: string; studentId?: string; date?: string; page?: number },
    options?: { scopeKey?: string },
  ) => {
    const cacheParts = [
      options?.scopeKey ?? 'anon',
      params?.studentId ?? params?.sectionId ?? 'all',
      params?.subjectId ?? 'all-subjects',
      params?.date ?? 'all-dates',
      String(params?.page ?? 1),
    ];
    const cacheKey = `homework_${cacheParts.join('_')}`;
    try {
      const { data } = await apiClient.get<PaginatedResponse<HomeworkItem>>('/homework', { params });
      saveOfflineCache(cacheKey, data);
      return { data, fromOfflineCache: false };
    } catch (err) {
      const cached = readOfflineCache<PaginatedResponse<HomeworkItem>>(cacheKey, 14);
      if (cached) {
        return { data: cached.data, fromOfflineCache: true, cachedAt: cached.savedAt };
      }
      throw err;
    }
  },

  create: async (payload: {
    sectionId: string;
    subjectId: string;
    title: string;
    instructions: string;
    assignedDate?: string;
    dueDate: string;
    attachmentFileIds?: string[];
    externalLinks?: Array<{ label: string; url: string }>;
  }) => {
    const { data } = await apiClient.post<HomeworkItem>('/homework', payload);
    clearHomeworkCache();
    return data;
  },

  update: async (
    id: string,
    payload: {
      sectionId?: string;
      subjectId?: string;
      title?: string;
      instructions?: string;
      dueDate?: string;
      attachmentFileIds?: string[];
      externalLinks?: Array<{ label: string; url: string }>;
    },
  ) => {
    const { data } = await apiClient.patch<HomeworkItem>(`/homework/${id}`, payload);
    clearHomeworkCache();
    return data;
  },

  remove: async (id: string) => {
    await apiClient.delete(`/homework/${id}`);
    clearHomeworkCache();
  },
};
