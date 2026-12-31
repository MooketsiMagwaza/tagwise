import { CounterError, request, type Line, type StoreChoice } from './counter';

// This is one unconfirmed intent per operator and store in this tab.
// Never store credentials or customer records. Never submit on page load.
export interface Intent {
  site: string;
  line: string;
  delta: number;
  key: string;
}

const slot = (store: StoreChoice) => 'tw:movement:' + store.account_id + ':' + store.id;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export function pendingMovement(store: StoreChoice): Intent | undefined {
  try {
    const raw = sessionStorage.getItem(slot(store));
    if (!raw) return;
    const intent: Intent = JSON.parse(raw);
    if (
      uuid.test(intent.site) &&
      uuid.test(intent.line) &&
      uuid.test(intent.key) &&
      Number.isInteger(intent.delta) &&
      intent.delta !== 0 &&
      Math.abs(intent.delta) <= 1000000
    )
      return intent;
  } catch {
    // beginMovement will refuse to overwrite unreadable storage.
  }
}

export function beginMovement(store: StoreChoice, row: Line, delta: number): Intent {
  if (!crypto.randomUUID) throw new Error('Open the counter over HTTPS before changing stock.');
  const intent = { site: row.site_id, line: row.id, delta, key: crypto.randomUUID() };
  try {
    if (sessionStorage.getItem(slot(store))) {
      throw new Error('Unresolved movement');
    }
    sessionStorage.setItem(slot(store), JSON.stringify(intent));
  } catch {
    throw new Error('Cannot save the retry details. Check tab storage and reload before changing stock.');
  }
  return intent;
}

export async function submitMovement(store: StoreChoice, intent: Intent): Promise<Line> {
  const { line, delta, key } = intent;
  const path = 'workspaces/' + store.id + '/stock/' + line + '/adjust';
  const body = { delta, reason: 'Stock counter', operator_id: store.account_id };
  const result = await request<Line>(path, body, key);
  if (result?.id !== line || result.site_id !== intent.site || !Number.isInteger(result.quantity)) {
    throw new CounterError(0, 'Incomplete receipt.');
  }
  return result;
}

export function finishMovement(store: StoreChoice, intent: Intent) {
  if (pendingMovement(store)?.key === intent.key) sessionStorage.removeItem(slot(store));
}
