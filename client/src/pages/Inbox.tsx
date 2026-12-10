import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, ClipboardPaste, Copy, ExternalLink, Mail, RefreshCw, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { api } from '../api';
import { useApi } from '../hooks';
import { dateLabel, money, today } from '../format';
import type { Category, InboxReceipt, InboxSettings, TxType, Wallet } from '../types';
import { useToast } from '../components/Toast';

const MAIN_PROVIDERS = ['gcash', 'maya', 'bpi', 'bdo', 'unionbank', 'gotyme'];

function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return dateLabel(iso.slice(0, 10));
}

function CopyField({ value }: { value: string }) {
  const toast = useToast();
  return (
    <div className="copy-field">
      <code>{value}</code>
      <button className="icon-btn" aria-label="Copy" onClick={() => { navigator.clipboard.writeText(value); toast('Copied'); }}><Copy size={14} /></button>
    </div>
  );
}

function ReceiptCard({ r, wallets, categories, onDone }: { r: InboxReceipt; wallets: Wallet[]; categories: Category[]; onDone: () => void }) {
  const toast = useToast();
  const p = r.parsed;
  const [type, setType] = useState<TxType>(p.type ?? 'expense');
  const [amount, setAmount] = useState(p.amount ? String(p.amount) : '');
  const [walletId, setWalletId] = useState(p.wallet_id ? String(p.wallet_id) : '');
  const [categoryId, setCategoryId] = useState(p.category_id ? String(p.category_id) : '');
  const [date, setDate] = useState(p.occurred_on ?? today());
  const [note, setNote] = useState(p.merchant ?? r.subject);
  const [showEmail, setShowEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const certain = p.confidence >= 0.8;

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/inbox/${r.id}/confirm`, {
        type, amount: Number(amount), wallet_id: Number(walletId), occurred_on: date, note,
        category_id: categoryId ? Number(categoryId) : null,
      });
      toast(`Added ${type === 'expense' ? '−' : '+'}${money(Number(amount))}`);
      onDone();
    } catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  }
  async function dismiss() {
    await api.post(`/inbox/${r.id}/dismiss`);
    onDone();
  }

  return (
    <article className="receipt">
      <header className="receipt-head">
        <span className="provider-chip">{p.providerName ?? 'Unknown sender'}</span>
        <strong className="receipt-subject">{r.subject || '(no subject)'}</strong>
        <span className={`confidence ${certain ? 'sure' : 'check'}`}>{certain ? 'Looks right' : 'Please check'}</span>
        <span className="muted small">{timeAgo(r.received_at)} · {r.source === 'paste' ? 'pasted' : r.source === 'imap' ? 'forwarded' : 'webhook'}</span>
      </header>
      <form className="receipt-form" onSubmit={add}>
        <div className="segmented small">
          {(['expense', 'income'] as const).map((t) => (
            <button type="button" key={t} className={type === t ? 'on' : ''} onClick={() => { setType(t); setCategoryId(''); }}>
              {t === 'expense' ? 'Expense' : 'Income'}
            </button>
          ))}
        </div>
        <input type="number" step="0.01" min="0.01" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-label="Amount" />
        <select value={walletId} onChange={(e) => setWalletId(e.target.value)} required aria-label="Wallet">
          <option value="">Wallet…</option>
          {wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Category">
          <option value="">Uncategorized</option>
          {categories.filter((c) => c.kind === type).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required aria-label="Date" />
        <input className="receipt-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note" maxLength={500} aria-label="Note" />
        <div className="receipt-actions">
          <button className="btn primary small" disabled={busy}><Check size={14} /> Add</button>
          <button type="button" className="btn ghost small" onClick={dismiss}><X size={14} /> Dismiss</button>
          <button type="button" className="link-btn" onClick={() => setShowEmail(!showEmail)}>{showEmail ? 'Hide email' : 'View email'}</button>
        </div>
      </form>
      {p.reference && <p className="muted small receipt-ref">Ref. {p.reference}</p>}
      {showEmail && <pre className="email-body">{r.from_address ? `From: ${r.from_address}\n\n` : ''}{r.body}</pre>}
    </article>
  );
}

export default function Inbox() {
  const toast = useToast();
  const [view, setView] = useState<'pending' | 'history'>('pending');
  const list = useApi<InboxReceipt[]>(`/inbox?view=${view}`);
  const settings = useApi<InboxSettings>('/inbox/settings');
  const wallets = useApi<Wallet[]>('/wallets').data ?? [];
  const categories = useApi<Category[]>('/categories').data ?? [];
  const [paste, setPaste] = useState('');
  const [pasteSubject, setPasteSubject] = useState('');
  const [pasteFrom, setPasteFrom] = useState('');
  const [showAllProviders, setShowAllProviders] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const s = settings.data;

  // Without a background poller (Vercel), check the mailbox quietly whenever this page opens.
  const autoSynced = useRef(false);
  useEffect(() => {
    if (!s || autoSynced.current || !s.imap.enabled || s.imap.background) return;
    autoSynced.current = true;
    api.post<{ stored: number }>('/inbox/sync')
      .then((r) => { if (r.stored) { list.reload(); settings.reload(); } })
      .catch(() => { /* the Check now button reports errors */ });
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submitPaste(e: FormEvent) {
    e.preventDefault();
    try {
      const r = await api.post<{ status: string } | null>('/inbox/paste', { text: paste, subject: pasteSubject, from: pasteFrom });
      setPaste(''); setPasteSubject(''); setPasteFrom('');
      toast(r?.status === 'confirmed' ? 'Receipt added automatically' : r?.status === 'dismissed' ? 'No payment found (moved to History)' : 'Receipt ready for review');
      setView('pending');
      list.reload();
    } catch (err) { toast((err as Error).message, 'error'); }
  }
  async function setSource(provider: string, walletId: string) {
    await api.put(`/inbox/sources/${provider}`, { wallet_id: walletId ? Number(walletId) : null });
    settings.reload();
  }
  async function toggleAuto(on: boolean) {
    await api.put('/inbox/settings', { auto_confirm: on });
    settings.reload();
  }
  async function sync() {
    setSyncing(true);
    try {
      const r = await api.post<{ stored: number; imap: { lastError: string | null } }>('/inbox/sync');
      if (r.imap.lastError) toast(`Mailbox error: ${r.imap.lastError}`, 'error');
      else toast(r.stored ? `${r.stored} new email(s)` : 'No new emails');
      list.reload();
    } finally { setSyncing(false); }
  }
  async function restore(id: number) {
    await api.post(`/inbox/${id}/restore`);
    list.reload();
  }

  const pending = (list.data ?? []).filter((r) => r.status === 'pending');
  const verifications = (list.data ?? []).filter((r) => r.status === 'verification');
  const providers = s ? s.providers.filter((p) => showAllProviders || MAIN_PROVIDERS.includes(p.id) || p.wallet_id) : [];

  return (
    <>
      <div className="page-title">
        <div className="page-title-left">
          <h1>Receipts inbox</h1>
          {pending.length > 0 && view === 'pending' && <span className="pill">{pending.length} to review</span>}
        </div>
        <div className="head-actions">
          {s?.imap.enabled && (
            <button className="btn ghost" onClick={sync} disabled={syncing}><RefreshCw size={15} className={syncing ? 'spin' : ''} /> Check now</button>
          )}
        </div>
      </div>

      {wallets.length === 0 && (
        <p className="card">Add a wallet first so receipts have somewhere to go. <Link to="/wallets">Create a wallet</Link></p>
      )}

      {verifications.map((v) => (
        <section key={v.id} className="card verify-card">
          <ShieldCheck size={22} />
          <div>
            <h3>Gmail wants to confirm forwarding</h3>
            <p className="muted small">Gmail sent a confirmation for forwarding {v.parsed.verification?.forEmail ? <strong>{v.parsed.verification.forEmail}</strong> : 'your account'} to this inbox. Approve it to finish setup.</p>
            <div className="verify-actions">
              {v.parsed.verification?.code && <span>Code: <code>{v.parsed.verification.code}</code></span>}
              {v.parsed.verification?.link && <a className="btn primary small" href={v.parsed.verification.link} target="_blank" rel="noreferrer">Approve in Gmail <ExternalLink size={13} /></a>}
              <button className="btn ghost small" onClick={async () => { await api.post(`/inbox/${v.id}/dismiss`); list.reload(); }}>Done</button>
            </div>
          </div>
        </section>
      ))}

      <div className="grid-main">
        <div>
          <div className="tabs">
            <button className={view === 'pending' ? 'on' : ''} onClick={() => setView('pending')}>To review</button>
            <button className={view === 'history' ? 'on' : ''} onClick={() => setView('history')}>History</button>
          </div>

          {view === 'pending' && (
            pending.length === 0 ? (
              <section className="card empty-state">
                <Mail size={28} className="muted" />
                <h3>No receipts to review</h3>
                <p className="muted">Forward a GCash, Maya or bank email, or paste one on the right to try it.</p>
              </section>
            ) : pending.map((r) => (
              <ReceiptCard key={r.id} r={r} wallets={wallets} categories={categories} onDone={() => { list.reload(); settings.reload(); }} />
            ))
          )}

          {view === 'history' && (
            <section className="card table-card">
              <table className="tx-table">
                <thead><tr><th>Received</th><th>Email</th><th>Result</th><th className="r">Amount</th><th /></tr></thead>
                <tbody>
                  {(list.data ?? []).map((r) => (
                    <tr key={r.id}>
                      <td className="nowrap">{timeAgo(r.received_at)}</td>
                      <td><div>{r.subject || '(no subject)'}</div><div className="muted small">{r.parsed.providerName ?? r.from_address}</div></td>
                      <td>{r.status === 'confirmed' ? <span className="tag ok">Added</span> : <span className="tag">{r.note ?? 'Dismissed'}</span>}</td>
                      <td className={`r num ${r.parsed.type ?? ''}`}>{r.parsed.amount ? money(r.parsed.amount) : '—'}</td>
                      <td className="r">{r.status === 'dismissed' && <button className="link-btn" onClick={() => restore(r.id)}><RotateCcw size={13} /> Restore</button>}</td>
                    </tr>
                  ))}
                  {list.data && list.data.length === 0 && <tr><td colSpan={5} className="empty">Nothing here yet.</td></tr>}
                </tbody>
              </table>
            </section>
          )}
        </div>

        <div>
          <section className="card">
            <div className="card-head"><div><h3>Forward your receipts</h3><p className="card-sub">Payment emails become transactions</p></div></div>
            {s?.imap.enabled && s.forwardingAddress ? (
              <>
                <p className="small muted">Your personal forwarding address:</p>
                <CopyField value={s.forwardingAddress} />
                <ol className="steps small">
                  <li>In Gmail: <strong>Settings → Forwarding and POP/IMAP → Add a forwarding address</strong> and paste the address above.</li>
                  <li>Gmail's confirmation email will appear on this page. Click <em>Approve</em>.</li>
                  <li>Create a Gmail filter, e.g. <code>from:(gcash.com OR maya.ph OR bpi.com.ph)</code>, and choose <em>Forward it to</em> this address.</li>
                </ol>
                <p className="small muted">Or just forward any receipt email by hand. {s.imap.background ? <>New mail is checked every {Math.round(s.imap.intervalSec / 60)} min.</> : <>New mail is checked when you open this page and once a day.</>}</p>
                {s.imap.lastError && <p className="error small">Mailbox error: {s.imap.lastError}</p>}
              </>
            ) : (
              <p className="small muted">
                Email forwarding isn't switched on for this server yet: the admin needs to set <code>IMAP_USER</code> and <code>IMAP_PASSWORD</code> in <code>.env</code> (see README).
                You can still paste receipts below.
              </p>
            )}
            {s && (
              <details className="small">
                <summary>Using an inbound-email service instead? (Postmark, Mailgun, Cloudflare)</summary>
                <p className="muted">Point its webhook at this URL. Keep it private: it identifies your account.</p>
                <CopyField value={`${window.location.origin}${s.webhookPath}`} />
              </details>
            )}
          </section>

          <section className="card">
            <div className="card-head"><div><h3>Which wallet?</h3><p className="card-sub">Where each sender's receipts go</p></div></div>
            <div className="source-list">
              {providers.map((p) => (
                <label key={p.id}>
                  <span>{p.name}</span>
                  <select value={p.wallet_id ?? ''} onChange={(e) => setSource(p.id, e.target.value)}>
                    <option value="">Ask me</option>
                    {wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <button className="link-btn" onClick={() => setShowAllProviders(!showAllProviders)}>{showAllProviders ? 'Show fewer' : 'Show all banks & e-wallets'}</button>
            <label className="check toggle-row">
              <input type="checkbox" checked={s?.auto_confirm ?? false} onChange={(e) => toggleAuto(e.target.checked)} />
              <span>Add confident receipts automatically<small className="muted"> — only when the amount, direction and wallet are all clear. Everything else still waits for you.</small></span>
            </label>
          </section>

          <section className="card">
            <div className="card-head"><div><h3>Paste a receipt</h3><p className="card-sub">Copy the text of a payment email or SMS</p></div></div>
            <form className="form" onSubmit={submitPaste}>
              <textarea rows={6} value={paste} onChange={(e) => setPaste(e.target.value)} required minLength={10}
                placeholder={'e.g. You have sent PHP 250.00 to JUAN DELA CRUZ on Dec 9, 2026.\nRef. No. 1009876543210'} />
              <div className="row2">
                <input value={pasteFrom} onChange={(e) => setPasteFrom(e.target.value)} placeholder="Sender (optional), e.g. GCash" />
                <input value={pasteSubject} onChange={(e) => setPasteSubject(e.target.value)} placeholder="Subject (optional)" />
              </div>
              <div className="actions"><button className="btn primary"><ClipboardPaste size={15} /> Read receipt</button></div>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
