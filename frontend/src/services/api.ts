import axios, { AxiosError, AxiosRequestConfig, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { APP_CONFIG } from '@/constants';
import { tokenStorage } from '@/utils';

export const apiClient = axios.create({
  baseURL: APP_CONFIG.API_BASE_URL,
  timeout: 45000,
});

const DEFAULT_GET_CACHE_TTL_MS = 60_000;
const NOTIFICATIONS_GET_CACHE_TTL_MS = 20_000;

interface CachedGetEntry {
  response: AxiosResponse;
  expiresAt: number;
}

const getResponseCache = new Map<string, CachedGetEntry>();
const inFlightGets = new Map<string, Promise<AxiosResponse>>();
let cacheEpoch = 0;

export function clearApiGetCache(): void {
  cacheEpoch += 1;
  getResponseCache.clear();
  inFlightGets.clear();
}

function shouldSkipGetCache(url: string, config?: AxiosRequestConfig): boolean {
  if (config?.responseType === 'blob' || config?.responseType === 'arraybuffer') return true;
  if (url.includes('/files/')) return true;
  const headers = config?.headers as Record<string, unknown> | undefined;
  if (headers?.['x-bypass-cache'] || headers?.['Cache-Control'] === 'no-cache') return true;
  return false;
}

function buildGetCacheKey(url: string, config?: AxiosRequestConfig): string {
  const token = tokenStorage.getAccessToken() ?? 'anon';
  const uri = apiClient.getUri({ url, params: config?.params });
  return `${token}::${uri}`;
}

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const method = (config.method ?? 'get').toLowerCase();
  if (method !== 'get') {
    clearApiGetCache();
  }
  const token = tokenStorage.getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let isRefreshing = false;
let pendingQueue: Array<(token: string | null) => void> = [];

function resolveQueue(token: string | null) {
  pendingQueue.forEach((cb) => cb(token));
  pendingQueue = [];
}

apiClient.interceptors.response.use(
  (response) => {
    const method = (response.config.method ?? 'get').toLowerCase();
    if (method !== 'get') {
      clearApiGetCache();
    }
    const body = response.data as { success?: boolean; data?: unknown };
    if (body && typeof body === 'object' && 'success' in body && 'data' in body) {
      response.data = body.data;
    }
    return response;
  },
  async (error: AxiosError<{ message?: string | string[] }>) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & {
      _retry?: boolean;
      _timeoutRetry?: boolean;
    };

    const isTimeoutOrNetwork =
      error.code === 'ECONNABORTED' || error.message?.toLowerCase().includes('timeout');
    if (
      isTimeoutOrNetwork &&
      originalRequest &&
      originalRequest.method?.toLowerCase() === 'get' &&
      !originalRequest._timeoutRetry
    ) {
      originalRequest._timeoutRetry = true;
      return apiClient(originalRequest);
    }

    if (error.response?.status === 401 && originalRequest && !originalRequest._retry) {
      const refreshToken = tokenStorage.getRefreshToken();
      if (!refreshToken || originalRequest.url?.includes('/auth/')) {
        tokenStorage.clearTokens();
        clearApiGetCache();
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          pendingQueue.push((newToken) => {
            if (!newToken) return reject(error);
            originalRequest.headers.Authorization = `Bearer ${newToken}`;
            resolve(apiClient(originalRequest));
          });
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const res = await axios.post(`${APP_CONFIG.API_BASE_URL}/auth/refresh`, { refreshToken });
        const payload = (res.data?.data ?? res.data) as { accessToken: string; refreshToken: string };
        tokenStorage.setTokens(payload.accessToken, payload.refreshToken);
        resolveQueue(payload.accessToken);
        originalRequest.headers.Authorization = `Bearer ${payload.accessToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        resolveQueue(null);
        tokenStorage.clearTokens();
        clearApiGetCache();
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  },
);

const originalGet = apiClient.get.bind(apiClient);
apiClient.get = (<T = unknown, R = AxiosResponse<T>, D = unknown>(
  url: string,
  config?: AxiosRequestConfig<D>,
): Promise<R> => {
  if (shouldSkipGetCache(url, config)) {
    return originalGet(url, config) as Promise<R>;
  }

  const key = buildGetCacheKey(url, config);
  const now = Date.now();
  const cached = getResponseCache.get(key);
  if (cached && cached.expiresAt > now) {
    return Promise.resolve({ ...cached.response } as unknown as R);
  }

  const existingInFlight = inFlightGets.get(key);
  if (existingInFlight) {
    return existingInFlight.then((res) => ({ ...res } as unknown as R));
  }

  const requestEpoch = cacheEpoch;
  const ttl = url.includes('/communication/notifications')
    ? NOTIFICATIONS_GET_CACHE_TTL_MS
    : DEFAULT_GET_CACHE_TTL_MS;

  const promise = originalGet<T, AxiosResponse<T>, D>(url, config) as Promise<AxiosResponse<T>>;
  const trackedPromise = promise
    .then((response) => {
      if (requestEpoch === cacheEpoch && response.status >= 200 && response.status < 300) {
        getResponseCache.set(key, {
          response,
          expiresAt: Date.now() + ttl,
        });
      }
      return response;
    })
    .finally(() => {
      inFlightGets.delete(key);
    });

  inFlightGets.set(key, trackedPromise);
  return trackedPromise as unknown as Promise<R>;
}) as typeof apiClient.get;

export function getApiErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (axios.isAxiosError(err)) {
    const msg = (err.response?.data as { message?: string | string[] } | undefined)?.message;
    if (Array.isArray(msg)) return msg.join(', ');
    if (typeof msg === 'string' && msg.trim()) return msg;
    if (err.message) return err.message;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}
