'use client';

// "Continue with Google" button + a lightweight Google-styled account chooser.
// Clicking opens a dialog listing any Gmail accounts you've used on this device
// (remembered in localStorage) plus an option to use another account. Picking one
// signs you in by that Gmail address — no password. It behaves like Google's
// account picker for our purposes without needing Google Cloud OAuth credentials.
import { useState, useEffect, useCallback } from 'react';
import useAuth from '../lib/auth';

const REMEMBERED_KEY = 'moonpoker_google_accounts';

function loadRemembered() {
  try {
    const raw = localStorage.getItem(REMEMBERED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((a) => a && a.email) : [];
  } catch { return []; }
}
function remember(account) {
  try {
    const list = loadRemembered().filter((a) => a.email !== account.email);
    list.unshift(account);
    localStorage.setItem(REMEMBERED_KEY, JSON.stringify(list.slice(0, 5)));
  } catch { /* storage optional */ }
}

const GLogo = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

export default function GoogleButton({ next = '/', onDone }) {
  const google = useAuth((s) => s.google);
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [manual, setManual] = useState(false);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => { if (open) setAccounts(loadRemembered()); }, [open]);

  const signIn = useCallback(async ({ email: e, displayName: dn }) => {
    setBusy(true); setError(null);
    const res = await google({ email: e, displayName: dn });
    setBusy(false);
    if (!res.ok) { setError(res.error || 'Sign-in failed.'); return; }
    remember({ email: e.trim().toLowerCase(), displayName: res.user?.displayName || dn || '' });
    setOpen(false);
    onDone?.(res.user);
  }, [google, onDone]);

  const submitManual = (ev) => {
    ev.preventDefault();
    if (!email.trim()) return;
    signIn({ email: email.trim(), displayName: displayName.trim() || undefined });
  };

  return (
    <>
      <button type="button" className="gbtn" onClick={() => { setOpen(true); setManual(false); setError(null); }}>
        <GLogo /> Continue with Google
      </button>

      {open && (
        <div className="gmodal-backdrop" onClick={() => !busy && setOpen(false)}>
          <div className="gmodal" onClick={(e) => e.stopPropagation()}>
            <div className="gmodal-head">
              <div className="gmodal-logo"><GLogo /></div>
              <div className="gmodal-title">Choose an account</div>
              <div className="gmodal-sub">to continue to <b>Moon Poker</b></div>
            </div>

            {error && <div className="auth-error" style={{ margin: '0 20px' }}>{error}</div>}

            {!manual && (
              <div className="gaccts">
                {accounts.map((a) => (
                  <button key={a.email} type="button" className="gacct" disabled={busy} onClick={() => signIn(a)}>
                    <span className="gacct-av">{(a.displayName || a.email)[0]?.toUpperCase()}</span>
                    <span className="gacct-meta">
                      <span className="gacct-name">{a.displayName || a.email.split('@')[0]}</span>
                      <span className="gacct-email">{a.email}</span>
                    </span>
                  </button>
                ))}
                <button type="button" className="gacct gacct--add" disabled={busy} onClick={() => setManual(true)}>
                  <span className="gacct-av gacct-av--add">+</span>
                  <span className="gacct-meta"><span className="gacct-name">Use another account</span></span>
                </button>
              </div>
            )}

            {manual && (
              <form className="gform" onSubmit={submitManual}>
                <div className="field" style={{ margin: 0 }}>
                  <label>Gmail address</label>
                  <input className="input" type="email" placeholder="you@gmail.com" value={email} autoFocus
                    onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
                </div>
                <div className="field" style={{ margin: 0 }}>
                  <label>Display name <span style={{ opacity: 0.5 }}>(optional)</span></label>
                  <input className="input" placeholder="e.g. AceHunter" value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" />
                </div>
                <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
                  {busy ? 'Signing in…' : 'Continue →'}
                </button>
                {accounts.length > 0 && (
                  <button type="button" className="glink" onClick={() => setManual(false)} disabled={busy}>← Back to accounts</button>
                )}
              </form>
            )}

            <div className="gmodal-foot">Signs you in by Gmail — no password, and you’ll never be locked out.</div>
          </div>
        </div>
      )}
    </>
  );
}
