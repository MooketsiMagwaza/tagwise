// The gateway owns the HttpOnly cookies. No credentials in web storage.
const gateway = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export interface Choice {
  id: string;
  name: string;
}
export interface Line extends Choice {
  sku: string;
  unit: string;
  barcode: string | null;
  batch: string | null;
  expires_on: string | null;
  quantity: number;
  reorder_at: number;
}

export class CounterError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
let refreshing: Promise<unknown> | undefined;
export async function request<T>(path: string, body?: unknown, key?: string, retry = true): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  try {
    const response = await fetch(gateway + '/v1/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      mode: 'same-origin',
      cache: 'no-store',
      signal: abort.signal,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: JSON.stringify(body),
    });
    if (response.status === 401 && retry && !path.startsWith('auth/')) {
      refreshing ??= request('auth/refresh', {}, undefined, false).finally(() => {
        refreshing = undefined;
      });
      await refreshing;
      return request<T>(path, body, key, false);
    }
    if (response.status === 204 || (response.ok && path === 'auth/logout')) return undefined as T;
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        response.status === 401
          ? 'Sign in again or check your code.'
          : response.status === 403
            ? 'Your role cannot make this change.'
            : response.status === 429
              ? 'Too many requests. Wait a minute and try again.'
              : response.status >= 500
                ? 'Service unavailable. Try again.'
                : data?.error?.message || 'Check the details and try again.';
      throw new CounterError(response.status, message);
    }
    if (!data) throw new Error('No data');
    return data;
  } catch (error) {
    if (error instanceof CounterError) throw error;
    throw new CounterError(0, 'Cannot reach the register. Check your connection.');
  } finally {
    clearTimeout(timer);
  }
}
