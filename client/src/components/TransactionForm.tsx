import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useApi } from '../hooks';
import { today } from '../format';
import type { Category, Transaction, TxType, Wallet } from '../types';
import Modal from './Modal';
import { useToast } from './Toast';

interface Props { tx?: Transaction | null; onClose: () => void; onSaved: () => void }

export default function TransactionForm({ tx, onClose, onSaved }: Props) {
  const toast = useToast();
  const wallets = useApi<Wallet[]>('/wallets').data ?? [];
  const categories = useApi<Category[]>('/categories').data ?? [];
  const [type, setType] = useState<TxType>(tx?.type ?? 'expense');
  const [amount, setAmount] = useState(tx ? String(tx.amount) : '');
  const [walletId, setWalletId] = useState<string>(tx ? String(tx.wallet_id) : '');
  const [categoryId, setCategoryId] = useState<string>(tx?.category_id ? String(tx.category_id) : '');
  const [date, setDate] = useState(tx?.occurred_on ?? today());
  const [note, setNote] = useState(tx?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wallet = walletId || (wallets[0] ? String(wallets[0].id) : '');
  const cats = categories.filter((c) => c.kind === type);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body = {
      type, amount: Number(amount), wallet_id: Number(wallet),
      category_id: categoryId ? Number(categoryId) : null, occurred_on: date, note,
    };
    try {
      if (tx) await api.put(`/transactions/${tx.id}`, body);
      else await api.post('/transactions', body);
      toast(tx ? 'Transaction updated' : 'Transaction added');
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={tx ? 'Edit transaction' : 'New transaction'} onClose={onClose}>
      {wallets.length === 0 && !tx ? (
        <p className="muted">Create a wallet first (Wallets page) so there's somewhere to log this.</p>
      ) : (
        <form onSubmit={submit} className="form">
          <div className="segmented">
            {(['expense', 'income'] as const).map((t) => (
              <button type="button" key={t} className={type === t ? 'on' : ''}
                onClick={() => { setType(t); setCategoryId(''); }}>
                {t === 'expense' ? 'Expense' : 'Income'}
              </button>
            ))}
          </div>
          <label>Amount
            <input className="amount-input" type="number" step="0.01" min="0.01" required autoFocus
              value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </label>
          <div className="row2">
            <label>Wallet
              <select value={wallet} onChange={(e) => setWalletId(e.target.value)} required>
                {wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </label>
            <label>Date
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </label>
          </div>
          <label>Category
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Uncategorized</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>Note
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Lunch with team" maxLength={500} />
          </label>
          {error && <p className="error">{error}</p>}
          <div className="actions">
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
