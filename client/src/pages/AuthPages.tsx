import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, MailCheck } from 'lucide-react';
import { supabase } from '../auth/supabase';
import Logo from '../components/Logo';

function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="brand auth-brand">
          <Logo size={40} />
          <div><strong>Salapi</strong><span>Finance Panel</span></div>
        </div>
        <h1>{title}</h1>
        <p className="auth-sub">{subtitle}</p>
        {children}
      </div>
      {footer && <p className="auth-footer">{footer}</p>}
    </div>
  );
}

function PasswordInput({ value, onChange, autoComplete, placeholder }: { value: string; onChange: (v: string) => void; autoComplete: string; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="password-field">
      <input type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete} placeholder={placeholder} required minLength={8} />
      <button type="button" className="icon-btn ghost-icon" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

/** Supabase error messages are fine, but a few deserve friendlier wording. */
function friendly(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(message)) return 'Please confirm your email first. Check your inbox for the link we sent.';
  if (/user already registered/i.test(message)) return 'An account with this email already exists. Try signing in.';
  if (/rate limit/i.test(message)) return 'Too many attempts. Please wait a minute and try again.';
  return message;
}

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase!.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setError(friendly(error.message));
  }

  return (
    <AuthCard title="Welcome back" subtitle="Sign in to track your money"
      footer={<>New to Salapi? <Link to="/register">Create an account</Link></>}>
      <form className="form" onSubmit={submit}>
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus /></label>
        <label>
          <span className="label-row">Password <Link to="/forgot-password">Forgot password?</Link></span>
          <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </AuthCard>
  );
}

export function Register() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true); setError(null);
    const { data, error } = await supabase!.auth.signUp({
      email, password,
      options: { data: { full_name: name.trim() }, emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (error) { setError(friendly(error.message)); return; }
    // With email confirmation on (Supabase default) there's no session until the link is clicked.
    if (!data.session) setSent(true);
  }

  if (sent) {
    return (
      <AuthCard title="Check your email" subtitle={`We sent a confirmation link to ${email}.`}
        footer={<>Already confirmed? <Link to="/login">Sign in</Link></>}>
        <div className="auth-notice"><MailCheck size={20} /> Click the link in the email to activate your account, then come back and sign in.</div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Create your account" subtitle="Start tracking wallets, budgets and bills"
      footer={<>Already have an account? <Link to="/login">Sign in</Link></>}>
      <form className="form" onSubmit={submit}>
        <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required autoFocus maxLength={80} /></label>
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></label>
        <label>Password<PasswordInput value={password} onChange={setPassword} autoComplete="new-password" placeholder="At least 8 characters" /></label>
        <label>Confirm password<PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      </form>
    </AuthCard>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase!.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
    setBusy(false);
    if (error) setError(friendly(error.message)); else setSent(true);
  }

  return (
    <AuthCard title="Reset your password" subtitle="We'll email you a link to choose a new one"
      footer={<><Link to="/login">Back to sign in</Link></>}>
      {sent ? (
        <div className="auth-notice"><MailCheck size={20} /> If an account exists for {email}, a reset link is on its way.</div>
      ) : (
        <form className="form" onSubmit={submit}>
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus /></label>
          {error && <p className="error">{error}</p>}
          <button className="btn primary block" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
        </form>
      )}
    </AuthCard>
  );
}

export function ResetPassword() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true); setError(null);
    const { error } = await supabase!.auth.updateUser({ password });
    setBusy(false);
    // Full reload clears the one-time recovery state; the session itself is kept.
    if (error) setError(friendly(error.message)); else window.location.replace('/');
  }

  return (
    <AuthCard title="Choose a new password" subtitle="You'll stay signed in after saving">
      <form className="form" onSubmit={submit}>
        <label>New password<PasswordInput value={password} onChange={setPassword} autoComplete="new-password" placeholder="At least 8 characters" /></label>
        <label>Confirm new password<PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </AuthCard>
  );
}

export function SetupNeeded() {
  return (
    <AuthCard title="Almost there" subtitle="Login isn't configured yet">
      <div className="auth-notice">
        <div>
          Add these two lines to the <code>.env</code> file in the project folder, then restart <code>npm run dev</code>:
          <pre>{'VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co\nVITE_SUPABASE_ANON_KEY=your-publishable-key'}</pre>
          Find both in Supabase under <strong>Project Settings → API Keys</strong> (use the <em>publishable</em> / <em>anon</em> key, never the secret one).
        </div>
      </div>
    </AuthCard>
  );
}
