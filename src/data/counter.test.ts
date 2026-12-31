// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { logout, request, type Line, type StoreChoice } from './counter';
import { beginMovement, finishMovement, pendingMovement, submitMovement } from './movement';

const store: StoreChoice = {
  account_id: crypto.randomUUID(),
  id: crypto.randomUUID(),
  name: 'Test',
  role: 'owner',
};
const item: Line = {
  site_id: crypto.randomUUID(),
  id: crypto.randomUUID(),
  name: 'Gloves',
  sku: 'G-1',
  unit: 'box',
  barcode: null,
  batch: null,
  expires_on: null,
  quantity: 3,
  reorder_at: 1,
};

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('pending stock movements', () => {
  it('restores only for the original operator and store and refuses to overwrite', () => {
    const intent = beginMovement(store, item, -3);
    expect(pendingMovement(store)).toEqual(intent);
    expect(pendingMovement({ ...store, id: crypto.randomUUID() })).toBeUndefined();
    expect(pendingMovement({ ...store, account_id: crypto.randomUUID() })).toBeUndefined();
    expect(() => beginMovement(store, item, 1)).toThrow();
    finishMovement(store, { ...intent, key: crypto.randomUUID() });
    expect(pendingMovement(store)).toEqual(intent);
    finishMovement(store, intent);
    expect(pendingMovement(store)).toBeUndefined();
  });
  it('prevents dispatch when retry details cannot be stored', () => {
    vi.stubGlobal('sessionStorage', {
      getItem() {
        throw new Error('storage unavailable');
      },
    });
    expect(() => beginMovement(store, item, -1)).toThrow(/storage/);
  });
  it('refuses receipts for another line and preserves retry details', async () => {
    const intent = beginMovement(store, item, -1);
    vi.stubGlobal('fetch', async () => Response.json({ ...item, id: crypto.randomUUID() }));
    await expect(submitMovement(store, intent)).rejects.toMatchObject({ status: 0 });
    expect(pendingMovement(store)).toEqual(intent);
  });
  it('treats a receipt arriving after logout as unconfirmed', async () => {
    const intent = beginMovement(store, item, -1);
    let respond!: (r: Response) => void;
    const delayed = new Promise<Response>((resolve) => {
      respond = resolve;
    });
    vi.stubGlobal('fetch', (url: string) => (url.endsWith('/logout') ? Response.json({}) : delayed));
    const movement = submitMovement(store, intent);
    await logout();
    respond(Response.json({ ...item, quantity: 2 }));
    await expect(movement).rejects.toMatchObject({ status: 0 });
    expect(pendingMovement(store)).toEqual(intent);
  });
});

it('waits for a pending cookie rotation and blocks stale replay after sign-out', async () => {
  const calls: string[] = [];
  let respond!: (r: Response) => void;
  const delayed = new Promise<Response>((resolve) => {
    respond = resolve;
  });
  vi.stubGlobal('fetch', (url: string) => {
    calls.push(url.split('/v1/')[1]);
    if (url.endsWith('/refresh')) return delayed;
    return Response.json({}, { status: url.endsWith('/logout') ? 200 : 401 });
  });
  const req = request('workspaces');
  await vi.waitFor(() => expect(calls).toEqual(['workspaces', 'auth/refresh']));
  const done = logout();
  expect(calls).toHaveLength(2);
  respond(Response.json({}));
  await expect(req).rejects.toMatchObject({ status: 401 });
  await done;
  expect(calls).toEqual(['workspaces', 'auth/refresh', 'auth/logout']);
});
