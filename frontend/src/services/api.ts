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
  path: string;
}

const getResponseCache = new Map<string, CachedGetEntry>();
const inFlightGets = new Map<string, { path: string; promise: Promise<AxiosResponse> }>();
const prefixInvalidatedSeq = new Map<string, number>();
let cacheEpoch = 0;
let mutationSeq = 0;

function normalizeEndpointPath(url?: string): string {
  if (!url) return '';
  let path = url.replace(/^https?:\/\/[^/]+/i, '').split('?')[0].split('#')[0];
  const basePath = APP_CONFIG.API_BASE_URL.replace(/^https?:\/\/[^/]+/i, '').replace(/\/+$/, '');
  if (basePath && basePath !== '/' && path.startsWith(basePath)) {
    path = path.slice(basePath.length);
  }
  if (!path.startsWith('/')) {
    path = `/${path}`;
  }
  return path;
}

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`) || (prefix.endsWith('-') && path.startsWith(prefix));
}

const MUTATION_INVALIDATION_RULES: Array<[string, string[] | null]> = [
  ['/files', []],
  ['/auth/refresh', []],
  ['/auth', null],
  ['/communication/notifications', ['/communication/notifications']],
  ['/communication/alerts', ['/communication/alerts', '/communication/notifications', '/dashboard', '/audit-logs']],
  ['/communication/class-updates', ['/communication/class-updates', '/communication/notifications', '/dashboard', '/audit-logs']],
  ['/communication/leave', ['/communication/leave', '/attendance', '/communication/notifications', '/dashboard', '/audit-logs']],
  ['/announcements', ['/announcements', '/communication/notifications', '/dashboard', '/audit-logs']],
  ['/events', ['/events', '/communication/notifications', '/dashboard', '/audit-logs']],
  ['/circulars', ['/circulars', '/communication/notifications', '/dashboard', '/audit-logs']],
  ['/gallery', ['/gallery', '/communication/notifications', '/audit-logs']],
  ['/messages', ['/messages', '/communication/notifications', '/dashboard']],
  ['/homework', ['/homework', '/communication/notifications', '/dashboard', '/audit-logs']],
  ['/attendance', ['/attendance', '/analytics', '/communication/notifications', '/dashboard', '/audit-logs']],
  ['/marks', ['/marks', '/academics/marks', '/academics/exams', '/academics/report-', '/analytics', '/communication/notifications', '/dashboard', '/audit-logs']],
  ['/academics/marks', ['/marks', '/academics/marks', '/academics/exams', '/academics/report-', '/analytics', '/communication/notifications', '/dashboard', '/audit-logs']],
  ['/academics/exams', ['/academics/exams', '/academics/assessments', '/marks', '/academics/marks', '/academics/report-', '/analytics', '/dashboard', '/audit-logs']],
  ['/academics/assessments', ['/academics/exams', '/academics/assessments', '/marks', '/academics/marks', '/academics/report-', '/analytics', '/dashboard', '/audit-logs']],
  ['/academics/grades', ['/academics/grades', '/marks', '/academics/marks', '/academics/report-', '/analytics', '/audit-logs']],
  ['/academics/subjects', ['/academics/subjects', '/academics/assessments', '/marks', '/academics/report-', '/timetable', '/staff', '/audit-logs']],
  ['/academics/academic-updates', ['/academics/academic-updates', '/communication/notifications', '/dashboard', '/audit-logs']],
  ['/academics', ['/academics', '/marks', '/analytics', '/dashboard', '/audit-logs']],
  ['/billing', ['/billing', '/dashboard', '/audit-logs']],
  ['/students/classes', ['/students', '/academics', '/attendance', '/billing', '/staff', '/parents', '/timetable', '/analytics', '/dashboard', '/audit-logs']],
  ['/students/profiles', ['/students/profiles', '/me/students', '/parents', '/attendance', '/marks', '/academics/report-', '/analytics', '/dashboard', '/audit-logs']],
  ['/parents', ['/parents', '/students/profiles', '/me/students', '/dashboard', '/audit-logs']],
  ['/staff', ['/staff', '/students/classes', '/timetable', '/academics', '/dashboard', '/audit-logs']],
  ['/timetable', ['/timetable', '/dashboard', '/audit-logs']],
  ['/school', ['/school', '/academic-years', '/auth/me', '/students/classes', '/dashboard', '/audit-logs']],
  ['/academic-years', ['/academic-years', '/school', '/auth/me', '/students/classes', '/dashboard', '/audit-logs']],
  ['/permissions', ['/permissions', '/auth/me', '/dashboard', '/audit-logs']],
  ['/users/me', ['/users/me', '/auth/me', '/staff', '/parents']],
];

function getInvalidatedPrefixes(path: string): string[] | null {
  for (const [pattern, targets] of MUTATION_INVALIDATION_RULES) {
    if (matchesPrefix(path, pattern)) {
      return targets;
    }
  }
  return null;
}

export function clearApiGetCache(): void {
  cacheEpoch += 1;
  getResponseCache.clear();
  inFlightGets.clear();
  prefixInvalidatedSeq.clear();
}

function invalidateGetCacheForMutation(url?: string): void {
  const path = normalizeEndpointPath(url);
  const targets = getInvalidatedPrefixes(path);
  if (targets === null) {
    clearApiGetCache();
    return;
  }
  if (targets.length === 0) {
    return;
  }

  mutationSeq += 1;
  const seq = mutationSeq;
  for (const target of targets) {
    prefixInvalidatedSeq.set(target, seq);
  }
  for (const [key, entry] of getResponseCache.entries()) {
    if (targets.some((prefix) => matchesPrefix(entry.path, prefix))) {
      getResponseCache.delete(key);
    }
  }
  for (const [key, inflight] of inFlightGets.entries()) {
    if (targets.some((prefix) => matchesPrefix(inflight.path, prefix))) {
      inFlightGets.delete(key);
    }
  }
}

function wasPathInvalidatedSince(path: string, startSeq: number): boolean {
  for (const [prefix, seq] of prefixInvalidatedSeq.entries()) {
    if (seq > startSeq && matchesPrefix(path, prefix)) {
      return true;
    }
  }
  return false;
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
  const schoolScope = tokenStorage.getSuperAdminSchoolId() ?? 'default';
  const uri = apiClient.getUri({ url, params: config?.params });
  return `${token}::${schoolScope}::${uri}`;
}

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const method = (config.method ?? 'get').toLowerCase();
  if (method !== 'get') {
    invalidateGetCacheForMutation(config.url);
  }
  const token = tokenStorage.getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const superAdminSchoolId = tokenStorage.getSuperAdminSchoolId();
  if (superAdminSchoolId) {
    const hasExplicitHeader =
      typeof config.headers.get === 'function'
        ? Boolean(config.headers.get('x-school-id'))
        : Boolean(config.headers['x-school-id']);
    if (!hasExplicitHeader) {
      if (typeof config.headers.set === 'function') {
        config.headers.set('x-school-id', superAdminSchoolId);
      } else {
        config.headers['x-school-id'] = superAdminSchoolId;
      }
    }
  }
  return config;
});

export const AUTH_EXPIRED_EVENT = 'sc:auth-expired';

const PUBLIC_AUTH_PATHS = ['/auth/login', '/auth/signup', '/auth/signup-school', '/auth/request-otp', '/auth/verify-otp'];

function isPublicAuthPath(url?: string): boolean {
  if (!url) return false;
  return PUBLIC_AUTH_PATHS.some((path) => url.includes(path));
}

function expireLocalAuthSession(): void {
  tokenStorage.clearTokens();
  clearApiGetCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
  }
}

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
      invalidateGetCacheForMutation(response.config.url);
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

    const status = error.response?.status;
    const isTransientRetryable =
      error.code === 'ECONNABORTED' ||
      error.message?.toLowerCase().includes('timeout') ||
      status === 503;

    if (
      isTransientRetryable &&
      originalRequest &&
      originalRequest.method?.toLowerCase() === 'get' &&
      !originalRequest._timeoutRetry
    ) {
      originalRequest._timeoutRetry = true;
      if (status === 503) {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
      }
      return apiClient(originalRequest);
    }

    if (status === 401 && originalRequest && !originalRequest._retry) {
      if (isPublicAuthPath(originalRequest.url)) {
        return Promise.reject(error);
      }

      const refreshToken = tokenStorage.getRefreshToken();
      if (!refreshToken || originalRequest.url?.includes('/auth/refresh')) {
        expireLocalAuthSession();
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
        const res = await axios.post(`${APP_CONFIG.API_BASE_URL}/auth/refresh`, { refreshToken }, { timeout: 15000 });
        const payload = (res.data?.data ?? res.data) as { accessToken: string; refreshToken: string };
        tokenStorage.setTokens(payload.accessToken, payload.refreshToken);
        resolveQueue(payload.accessToken);
        originalRequest.headers.Authorization = `Bearer ${payload.accessToken}`;
        return apiClient(originalRequest);
      } catch (refreshError) {
        resolveQueue(null);
        const refreshStatus = axios.isAxiosError(refreshError) ? refreshError.response?.status : undefined;
        if (refreshStatus === 401 || refreshStatus === 403 || !refreshStatus) {
          expireLocalAuthSession();
        }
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
  const path = normalizeEndpointPath(apiClient.getUri({ url, params: config?.params }));
  const now = Date.now();
  const cached = getResponseCache.get(key);
  if (cached && cached.expiresAt > now) {
    return Promise.resolve({ ...cached.response } as unknown as R);
  }

  const existingInFlight = inFlightGets.get(key);
  if (existingInFlight) {
    return existingInFlight.promise.then((res) => ({ ...res } as unknown as R));
  }

  const requestEpoch = cacheEpoch;
  const startSeq = mutationSeq;
  const ttl = url.includes('/communication/notifications')
    ? NOTIFICATIONS_GET_CACHE_TTL_MS
    : DEFAULT_GET_CACHE_TTL_MS;

  const promise = originalGet<T, AxiosResponse<T>, D>(url, config) as Promise<AxiosResponse<T>>;
  const trackedPromise = promise
    .then((response) => {
      if (
        requestEpoch === cacheEpoch &&
        !wasPathInvalidatedSince(path, startSeq) &&
        response.status >= 200 &&
        response.status < 300
      ) {
        getResponseCache.set(key, {
          response,
          expiresAt: Date.now() + ttl,
          path,
        });
      }
      return response;
    })
    .finally(() => {
      if (inFlightGets.get(key)?.promise === trackedPromise) {
        inFlightGets.delete(key);
      }
    });

  inFlightGets.set(key, { path, promise: trackedPromise });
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
