'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import useAuth from '../../lib/auth';
import GoogleButton from '../../components/GoogleButton';
import '../auth.css';

export default function SignupPage() {
  return <Suspense fallback={null}><SignupInner /></Suspense>;
}

function SignupInner() {
  const router = useRouter();
  const params = useSearchParams();
  const signup = useAuth((s) => s.signup);
  const user = useAuth((s) => s.user);
  const refresh = useAuth((s) => s.refresh);

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const next = params.get('next') || '/';
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { if (user) router.replace(next); }, [user, next, router]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const res = await signup({ email, password, displayName });
    setBusy(false);
    if (!res.ok) setError(res.error);
    else router.replace(next);
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-brand"><span className="moon">🌙</span> Moon<b>Poker</b></div>
        <div className="auth-title">Create your account</div>
        <div className="auth-sub">Your rating is the stake. Sign up to play, climb, and drill.</div>

        <GoogleButton next={next} onDone={() => router.replace(next)} />
        <div className="auth-or"><span>or</span></div>

        <form className="auth-form" onSubmit={submit}>
          {error && <div className="auth-error">{error}</div>}
          <div className="field" style={{ margin: 0 }}>
            <label>Display name</label>
            <input className="input" placeholder="e.g. AceHunter" value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="nickname" />
          </div>
          <div className="field" style={{ margin: 0 }}>
            <label>Email</label>
            <input className="input" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </div>
          <div className="field" style={{ margin: 0 }}>
            <label>Password</label>
            <input className="input" type="password" placeholder="At least 6 characters" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
          </div>
          <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy}>
            {busy ? 'Creating account…' : 'Create account →'}
          </button>
        </form>

        <div className="auth-foot">
          Already have an account? <Link href={`/login${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`}>Sign in</Link>
        </div>
        <div className="auth-hint">Play-money only — no real money, ever. Your email is used only to sign you in.</div>
      </div>
    </div>
  );
}
