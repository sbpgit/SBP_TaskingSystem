import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import Brand from '../components/Brand.jsx';

// Step 1: enter the email (it must belong to an account) and get a 6-digit code by email.
// Step 2: enter the code and a new password.
export default function ForgotPassword() {
  const location = useLocation();
  const navigate = useNavigate();
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState(location.state?.email || '');
  const [sent, setSent] = useState(null);
  const [form, setForm] = useState({ code: '', next: '', confirm: '' });
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const requestCode = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const r = await api('/auth/forgot-password', { method: 'POST', body: { email } });
      setSent(r);
      setStep('code');
      if (e === undefined) setInfo('A new code has been sent.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const reset = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (form.next.length < 6) return setError('New password must be at least 6 characters');
    if (form.next !== form.confirm) return setError('The new passwords do not match');
    setBusy(true);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { email, code: form.code, new_password: form.next } });
      navigate('/login', { replace: true, state: { email, passwordReset: true } });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      {step === 'email' ? (
        <form className="auth-card form" onSubmit={requestCode}>
          <Brand stacked />
          <h2>Forgot password</h2>
          <p className="muted small">Enter the email you log in with. We will email you a code to reset your password.</p>
          {error && <div className="alert">{error}</div>}
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus autoComplete="username" />
          </label>
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Checking…' : 'Send reset code'}
          </button>
          <p className="center small">
            <Link to="/login">Back to log in</Link>
          </p>
        </form>
      ) : (
        <form className="auth-card form" onSubmit={reset}>
          <Brand stacked />
          <h2>Reset password</h2>
          <p className="muted small">
            We sent a 6-digit code to <strong>{sent?.email}</strong>. It is valid for {sent?.minutes} minutes.
          </p>
          {sent && !sent.email_configured && (
            <div className="alert alert-warn small">
              Email sending is not set up on the server yet, so the code was printed in the server console.
            </div>
          )}
          {info && !error && <div className="alert alert-ok">{info}</div>}
          {error && <div className="alert">{error}</div>}
          <label>
            Code
            <input
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.replace(/\D/g, '').slice(0, 6) })}
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
            />
          </label>
          <label>
            New password
            <input type="password" value={form.next} onChange={set('next')} required minLength={6} autoComplete="new-password" />
            <span className="muted small hint">At least 6 characters.</span>
          </label>
          <label>
            Confirm new password
            <input type="password" value={form.confirm} onChange={set('confirm')} required autoComplete="new-password" />
          </label>
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Saving…' : 'Reset password'}
          </button>
          <p className="center small">
            Didn't get it?{' '}
            <button type="button" className="link-btn" onClick={() => requestCode()} disabled={busy}>
              Send a new code
            </button>{' '}
            ·{' '}
            <button type="button" className="link-btn" onClick={() => { setStep('email'); setError(''); setInfo(''); }}>
              Use another email
            </button>
          </p>
        </form>
      )}
    </div>
  );
}
