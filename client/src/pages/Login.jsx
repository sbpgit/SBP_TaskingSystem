import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import Brand from '../components/Brand.jsx';

const REMEMBERED_EMAIL = 'rememberedEmail';
const readRemembered = () => {
  try {
    return localStorage.getItem(REMEMBERED_EMAIL) || '';
  } catch {
    return '';
  }
};

export default function Login() {
  const { login } = useAuth();
  const location = useLocation();
  const remembered = readRemembered();
  const [email, setEmail] = useState(location.state?.email || remembered);
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(Boolean(remembered));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const resetDone = location.state?.passwordReset;

  useEffect(() => {
    api('/auth/setup-status')
      .then((s) => setNeedsSetup(s.needsSetup))
      .catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email, password, remember);
      try {
        if (remember) localStorage.setItem(REMEMBERED_EMAIL, email.trim());
        else localStorage.removeItem(REMEMBERED_EMAIL);
      } catch {
        /* storage unavailable: nothing to remember */
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card form" onSubmit={submit}>
        <Brand stacked />
        <h2>Log in to continue</h2>
        {resetDone && !error && <div className="alert alert-ok">Your password has been reset. Log in with the new password.</div>}
        {error && <div className="alert">{error}</div>}
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus={!email}
            autoComplete="username"
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoFocus={Boolean(email)}
            autoComplete="current-password"
          />
        </label>
        <div className="auth-row">
          <label className="check-inline">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember me
          </label>
          <Link to="/forgot-password" state={{ email }} className="small">
            Forgot password?
          </Link>
        </div>
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Logging in…' : 'Log in'}
        </button>
        {needsSetup ? (
          <p className="center small">
            First time here? <Link to="/register">Create the Super Admin account</Link>
          </p>
        ) : (
          <p className="center small muted">No account? Ask a Super Admin to add you as an employee.</p>
        )}
      </form>
    </div>
  );
}
