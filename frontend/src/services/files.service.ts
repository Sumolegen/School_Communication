import { FileMeta } from '@/types';
import { compressImageIfNeeded, tokenStorage } from '@/utils';
import { apiClient } from './api';

const MAX_CACHED_BLOBS = 200;
const blobUrlCache = new Map<string, string>();
const inFlightDownloads = new Map<string, Promise<string>>();

function getBlobCacheKey(fileId: string): string {
  const token = tokenStorage.getAccessToken() ?? 'anon';
  return `${token.slice(-24)}::${fileId}`;
}

function storeBlobUrl(key: string, blobUrl: string): void {
  if (blobUrlCache.size >= MAX_CACHED_BLOBS && !blobUrlCache.has(key)) {
    const oldestKey = blobUrlCache.keys().next().value;
    if (oldestKey) {
      const oldestUrl = blobUrlCache.get(oldestKey);
      blobUrlCache.delete(oldestKey);
      if (oldestUrl) URL.revokeObjectURL(oldestUrl);
    }
  }
  blobUrlCache.set(key, blobUrl);
}

export const filesService = {
  upload: async (
    file: File,
    category: 'HOMEWORK' | 'CIRCULAR' | 'PHOTO' | 'ANNOUNCEMENT' | 'MESSAGE' | 'LOGO' | 'CLASS_UPDATE' | 'OTHER' = 'OTHER',
  ) => {
    const prepared = await compressImageIfNeeded(file);
    const formData = new FormData();
    formData.append('file', prepared);
    formData.append('category', category);

    const { data } = await apiClient.post<FileMeta>('/files/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    if (data?.id && prepared.type.startsWith('image/')) {
      storeBlobUrl(getBlobCacheKey(data.id), URL.createObjectURL(prepared));
    }
    return data;
  },

  getCachedBlobUrl: (fileId: string): string | undefined => {
    return blobUrlCache.get(getBlobCacheKey(fileId));
  },

  getDownloadBlobUrl: async (fileId: string, forceRefresh = false) => {
    const key = getBlobCacheKey(fileId);
    if (!forceRefresh) {
      const cached = blobUrlCache.get(key);
      if (cached) return cached;

      const existing = inFlightDownloads.get(key);
      if (existing) return existing;
    } else {
      const old = blobUrlCache.get(key);
      if (old) {
        blobUrlCache.delete(key);
        URL.revokeObjectURL(old);
      }
    }

    const promise = apiClient
      .get<Blob>(`/files/${fileId}/download`, { responseType: 'blob' })
      .then((response) => {
        const objectUrl = URL.createObjectURL(response.data);
        storeBlobUrl(key, objectUrl);
        return objectUrl;
      })
      .finally(() => {
        inFlightDownloads.delete(key);
      });

    inFlightDownloads.set(key, promise);
    return promise;
  },
};
