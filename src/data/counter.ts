import type { Role } from './types';

// The gateway owns the HttpOnly cookies. No credentials in web storage.
const gateway = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export interface Choice {
  id: string;
  name: string;
}
export interface StoreChoice extends Choice {
  account_id: string;
  role: Role;
}
export interface Line extends Choice {
  site_id: string;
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
let signingOut = false;
let generation = 0;
const ended = new EventTarget();
const channel =
  typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('tagwise-counter-session')
    : undefined;

function endSession() {
  generation++;
  ended.dispatchEvent(new Event('end'));
}
channel?.addEventListener('message', endSession);

export function onSessionEnd(reset: () => void) {
  ended.addEventListener('end', reset);
  return () => ended.removeEventListener('end', reset);
}

// Cookies are shared by tabs. On browsers with Web Locks, a delayed
// refresh in another tab must finish before logout clears its cookies.
function changeCookies<T>(work: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request('tagwise-counter-session', work) : work();
}

// Let an already dispatched refresh finish setting its cookies before
// clearing them. No old request may start a refresh or replay after logout.
export async function logout() {
  signingOut = true;
  generation++;
  try {
    await refreshing?.catch(() => undefined);
    await changeCookies(() => send('auth/logout', {}));
    endSession();
    channel?.postMessage('logout');
  } finally {
    signingOut = false;
  }
}

export async function request<T>(path: string, body?: unknown, key?: string): Promise<T> {
  const start = generation;
  const checkSession = () => {
    if (signingOut || start !== generation) throw new CounterError(401, 'Session changed. Sign in again.');
  };
  checkSession();
  const auth = path.startsWith('auth/');
  try {
    let data: T;
    try {
      data =
        path === 'auth/otp/verify'
          ? await changeCookies(() => {
              checkSession();
              return send<T>(path, body, key);
            })
          : await send<T>(path, body, key);
    } catch (error) {
      if (auth || !(error instanceof CounterError) || error.status !== 401) throw error;
      checkSession();
      refreshing ??= changeCookies(() => {
        checkSession();
        return send('auth/refresh', {});
      }).finally(() => {
        refreshing = undefined;
      });
      await refreshing;
      checkSession();
      data = await send<T>(path, body, key);
    }
    // A successful response may arrive after a different tab signs out.
    // The operator never saw it. Keep its intent for explicit recovery.
    if (start !== generation || signingOut) throw new CounterError(0, 'Session changed before confirmation.');
    if (path === 'auth/otp/verify') channel?.postMessage('changed');
    return data;
  } catch (error) {
    if (!auth && start === generation && error instanceof CounterError && error.status === 401) endSession();
    throw error;
  }
}

async function send<T>(path: string, body?: unknown, key?: string): Promise<T> {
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
