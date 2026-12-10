import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { supabase } from '../auth/supabase';
import { displayName, initials, useAuth } from '../auth/AuthProvider';
import { useToast } from '../components/Toast';

export default function Profile() {
  const { user, signOut } = useAuth();
  const toast = useToast();
  const [name, setName] = useState((user?.user_metadata?.full_name as string) ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function saveName(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase!.auth.updateUser({ data: { full_name: name.trim() } });
    if (error) toast(error.message, 'error'); else toast('Name updated');
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    const { error } = await supabase!.auth.updateUser({ password });
    if (error) { setError(error.message); return; }
    setPassword(''); setConfirm('');
    toast('Password changed');
  }

  const joined = user?.created_at ? new Date(user.created_at).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' }) : '';

  return (
    <>
      <div className="page-title"><h1>Profile</h1></div>

      <section className="card profile-hero">
        <span className="avatar large">{initials(user)}</span>
        <div>
          <h2>{displayName(user)}</h2>
          <p className="muted">{user?.email}{joined && ` · Member since ${joined}`}</p>
        </div>
        <button className="btn ghost" onClick={signOut}><LogOut size={16} /> Sign out</button>
      </section>

      <div className="grid2">
        <section className="card">
          <div className="card-head"><div><h3>Personal details</h3><p className="card-sub">Shown in the sidebar</p></div></div>
          <form className="form" onSubmit={saveName}>
            <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
            <label>Email<input value={user?.email ?? ''} disabled /></label>
            <div className="actions"><button className="btn primary">Save</button></div>
          </form>
        </section>

        <section className="card">
          <div className="card-head"><div><h3>Change password</h3><p className="card-sub">At least 8 characters</p></div></div>
          <form className="form" onSubmit={savePassword}>
            <label>New password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} autoComplete="new-password" required /></label>
            <label>Confirm new password<input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} minLength={8} autoComplete="new-password" required /></label>
            {error && <p className="error">{error}</p>}
            <div className="actions"><button className="btn primary">Update password</button></div>
          </form>
        </section>
      </div>

      <section className="card">
        <div className="card-head"><div><h3>Receipt forwarding</h3><p className="card-sub">Your personal forwarding address and webhook live on the Receipts inbox page</p></div>
          <Link className="link-btn" to="/inbox">Open inbox</Link></div>
      </section>
    </>
  );
}
