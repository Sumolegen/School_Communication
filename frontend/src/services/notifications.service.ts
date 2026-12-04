import { NotificationItem, PaginatedResponse, PriorityLevel } from '@/types';
import { apiClient } from './api';

export interface SentTeacherQueryItem {
  id: string;
  title: string;
  body: string;
  priority: PriorityLevel;
  createdAt: string;
  isRead: boolean;
  recipients: Array<{ id: string; fullName: string; role: string; isRead: boolean }>;
}

export const notificationsService = {
  list: async (params?: { unreadOnly?: boolean; priority?: PriorityLevel; page?: number; limit?: number }) => {
    const { data } = await apiClient.get<PaginatedResponse<NotificationItem> & { unreadCount: number }>(
      '/communication/notifications',
      { params },
    );
    return data;
  },

  getUnreadCount: async () => {
    const { data } = await apiClient.get<{ unreadCount: number }>('/communication/notifications/unread-count');
    return data;
  },

  sendTeacherQuery: async (payload: {
    subject: string;
    message: string;
    priority?: PriorityLevel;
    target?: 'ADMIN' | 'VICE_PRINCIPAL' | 'ALL_ADMIN';
  }) => {
    const { data } = await apiClient.post<{
      sentCount: number;
      title: string;
      recipients: Array<{ id: string; fullName: string; role: string }>;
    }>('/communication/notifications/teacher-queries', payload);
    return data;
  },

  listSentTeacherQueries: async () => {
    const { data } = await apiClient.get<SentTeacherQueryItem[]>('/communication/notifications/teacher-queries/sent');
    return data;
  },

  replyToTeacherQuery: async (id: string, reply: string) => {
    const { data } = await apiClient.post<{ repliedTo: string; notificationId: string }>(
      `/communication/notifications/${id}/reply`,
      { reply },
    );
    return data;
  },

  markRead: async (id: string) => {
    await apiClient.post(`/communication/notifications/${id}/read`);
  },

  markAllRead: async () => {
    await apiClient.post('/communication/notifications/read-all');
  },
};
