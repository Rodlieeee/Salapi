import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useApi } from '../hooks';
import { dateLabel, money, today } from '../format';
import type { Bill, Category, Wallet } from '../types';
import Modal from '../components/Modal';
import { useToast } from '../components/Toast';

function BillForm({ bill, onClose, onSaved }: { bill: Bill | null; onClose: () => void; onSaved: () => void }) {
  const wallets = useApi<Wallet[]>('/wallets').data ?? [];
  const categories = (useApi<Category[]>('/categories').data ?? []).filter((c) => c.kind === 'expense');
  const [name, setName] = useState(bill?.name ?? '');
  const [amount, setAmount] = useState(bill ? String(bill.amount) : '');
  const [walletId, setWalletId] = useState(bill ? String(bill.wallet_id) : '');
  const [categoryId, setCategoryId] = useState(bill?.category_id ? String(bill.category_id) : '');
  const [day, setDay] = useState(String(bill?.day_of_month ?? new Date().getDate()));
  const [nextDue, setNextDue] = useState(bill?.next_due ?? '');
  const [autoPost, setAutoPost] = useState(bill?.auto_post ?? false);
  const [active, setActive] = useState(bill?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const wallet = walletId || (wallets[0] ? String(wallets[0].id) : '');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      name, amount: Number(amount), wallet_id: Number(wallet), category_id: categoryId ? Number(categoryId) : null,
      day_of_month: Number(day), auto_post: autoPost, active,
      ...(bill ? { next_due: nextDue } : { start_date: today() }),
    };
    try {
      if (bill) await api.put(`/recurring/${bill.id}`, body);
      else await api.post('/recurring', body);
      onSaved(); onClose();
    } catch (err) { setError((err as Error).message); }
  }

  return (
    <Modal title={bill ? 'Edit recurring bill' : 'New recurring bill'} onClose={onClose}>
      {wallets.length === 0 ? <p className="muted">Create a wallet first.</p> : (
        <form className="form" onSubmit={submit}>
          <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rent, PLDT Fiber, Netflix" required autoFocus /></label>
          <div className="row2">
            <label>Amount<input type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
            <label>Day of month<input type="number" min="1" max="31" value={day} onChange={(e) => setDay(e.target.value)} required />
              <small className="muted">31 means the last day in shorter months.</small>
            </label>
          </div>
          <div className="row2">
            <label>Pay from<select value={wallet} onChange={(e) => setWalletId(e.target.value)}>
              {wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select></label>
            <label>Category<select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Uncategorized</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
          </div>
          {bill && <label>Next due date<input type="date" value={nextDue} onChange={(e) => setNextDue(e.target.value)} required /></label>}
          <label className="check">
            <input type="checkbox" checked={autoPost} onChange={(e) => setAutoPost(e.target.checked)} />
            <span>Log automatically on the due date<small className="muted"> — otherwise you'll be asked to confirm it on the Overview page</small></span>
          </label>
          {bill && <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /><span>Active</span></label>}
          {error && <p className="error">{error}</p>}
          <div className="actions">
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            <button className="btn primary">Save</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default function Recurring() {
  const toast = useToast();
  const { data, reload, error } = useApi<Bill[]>('/recurring');
  const [editing, setEditing] = useState<Bill | null | 'new'>(null);
  const t = today();
  const monthlyTotal = (data ?? []).filter((b) => b.active).reduce((s, b) => s + b.amount, 0);

  async function act(b: Bill, action: 'confirm' | 'skip') {
    try {
      await api.post(`/recurring/${b.id}/${action}`);
      toast(action === 'confirm' ? `Logged ${b.name}` : `Skipped ${b.name}`);
      reload();
    } catch (e) { toast((e as Error).message, 'error'); }
  }
  async function remove(b: Bill) {
    if (!confirm(`Delete “${b.name}”? Past transactions stay.`)) return;
    await api.del(`/recurring/${b.id}`);
    reload();
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Recurring bills</h1>
          <p className="muted">Committed every month: <strong className="num">{money(monthlyTotal)}</strong></p>
        </div>
        <button className="btn primary" onClick={() => setEditing('new')}>Add bill</button>
      </header>
      {error && <p className="error">{error}</p>}
      <section className="card table-card">
        <table className="tx-table">
          <thead><tr><th>Bill</th><th>Wallet</th><th>Schedule</th><th>Next due</th><th className="r">Amount</th><th /></tr></thead>
          <tbody>
            {data?.map((b) => {
              const due = b.active && b.next_due <= t;
              return (
                <tr key={b.id} className={b.active ? '' : 'inactive'}>
                  <td>
                    <strong>{b.name}</strong>
                    {b.category_name && <div className="muted small">{b.category_name}</div>}
                  </td>
                  <td>{b.wallet_name}</td>
                  <td>Day {b.day_of_month} · {b.auto_post ? 'auto' : 'confirm'}{!b.active && ' · paused'}</td>
                  <td className={due ? 'expense' : ''}>{dateLabel(b.next_due)}{due && ' (due)'}</td>
                  <td className="r num">{money(b.amount)}</td>
                  <td className="r nowrap">
                    {due && <button className="btn small primary" onClick={() => act(b, 'confirm')}>Mark paid</button>}
                    {b.active && <button className="link-btn" onClick={() => act(b, 'skip')} title="Skip this occurrence">Skip</button>}
                    <button className="link-btn" onClick={() => setEditing(b)}>Edit</button>
                    <button className="link-btn danger" onClick={() => remove(b)}>Delete</button>
                  </td>
                </tr>
              );
            })}
            {data && data.length === 0 && (
              <tr><td colSpan={6} className="empty">No recurring bills. Add rent, internet, or subscriptions so you never miss one.</td></tr>
            )}
          </tbody>
        </table>
      </section>
      {editing && <BillForm bill={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  );
}
