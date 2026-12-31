import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Store } from 'lucide-react';
import { Button, TextField } from '../../ui';
import { request, CounterError, type Choice } from '../../data/counter';
import { Logo } from '../bits';
import { ThemeToggle } from '../ThemeToggle';
import { Register } from './Register';
import styles from './Counter.module.css';

function SignIn({ onEnter }: { onEnter: () => void }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const address = { identifier: email.trim().toLowerCase(), channel: 'email' };
      if (sent) {
        const code = new FormData(event.currentTarget).get('code');
        await request('auth/otp/verify', { ...address, code });
        onEnter();
      } else {
        await request('auth/otp/request', address);
        setSent(true);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={styles.panel} onSubmit={submit}>
      <Store size={32} aria-hidden />
      <h1>Stock counter</h1>
      {sent ? (
        <>
          <p>Enter the code sent to {email}.</p>
          <TextField
            key="code"
            label="Six-digit code"
            name="code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            autoComplete="one-time-code"
            required
            autoFocus
          />
        </>
      ) : (
        <>
          <p>Sign in to receive deliveries, check batches and issue stock.</p>
          <TextField
            key="email"
            label="Email address"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={320}
            required
            disabled={busy}
          />
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? 'Please wait…' : sent ? 'Sign in' : 'Send code'}
      </Button>
      {sent && (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setSent(false);
            setError('');
          }}
        >
          Change email or resend
        </Button>
      )}
    </form>
  );
}

export default function Counter() {
  const [spaces, setSpaces] = useState<Choice[]>();
  const [workspace, setWorkspace] = useState<Choice>();
  const [signedOut, setSignedOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const enabled = !!import.meta.env.VITE_API_URL;
  useEffect(() => {
    document.title = 'Stock counter · Tagwise';
    if (!enabled || signedOut) return;
    let current = true;
    request<Choice[]>('workspaces')
      .then((rows) => {
        if (current) setSpaces(rows);
      })
      .catch((e) => {
        if (!current) return;
        if (e instanceof CounterError && e.status === 401) setSignedOut(true);
        else setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [enabled, signedOut, attempt]);

  async function signOut() {
    setBusy(true);
    setError('');
    try {
      await request('auth/logout', {});
      setWorkspace(undefined);
      setSpaces(undefined);
      setSignedOut(true);
    } catch {
      setError('Sign-out failed. Keep this device with you and retry.');
    } finally {
      setBusy(false);
    }
  }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const name = new FormData(event.currentTarget).get('name');
    setBusy(true);
    setError('');
    try {
      const created = await request<Choice>('workspaces', { name, tag_prefix: 'TW' });
      setSpaces([...(spaces ?? []), created]);
      setWorkspace(created);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className={styles.frame}>
      <header className={styles.bar}>
        <a href="/" aria-label="Tagwise home">
          <Logo />
        </a>
        {spaces && (
          <div className={styles.actions}>
            {workspace && (
              <Button
                variant="ghost"
                onClick={() => {
                  setWorkspace(undefined);
                  setError('');
                }}
              >
                Stores
              </Button>
            )}
            <Button variant="secondary" disabled={busy} onClick={signOut}>
              Sign out
            </Button>
          </div>
        )}
      </header>
      {error && <p role="alert">{error}</p>}
      {!enabled ? (
        <section className={styles.panel}>
          <h1>Stock counter</h1>
          <p>This installation has no register connection. Ask your administrator for the store address.</p>
          <a href="/app">Explore sample data</a>
        </section>
      ) : signedOut ? (
        <SignIn
          onEnter={() => {
            setSignedOut(false);
            setError('');
          }}
        />
      ) : !spaces ? (
        <section className={styles.panel}>
          {error ? (
            <Button
              onClick={() => {
                setError('');
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          ) : (
            <p role="status">Checking your session…</p>
          )}
        </section>
      ) : workspace ? (
        <Register key={workspace.id} workspace={workspace} />
      ) : (
        <section className={styles.panel}>
          <h1>{spaces.length ? 'Choose a store' : 'Set up your store'}</h1>
          {spaces.map((s) => (
            <button
              className={styles.line}
              key={s.id}
              onClick={() => {
                setWorkspace(s);
                setError('');
              }}
            >
              {s.name}
              <ArrowRight size={20} aria-hidden />
            </button>
          ))}
          <form onSubmit={create} className={styles.stack}>
            <TextField label="New store name" name="name" required maxLength={120} />
            <Button size="lg" type="submit" disabled={busy}>
              Create store
            </Button>
          </form>
        </section>
      )}
      <ThemeToggle placement="page" />
    </main>
  );
}
