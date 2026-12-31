import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, CheckCircle2, Minus, Plus, RefreshCw, Search } from 'lucide-react';
import { Button, IconButton, Modal, Segmented, SelectField, TextField } from '../../ui';
import { CounterError, request, type Choice, type Line } from '../../data/counter';
import { shortDate } from '../../lib/format';
import styles from './Counter.module.css';

const CameraReader = lazy(() => import('../scan/Scanner').then(({ Scanner }) => ({ default: Scanner })));
const pageSize = 25;

export function Register({ workspace }: { workspace: Choice }) {
  const base = 'workspaces/' + workspace.id;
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
        setSite(rows[0]?.id ?? '');
        if (!rows.length) setError('This store has no site. Ask the administrator to add one.');
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [base, retry]);
  return (
    <>
      <div className={styles.heading}>
        <div>
          <h1>Stock counter</h1>
          <p>
            {workspace.name} · {sites.find((s) => s.id === site)?.name}
          </p>
        </div>
        {sites.length > 1 && (
          <SelectField
            label="Site"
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
      ) : (
        site && <Stock key={site} base={base} site={site} />
      )}
    </>
  );
}

function Stock({ base, site }: { base: string; site: string }) {
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState({ search: '', offset: 0, scan: false });
  const [rows, setRows] = useState<Line[]>([]);
  const [selected, setSelected] = useState<Line>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [dialog, setDialog] = useState<'camera' | 'add' | 'history'>();
  const list = useRef<HTMLElement>(null);
  const search = useRef<HTMLFormElement>(null);
  const stock = base + '/stock';
  useEffect(() => {
    let active = true;
    list.current?.scrollTo(0, 0);
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ site_id: site, search: query.search, offset: String(query.offset) });
    request<Line[]>(stock + '?' + params)
      .then((items) => {
        if (!active) return;
        setRows(items);
        if (query.scan) {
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
  }, [query, site, stock]);

  function find(code: string, offset = 0) {
    setTerm(code);
    setQuery({ search: code.trim(), offset, scan: !!code.trim() && !offset });
    setSelected(undefined);
    setNote('');
    setDialog(undefined);
  }

  function back() {
    setSelected(undefined);
    search.current?.querySelector('input')?.focus();
  }

  return (
    <>
      <div className={styles.tools}>
        <form
          ref={search}
          className={styles.search}
          onSubmit={(event) => {
            event.preventDefault();
            find(term);
          }}
        >
          <TextField
            label="Search or scan"
            type="search"
            placeholder="Name, SKU, barcode or batch"
            value={term}
            maxLength={160}
            onChange={(e) => setTerm(e.target.value)}
          />
          <IconButton label="Search" type="submit">
            <Search />
          </IconButton>
          <IconButton label="Open camera" onClick={() => setDialog('camera')}>
            <Camera />
          </IconButton>
        </form>
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => setDialog('history')}>
            Activity
          </Button>
          <Button icon={<Plus size={18} />} onClick={() => setDialog('add')}>
            Add item
          </Button>
        </div>
      </div>
      {note && (
        <p role="status" className={styles.receipt}>
          <CheckCircle2 size={20} />
          {note}
        </p>
      )}
      <div className={styles.columns}>
        <section ref={list} aria-label="Stock list" className={styles.list}>
          <div className={styles.bar}>
            <h2>{query.search ? 'Results for “' + query.search + '”' : 'Inventory'}</h2>
            <div className={styles.actions}>
              {query.search && (
                <Button variant="ghost" onClick={() => find('')}>
                  Clear
                </Button>
              )}
              <IconButton
                variant="plain"
                label="Refresh stock"
                onClick={() => {
                  setSelected(undefined);
                  setQuery({ ...query, scan: false });
                }}
              >
                <RefreshCw size={18} />
              </IconButton>
            </div>
          </div>
          {loading ? (
            <p role="status">Checking stock…</p>
          ) : error ? (
            <p role="alert">{error}</p>
          ) : (
            <>
              {rows.length === 0 && (
                <p role="status">
                  {query.search
                    ? 'No matches. Check the code or clear the search.'
                    : query.offset
                      ? 'End of the list.'
                      : 'Add an item, then receive the first delivery.'}
                </p>
              )}
              {rows.map((row) => (
                <button
                  key={row.id}
                  className={styles.line}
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
                      {row.expires_on && ' · ' + shortDate(row.expires_on)}
                    </small>
                  </span>
                  <span className={styles.amount}>
                    <strong>{row.quantity}</strong>
                    <small>{row.quantity <= row.reorder_at ? 'Low stock' : row.unit}</small>
                  </span>
                </button>
              ))}
              {(query.offset > 0 || rows.length === pageSize) && (
                <div className={styles.bar}>
                  <Button
                    variant="secondary"
                    disabled={!query.offset}
                    onClick={() => find(query.search, query.offset - pageSize)}
                  >
                    Previous
                  </Button>
                  <span>Page {query.offset / pageSize + 1}</span>
                  <Button
                    variant="secondary"
                    disabled={rows.length < pageSize}
                    onClick={() => find(query.search, query.offset + pageSize)}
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
            stock={stock}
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
            <p>Scan a barcode or select a row to receive or issue stock.</p>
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
      {dialog === 'history' && <Activity base={base} onClose={() => setDialog(undefined)} />}
    </>
  );
}

function Movement({
  row,
  stock,
  onClose,
  onSaved,
}: {
  row: Line;
  stock: string;
  onClose: () => void;
  onSaved: (row: Line, delta: number) => void;
}) {
  const [quantity, setQuantity] = useState('1');
  const [mode, setMode] = useState<'issue' | 'receive'>(row.quantity ? 'issue' : 'receive');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<string>();
  const amount = Number(quantity);
  const delta = mode === 'receive' ? amount : -amount;
  const expired = row.expires_on && new Date(row.expires_on + 'T23:59:59.999') < new Date();
  const valid = Number.isInteger(amount) && amount > 0 && amount <= 1000000 && row.quantity + delta >= 0;
  const locked = busy || !!pending;
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  async function save() {
    if (busy || !valid) return;
    setBusy(true);
    setError('');
    let key = pending;
    try {
      key ??= crypto.randomUUID();
      const item = await request<Line>(stock + '/' + row.id + '/adjust', { delta, reason: 'Stock counter' }, key);
      onSaved(item, delta);
    } catch (e) {
      if (!(e instanceof CounterError)) {
        setError('Open the counter over HTTPS before changing stock.');
        return;
      }
      const uncertain = !e.status || e.status >= 500;
      setPending(uncertain ? key : undefined);
      setError(uncertain ? 'No receipt yet. Retry this same movement to check whether it was saved.' : e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.record} aria-label="Stock movement">
      <div className={styles.bar}>
        <h2 tabIndex={-1} ref={title}>
          {row.name}
        </h2>
        <Button variant="ghost" disabled={busy} onClick={onClose}>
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
      <Segmented
        label="Movement"
        value={mode}
        options={[
          { value: 'issue', label: 'Issue' },
          { value: 'receive', label: 'Receive' },
        ]}
        onChange={(value) => {
          if (!locked) {
            setMode(value);
            setError('');
          }
        }}
      />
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
      {!valid && <p role="alert">{row.quantity + delta < 0 ? 'Not enough on hand.' : 'Enter 1 to 1,000,000 units.'}</p>}
      {error && <p role="alert">{error}</p>}
      <Button size="lg" disabled={busy || !valid} onClick={save}>
        {busy ? 'Saving…' : pending ? 'Retry movement' : (mode === 'issue' ? 'Issue ' : 'Receive ') + amount}
      </Button>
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
        <TextField label="SKU" name="sku" hint="Use a different SKU for each batch." required maxLength={160} />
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

function Activity({ base, onClose }: { base: string; onClose: () => void }) {
  const [items, setItems] = useState<{ id: string; target_label: string; summary: string; at: string }[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    request<NonNullable<typeof items>>(base + '/activity')
      .then((rows) => setItems(rows.slice(0, 25)))
      .catch((e) => setError(e.message));
  }, [base]);
  return (
    <Modal title="Recent store activity" onClose={onClose}>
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
