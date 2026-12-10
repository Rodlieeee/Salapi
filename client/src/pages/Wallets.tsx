import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useApi } from '../hooks';
import { money, today, walletKindLabel } from '../format';
import type { Wallet, WalletKind } from '../types';
import Modal from '../components/Modal';
import { useToast } from '../components/Toast';

function WalletForm({ wallet, onClose, onSaved }: { wallet: Wallet | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(wallet?.name ?? '');
  const [kind, setKind] = useState<WalletKind>(wallet?.kind ?? 'cash');
  const [opening, setOpening] = useState(String(wallet?.opening_balance ?? '0'));
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = { name, kind, opening_balance: Number(opening) };
    try {
      if (wallet) await api.put(`/wallets/${wallet.id}`, body);
      else await api.post('/wallets', body);
      onSaved(); onClose();
    } catch (err) { setError((err as Error).message); }
  }
  return (
    <Modal title={wallet ? 'Edit wallet' : 'New wallet'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. GCash" required autoFocus /></label>
        <label>Type
          <select value={kind} onChange={(e) => setKind(e.target.value as WalletKind)}>
            {Object.entries(walletKindLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label>Starting balance
          <input type="number" step="0.01" value={opening} onChange={(e) => setOpening(e.target.value)} />
          <small className="muted">What the wallet held before you started tracking. Transactions add to or subtract from this.</small>
        </label>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

function TransferForm({ wallets, onClose, onSaved }: { wallets: Wallet[]; onClose: () => void; onSaved: () => void }) {
  const [fromId, setFromId] = useState(String(wallets[0]?.id ?? ''));
  const [toId, setToId] = useState(String(wallets[1]?.id ?? ''));
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post('/wallets/transfer', { from_wallet_id: Number(fromId), to_wallet_id: Number(toId), amount: Number(amount), occurred_on: date });
      onSaved(); onClose();
    } catch (err) { setError((err as Error).message); }
  }
  return (
    <Modal title="Transfer between wallets" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="row2">
          <label>From<select value={fromId} onChange={(e) => setFromId(e.target.value)}>
            {wallets.map((w) => <option key={w.id} value={w.id}>{w.name} ({money(w.balance)})</option>)}
          </select></label>
          <label>To<select value={toId} onChange={(e) => setToId(e.target.value)}>
            {wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select></label>
        </div>
        <div className="row2">
          <label>Amount<input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></label>
          <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary">Transfer</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Wallets() {
  const toast = useToast();
  const { data, reload, error } = useApi<Wallet[]>('/wallets');
  const [editing, setEditing] = useState<Wallet | null | 'new'>(null);
  const [transfer, setTransfer] = useState(false);
  const total = (data ?? []).reduce((s, w) => s + w.balance, 0);

  async function remove(w: Wallet) {
    if (!confirm(`Delete wallet “${w.name}”?`)) return;
    try { await api.del(`/wallets/${w.id}`); toast('Wallet deleted'); reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Wallets</h1>
          <p className="muted">Total across wallets: <strong className="num">{money(total)}</strong></p>
        </div>
        <div className="head-actions">
          {(data?.length ?? 0) >= 2 && <button className="btn ghost" onClick={() => setTransfer(true)}>Transfer</button>}
          <button className="btn primary" onClick={() => setEditing('new')}>Add wallet</button>
        </div>
      </header>
      {error && <p className="error">{error}</p>}
      <div className="wallet-grid">
        {data?.map((w) => (
          <article key={w.id} className="card wallet-card">
            <span className="muted">{walletKindLabel[w.kind]}</span>
            <h3>{w.name}</h3>
            <p className={`wallet-balance num ${w.balance < 0 ? 'expense' : ''}`}>{money(w.balance)}</p>
            <p className="muted small">Started at {money(w.opening_balance)} · {w.tx_count} transaction{w.tx_count === 1 ? '' : 's'}</p>
            <div className="card-actions">
              <button className="link-btn" onClick={() => setEditing(w)}>Edit</button>
              <button className="link-btn danger" onClick={() => remove(w)}>Delete</button>
            </div>
          </article>
        ))}
        {data && data.length === 0 && (
          <div className="card empty-state">
            <h3>No wallets yet</h3>
            <p className="muted">Add one for each place you keep money — Cash, GCash, Maya, your bank account.</p>
            <button className="btn primary" onClick={() => setEditing('new')}>Add wallet</button>
          </div>
        )}
      </div>
      {editing && <WalletForm wallet={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={reload} />}
      {transfer && data && <TransferForm wallets={data} onClose={() => setTransfer(false)} onSaved={() => { reload(); toast('Transfer recorded'); }} />}
    </>
  );
}
