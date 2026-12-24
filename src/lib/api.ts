let authToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setOnUnauthorized(cb: () => void): void {
  onUnauthorizedCallback = cb;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface ApiRequestOptions extends RequestInit {
  skipUnauthorizedCallback?: boolean;
}

const SKIP_UNAUTHORIZED_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/setup-admin',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/verify-email',
  '/api/auth/resend-verification',
  '/api/auth/verify-reset-token',
]);

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { skipUnauthorizedCallback, ...fetchOptions } = options;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...((fetchOptions.headers as Record<string, string>) || {}),
  };

  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const res = await fetch(path, {
    ...fetchOptions,
    credentials: 'include',
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (
      res.status === 401 &&
      onUnauthorizedCallback &&
      !skipUnauthorizedCallback &&
      !SKIP_UNAUTHORIZED_PATHS.has(path)
    ) {
      onUnauthorizedCallback();
    }
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.code);
  }
  return data as T;
}

function normalizeApiPath(p: string): string {
  return p.startsWith('/api/') ? p : `/api${p.startsWith('/') ? p : `/${p}`}`;
}

export const api = {
  get: <T>(path: string, options?: ApiRequestOptions) =>
    apiRequest<T>(normalizeApiPath(path), options),
  post: <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    apiRequest<T>(normalizeApiPath(path), {
      ...options,
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  put: <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
    apiRequest<T>(normalizeApiPath(path), {
      ...options,
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  del: <T>(path: string, options?: ApiRequestOptions) =>
    apiRequest<T>(normalizeApiPath(path), {
      ...options,
      method: 'DELETE',
    }),
};
