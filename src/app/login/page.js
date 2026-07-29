'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import useAuth from '../../lib/auth';
import GoogleButton from '../../components/GoogleButton';
import '../auth.css';

export default function LoginPage() {
  return <Suspense fallback={null}><LoginInner /></Suspense>;
}

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const login = useAuth((s) => s.login);
  const user = useAuth((s) => s.user);
  const refresh = useAuth((s) => s.refresh);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const next = params.get('next') || '/';
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { if (user) router.replace(next); }, [user, next, router]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const res = await login({ email, password });
    setBusy(false);
    if (!res.ok) setError(res.error);
    else router.replace(next);
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-brand"><span className="moon">🌙</span> Moon<b>Poker</b></div>
        <div className="auth-title">Welcome back</div>
        <div className="auth-sub">Sign in to pick up where your rating left off.</div>

        <GoogleButton next={next} onDone={() => router.replace(next)} />
        <div className="auth-or"><span>or</span></div>

        <form className="auth-form" onSubmit={submit}>
          {error && <div className="auth-error">{error}</div>}
          <div className="field" style={{ margin: 0 }}>
            <label>Email</label>
            <input className="input" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </div>
          <div className="field" style={{ margin: 0 }}>
            <label>Password</label>
            <input className="input" type="password" placeholder="Your password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </div>
          <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in →'}
          </button>
        </form>

        <div className="auth-foot">
          New to Moon Poker? <Link href={`/signup${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`}>Create an account</Link>
        </div>
      </div>
    </div>
  );
}
