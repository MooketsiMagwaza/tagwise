import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, CheckCircle2, Minus, Plus, RefreshCw, Search } from 'lucide-react';
import { Button, IconButton, Modal, Segmented, SelectField, TextField } from '../../ui';
import { CounterError, request, type Choice, type Line, type StoreChoice } from '../../data/counter';
import {
  beginMovement,
  finishMovement,
  pendingMovement,
  submitMovement,
  type Intent,
} from '../../data/movement';
import { can } from '../../data/permissions';
import { shortDate } from '../../lib/format';
import styles from './Counter.module.css';

const CameraReader = lazy(() => import('../scan/Scanner').then(({ Scanner }) => ({ default: Scanner })));
const pageSize = 25;
const filters = [
  { value: 'all', label: 'All stock' },
  { value: 'low', label: 'Low stock' },
  { value: 'expired', label: 'Expired' },
  { value: 'expiring', label: 'Expiring in 60 days' },
];

function localDate() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-');
}

export type MovementLock = 'saving' | 'pending' | undefined;
type LockProps = { lock: MovementLock; setLock: (lock: MovementLock) => void };

export function Register({ workspace, lock, setLock }: { workspace: StoreChoice } & LockProps) {
  const base = 'workspaces/' + workspace.id;
  const canAdjust = can(workspace.role, 'stock.adjust');
  const [resume, setResume] = useState(() => (canAdjust ? pendingMovement(workspace) : undefined));
  const [sites, setSites] = useState<Choice[]>([]);
  const [site, setSite] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    request<Choice[]>(base + '/sites')
      .then((rows) => {
        if (!active) return;
        setSites(rows);
        const pending = canAdjust ? pendingMovement(workspace) : undefined;
        if (pending && !rows.some((s) => s.id === pending.site)) {
          setError(
            'The site for your pending movement is unavailable. Ask the store administrator to check it.',
          );
          return;
        }
        setSite(pending?.site ?? rows[0]?.id ?? '');
        if (!rows.length) setError('This store has no site. Ask the administrator to add one.');
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [base, retry, canAdjust, workspace]);
  return (
    <>
      <div className={styles.heading}>
        <div>
          <h1>Stock counter</h1>
          <p>
            {workspace.name}
            {sites.length === 1 && ' · ' + sites[0].name}
            {!canAdjust && ' · Read only'}
          </p>
        </div>
        {sites.length > 1 && (
          <SelectField
            label="Site"
            disabled={!!lock || !!resume}
            options={sites.map((s) => ({ value: s.id, label: s.name }))}
            value={site}
            onChange={(e) => setSite(e.target.value)}
          />
        )}
      </div>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <Button
            onClick={() => {
              setError('');
              setRetry(retry + 1);
            }}
          >
            Retry
          </Button>
        </>
      ) : site ? (
        <Stock
          key={site}
          store={workspace}
          site={site}
          siteName={sites.find((s) => s.id === site)?.name ?? ''}
          lock={lock}
          setLock={setLock}
          resume={resume}
          clearResume={() => setResume(undefined)}
        />
      ) : (
        <p role="status">Loading sites…</p>
      )}
    </>
  );
}

function Stock({
  store,
  site,
  siteName,
  lock,
  setLock,
  resume,
  clearResume,
}: {
  store: StoreChoice;
  site: string;
  siteName: string;
  resume?: Intent;
  clearResume: () => void;
} & LockProps) {
  const base = 'workspaces/' + store.id;
  const canAdjust = can(store.role, 'stock.adjust');
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState({ search: '', offset: 0, scan: false, filter: 'all' });
  const [rows, setRows] = useState<Line[]>([]);
  const [selected, setSelected] = useState<Line>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [dialog, setDialog] = useState<'camera' | 'add' | 'history'>();
  const list = useRef<HTMLElement>(null);
  const search = useRef<HTMLFormElement>(null);
  const returnToSearch = useRef(false);
  const stock = base + '/stock';
  const today = localDate();
  useEffect(() => {
    let active = true;
    list.current?.scrollTo(0, 0);
    setLoading(true);
    setError('');
    const params = new URLSearchParams({
      site_id: site,
      search: query.search,
      offset: String(query.offset),
      filter: query.filter,
      today,
    });
    if (resume) params.set('line_id', resume.line);
    request<Line[]>(stock + '?' + params)
      .then((items) => {
        if (!active) return;
        setRows(items);
        if (resume) {
          const match = items.find((line) => line.id === resume.line && line.site_id === site);
          if (!match)
            throw new Error('The pending item is missing. Ask the store administrator to check Activity.');
          setSelected(match);
        } else if (query.scan) {
          const matches = items.filter(
            (row) => row.sku.toLowerCase() === query.search.toLowerCase() || row.barcode === query.search,
          );
          if (matches.length === 1) setSelected(matches[0]);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query, site, stock, today, resume]);

  function find(code: string, filter = 'all') {
    setTerm(code);
    setQuery({ search: code.trim(), offset: 0, scan: !!code.trim(), filter });
    setSelected(undefined);
    setNote('');
    setDialog(undefined);
  }

  function page(offset: number) {
    setSelected(undefined);
    setNote('');
    setTerm(query.search);
    setQuery({ ...query, offset, scan: false });
    list.current?.focus();
  }

  // Select the previous term so a scanner typing the next code replaces it.
  // A saved movement releases its lock when the editor unmounts.
  useEffect(() => {
    if (!returnToSearch.current || selected || lock) return;
    returnToSearch.current = false;
    const input = search.current?.querySelector('input');
    input?.focus();
    input?.select();
  }, [selected, lock]);

  function back() {
    returnToSearch.current = true;
    setSelected(undefined);
  }

  if (resume && !selected) {
    return error ? (
      <>
        <p role="alert">{error}</p>
        <Button onClick={() => setQuery({ ...query })}>Retry lookup</Button>
      </>
    ) : (
      <p role="status">Checking your unconfirmed movement…</p>
    );
  }

  return (
    <>
      <div className={styles.tools}>
        <form
          ref={search}
          className={styles.search}
          onSubmit={(event) => {
            event.preventDefault();
            if (lock) return;
            event.currentTarget.querySelector('input')?.select();
            find(term);
          }}
        >
          <TextField
            label="Search or scan"
            disabled={!!lock}
            autoComplete="off"
            enterKeyHint="search"
            type="search"
            placeholder="Name, SKU, barcode, batch"
            value={term}
            maxLength={160}
            onChange={(e) => setTerm(e.target.value)}
          />
          <IconButton label="Search" type="submit" disabled={!!lock}>
            <Search />
          </IconButton>
          <IconButton label="Open camera" disabled={!!lock} onClick={() => setDialog('camera')}>
            <Camera />
          </IconButton>
        </form>
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => setDialog('history')}>
            Activity
          </Button>
          {canAdjust && (
            <Button icon={<Plus size={18} />} disabled={!!lock} onClick={() => setDialog('add')}>
              Add item
            </Button>
          )}
        </div>
      </div>
      {note && (
        <p role="status" className={styles.receipt}>
          <CheckCircle2 size={20} />
          {note}
        </p>
      )}
      <div className={styles.columns}>
        <section ref={list} tabIndex={-1} aria-label="Stock list" className={styles.list}>
          <div className={styles.bar}>
            <SelectField
              label="Show stock"
              options={filters}
              value={query.filter}
              disabled={!!lock}
              onChange={(event) => find('', event.target.value)}
            />
            <IconButton
              variant="plain"
              label="Refresh stock"
              disabled={!!lock || loading}
              onClick={() => {
                setSelected(undefined);
                setQuery({ ...query, scan: false });
              }}
            >
              <RefreshCw size={18} />
            </IconButton>
          </div>
          {query.search && (
            <div className={styles.bar}>
              <h2>Results for “{query.search}”</h2>
              <Button variant="ghost" disabled={!!lock} onClick={() => find('')}>
                Clear
              </Button>
            </div>
          )}
          {loading ? (
            <p role="status">Checking stock…</p>
          ) : error ? (
            <p role="alert">{error}</p>
          ) : (
            <>
              {rows.length === 0 && (
                <p role="status">
                  {query.offset
                    ? 'End of the list.'
                    : query.search
                      ? 'No matches. Check the code or clear the search.'
                      : query.filter !== 'all'
                        ? 'No items match this filter. Choose All stock to see the full list.'
                        : canAdjust
                          ? 'Add an item, then receive the first delivery.'
                          : 'No stock lines at this site.'}
                </p>
              )}
              {rows.map((row) => (
                <button
                  key={row.id}
                  className={styles.line}
                  disabled={!!lock}
                  aria-pressed={selected?.id === row.id}
                  onClick={() => {
                    setSelected(row);
                    setNote('');
                  }}
                >
                  <span>
                    <strong>{row.name}</strong>
                    <small>
                      {row.sku}
                      {row.batch && ' · ' + row.batch}
                      {row.expires_on && (
                        <span className={row.expires_on < today ? styles.warning : undefined}>
                          {row.expires_on < today ? ' · Expired ' : ' · '}
                          {shortDate(row.expires_on)}
                        </span>
                      )}
                    </small>
                  </span>
                  <span className={styles.amount}>
                    <strong>{row.quantity}</strong>
                    <small>{row.unit}</small>
                    {row.quantity <= row.reorder_at && <small className={styles.warning}>Low stock</small>}
                  </span>
                </button>
              ))}
              {(query.offset > 0 || rows.length === pageSize) && (
                <div className={styles.bar + ' ' + styles.pages}>
                  <Button
                    variant="secondary"
                    disabled={!!lock || !query.offset}
                    onClick={() => page(query.offset - pageSize)}
                  >
                    Previous
                  </Button>
                  <span>Page {query.offset / pageSize + 1}</span>
                  <Button
                    variant="secondary"
                    disabled={!!lock || rows.length < pageSize}
                    onClick={() => page(query.offset + pageSize)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
        {selected ? (
          <Movement
            key={selected.id}
            row={selected}
            store={store}
            resume={resume}
            clearResume={clearResume}
            setLock={setLock}
            onClose={back}
            onSaved={(line, delta) => {
              setNote(
                line.name +
                  ' · ' +
                  (delta > 0 ? 'Received ' : 'Issued ') +
                  Math.abs(delta) +
                  ' · ' +
                  line.quantity +
                  ' on hand',
              );
              setQuery({ ...query, scan: false });
              back();
            }}
          />
        ) : (
          <aside className={styles.hint}>
            <Search size={32} aria-hidden />
            <h2>Choose an item</h2>
            <p>
              {canAdjust
                ? 'Scan a barcode or select a row to receive or issue stock.'
                : 'Scan a barcode or select an item to check stock.'}
            </p>
          </aside>
        )}
      </div>
      {dialog === 'camera' && (
        <Modal title="Scan barcode" onClose={() => setDialog(undefined)}>
          <Suspense fallback="Opening camera…">
            <CameraReader onScan={find} />
          </Suspense>
        </Modal>
      )}
      {dialog === 'add' && (
        <AddItem
          site={site}
          stock={stock}
          onClose={() => setDialog(undefined)}
          onSaved={(item) => {
            find(item.sku);
            setSelected(item);
            setNote('Item added. Receive the first delivery.');
          }}
        />
      )}
      {dialog === 'history' && (
        <Activity base={base} site={site} siteName={siteName} onClose={() => setDialog(undefined)} />
      )}
    </>
  );
}

function Movement({
  row,
  store,
  resume,
  clearResume,
  setLock,
  onClose,
  onSaved,
}: {
  row: Line;
  store: StoreChoice;
  resume?: Intent;
  clearResume: () => void;
  setLock: LockProps['setLock'];
  onClose: () => void;
  onSaved: (row: Line, delta: number) => void;
}) {
  const [quantity, setQuantity] = useState(String(Math.abs(resume?.delta ?? 1)));
  const [mode, setMode] = useState<'issue' | 'receive'>(
    (resume ? resume.delta < 0 : row.quantity > 0) ? 'issue' : 'receive',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(resume ? 'No receipt yet. Check this movement before retrying.' : '');
  const [pending, setPending] = useState<Intent | undefined>(resume);
  const amount = Number(quantity);
  const delta = mode === 'receive' ? amount : -amount;
  const expired = row.expires_on && row.expires_on < localDate();
  const valid =
    !!pending || (Number.isInteger(amount) && amount > 0 && amount <= 1000000 && row.quantity + delta >= 0);
  const locked = busy || !!pending;
  const title = useRef<HTMLHeadingElement>(null);
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const target = message.current ?? title.current;
    target?.focus();
    target?.closest('section')?.scrollIntoView({ block: 'nearest' });
  }, [error]);
  useEffect(() => {
    setLock(busy ? 'saving' : pending ? 'pending' : undefined);
    return () => setLock(undefined);
  }, [busy, pending, setLock]);
  async function save() {
    if (busy || !valid) return;
    setBusy(true);
    setError('');
    let intent = pending;
    try {
      intent ??= beginMovement(store, row, delta);
      const item = await submitMovement(store, intent);
      finishMovement(store, intent);
      clearResume();
      onSaved(item, intent.delta);
    } catch (e) {
      if (!intent) {
        setError((e as Error).message);
        return;
      }
      const status = e instanceof CounterError ? e.status : 0;
      // A throttled or expired retry says nothing about the first attempt.
      // A definitive stock rejection (e.g. insufficient quantity) does.
      const uncertain =
        !status || status === 408 || status >= 500 || (!!pending && ![400, 409, 422].includes(status));
      if (uncertain) {
        setPending(intent);
        setError(
          status === 429 || status === 403
            ? (e as Error).message
            : 'No receipt yet. Retry this same movement to check whether it was saved.',
        );
      } else {
        finishMovement(store, intent);
        clearResume();
        setPending(undefined);
        setError((e as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={styles.record}
      aria-label="Stock movement"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !locked) onClose();
      }}
    >
      <div className={styles.bar}>
        <h2 tabIndex={-1} ref={title}>
          {row.name}
        </h2>
        <Button variant="ghost" disabled={locked} onClick={onClose}>
          Close
        </Button>
      </div>
      <p>
        {row.sku} · {row.unit}
        {row.batch && ' · Batch ' + row.batch}
      </p>
      {row.expires_on && (
        <p className={expired ? styles.warning : undefined}>
          {expired ? 'Expired' : 'Expires'} {shortDate(row.expires_on)}
        </p>
      )}
      <div className={styles.balance}>
        <strong>{row.quantity}</strong> on hand{' '}
        {row.quantity <= row.reorder_at && <span className={styles.warning}> · Low stock</span>}
      </div>
      {can(store.role, 'stock.adjust') ? (
        <>
          <fieldset disabled={locked}>
            <Segmented
              label="Movement"
              value={mode}
              options={[
                { value: 'issue', label: 'Issue' },
                { value: 'receive', label: 'Receive' },
              ]}
              onChange={(value) => {
                setMode(value);
                setError('');
              }}
            />
          </fieldset>
          <div className={styles.stepper}>
            <IconButton
              label="Decrease quantity"
              disabled={locked || amount <= 1}
              onClick={() => setQuantity(String(amount - 1))}
            >
              <Minus />
            </IconButton>
            <TextField
              label="Quantity"
              inputMode="numeric"
              pattern="[0-9]+"
              value={quantity}
              maxLength={7}
              disabled={locked}
              onChange={(e) => {
                if (/^\d*$/.test(e.target.value)) setQuantity(e.target.value);
              }}
            />
            <IconButton
              label="Increase quantity"
              disabled={locked || amount >= 1000000}
              onClick={() => setQuantity(String(amount + 1))}
            >
              <Plus />
            </IconButton>
          </div>
          {!valid && (
            <p role="alert">
              {row.quantity + delta < 0 ? 'Not enough on hand.' : 'Enter 1 to 1,000,000 units.'}
            </p>
          )}
          {error && (
            <p role="alert" ref={message} tabIndex={-1}>
              {error}
            </p>
          )}
          <Button size="lg" disabled={busy || !valid} onClick={save}>
            {busy
              ? 'Saving…'
              : pending
                ? 'Retry movement'
                : (mode === 'issue' ? 'Issue ' : 'Receive ') + amount}
          </Button>
        </>
      ) : (
        <p>Your role can view stock. Ask an editor to receive or issue units.</p>
      )}
    </section>
  );
}

function AddItem({
  stock,
  site,
  onClose,
  onSaved,
}: {
  stock: string;
  site: string;
  onClose: () => void;
  onSaved: (item: Line) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const field = (name: string) => String(data.get(name) ?? '').trim();
    setBusy(true);
    try {
      onSaved(
        await request<Line>(stock, {
          site_id: site,
          name: field('name'),
          sku: field('sku'),
          unit: field('unit'),
          barcode: field('barcode') || null,
          batch: field('batch') || null,
          expires_on: field('date') || null,
          reorder_at: Number(field('threshold')),
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Add item" onClose={onClose} dismissible={!busy}>
      <form className={styles.stack} onSubmit={save}>
        <TextField label="Item name" name="name" required maxLength={160} />
        <TextField
          label="SKU"
          name="sku"
          hint="Use a different SKU for each batch."
          required
          maxLength={160}
        />
        <TextField
          label="Barcode"
          name="barcode"
          pattern="[0-9]{8,14}"
          inputMode="numeric"
          hint="Optional · 8 to 14 digits"
        />
        <div className={styles.pair}>
          <TextField label="Unit" name="unit" defaultValue="each" maxLength={48} required />
          <TextField
            label="Reorder at"
            name="threshold"
            type="number"
            min="0"
            max="1000000"
            defaultValue="0"
            required
          />
          <TextField label="Batch" name="batch" maxLength={100} />
          <TextField label="Expiry date" name="date" type="date" />
        </div>
        {error && <p role="alert">{error}</p>}
        <Button size="lg" type="submit" disabled={busy}>
          Save item
        </Button>
      </form>
    </Modal>
  );
}

function Activity({
  base,
  site,
  siteName,
  onClose,
}: {
  base: string;
  site: string;
  siteName: string;
  onClose: () => void;
}) {
  const [items, setItems] = useState<{ id: string; target_label: string; summary: string; at: string }[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    request<NonNullable<typeof items>>(base + '/activity?limit=25&site_id=' + site)
      .then(setItems)
      .catch((e) => setError(e.message));
  }, [base, site]);
  return (
    <Modal title={'Stock activity · ' + siteName} onClose={onClose}>
      {error ? (
        <p role="alert">{error}</p>
      ) : !items ? (
        <p>Loading…</p>
      ) : !items.length ? (
        <p>No movements yet.</p>
      ) : (
        items.map((item) => (
          <div className={styles.entry} key={item.id}>
            <strong>{item.target_label}</strong>
            <p>{item.summary}</p>
            <small>{new Date(item.at).toLocaleString()}</small>
          </div>
        ))
      )}
    </Modal>
  );
}
