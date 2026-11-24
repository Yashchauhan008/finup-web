import { useId, useState } from 'react';
import { api } from '../lib/api';
import { startSession } from '../lib/store';
import { Field, Segmented } from '../components/ui';
import { Logo } from '../components/logo';

export function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errId = useId();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const res =
        mode === 'signup'
          ? await api.signup({ name: name.trim() || 'FinUp user', email: cleanEmail, password })
          : await api.login({ email: cleanEmail, password });
      startSession(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setBusy(false);
    }
  }

  return (
    <main className="auth" id="main">
      <div className="auth-card card">
        <div className="auth-brand">
          <Logo size={52} />
          <div>
            <h1 className="display">FinUp</h1>
            <p className="muted">Your money, on phone and web.</p>
          </div>
        </div>
        <Segmented label="Account action" value={mode} onChange={(m) => { setMode(m); setError(null); }} options={[{ value: 'login', label: 'Log in' }, { value: 'signup', label: 'Sign up' }]} />
        <form className="stack" onSubmit={submit} aria-describedby={error ? errId : undefined}>
          {mode === 'signup' && (
            <Field label="Name">{(p) => <input {...p} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          )}
          <Field label="Email">{(p) => <input {...p} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          <Field label="Password" hint={mode === 'signup' ? 'At least 6 characters.' : undefined}>
            {(p) => <input {...p} type="password" required minLength={mode === 'signup' ? 6 : 1} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />}
          </Field>
          {error && <p id={errId} className="banner danger" role="alert">{error}</p>}
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}
          </button>
        </form>
        <p className="muted small">Use the same account as the FinUp app and your data appears here.</p>
      </div>
    </main>
  );
}
