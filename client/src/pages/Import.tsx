import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApi } from '../hooks';
import { dateLabel, money } from '../format';
import type { Wallet } from '../types';
import { useToast } from '../components/Toast';

type Field = 'date' | 'description' | 'amount' | 'debit' | 'credit' | 'category';
type Mapping = Record<Field, number | null>;
interface Preview { headers: string[]; sample: string[][]; totalRows: number; suggested: Mapping }
interface Check {
  valid: number;
  errors: { row: number; error: string }[];
  preview: { row: number; date: string; type: string; amount: number; note: string; categoryName: string }[];
}

const FIELDS: { key: Field; label: string; hint: string }[] = [
  { key: 'date', label: 'Date', hint: 'required' },
  { key: 'description', label: 'Description / note', hint: '' },
  { key: 'amount', label: 'Amount (signed)', hint: 'negative = expense' },
  { key: 'debit', label: 'Debit / money out', hint: 'if no Amount column' },
  { key: 'credit', label: 'Credit / money in', hint: 'if no Amount column' },
  { key: 'category', label: 'Category', hint: 'matched by name' },
];

export default function ImportPage() {
  const toast = useToast();
  const wallets = useApi<Wallet[]>('/wallets').data ?? [];
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [walletId, setWalletId] = useState('');
  const [dateFormat, setDateFormat] = useState('auto');
  const [invert, setInvert] = useState(false);
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ imported: number; duplicates: number; errors: unknown[] } | null>(null);

  const wallet = walletId || (wallets[0] ? String(wallets[0].id) : '');

  function form() {
    const fd = new FormData();
    fd.append('file', file!);
    fd.append('wallet_id', wallet);
    fd.append('dateFormat', dateFormat);
    fd.append('invert', String(invert));
    fd.append('mapping', JSON.stringify(mapping));
    return fd;
  }

  async function onFile(f: File | null) {
    setFile(f); setPreview(null); setCheck(null); setDone(null); setError(null);
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f);
    try {
      const p = await api.post<Preview>('/import/preview', fd);
      setPreview(p);
      // Prefer a signed Amount column; fall back to debit/credit.
      const s = p.suggested;
      setMapping({ ...s, debit: s.amount != null ? null : s.debit, credit: s.amount != null ? null : s.credit });
    } catch (e) { setError((e as Error).message); }
  }

  async function runCheck() {
    setBusy(true); setError(null);
    try { setCheck(await api.post<Check>('/import/check', form())); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function commit() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ imported: number; duplicates: number; errors: unknown[] }>('/import/commit', form());
      setDone(r);
      toast(`Imported ${r.imported} transaction(s)`);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const setField = (k: Field, v: string) => { setMapping({ ...mapping!, [k]: v === '' ? null : Number(v) }); setCheck(null); };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Import CSV</h1>
          <p className="muted">Upload a statement exported from your bank or e-wallet. Re-uploading the same file won't create duplicates.</p>
        </div>
      </header>

      {wallets.length === 0 ? (
        <p className="card">You need a wallet to import into. <Link to="/wallets">Create one first.</Link></p>
      ) : (
        <section className="card">
          <h3>1. Choose file and wallet</h3>
          <div className="inline-form">
            <input type="file" accept=".csv,text/csv" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
            <label>Into wallet
              <select value={wallet} onChange={(e) => { setWalletId(e.target.value); setCheck(null); }}>
                {wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </label>
          </div>
        </section>
      )}

      {error && <p className="error">{error}</p>}

      {preview && mapping && !done && (
        <section className="card">
          <h3>2. Match the columns</h3>
          <p className="muted">{preview.totalRows} rows found. We guessed the columns below — adjust if needed.</p>
          <div className="mapping-grid">
            {FIELDS.map((f) => (
              <label key={f.key}>{f.label} {f.hint && <small className="muted">({f.hint})</small>}
                <select value={mapping[f.key] ?? ''} onChange={(e) => setField(f.key, e.target.value)}>
                  <option value="">— not in file —</option>
                  {preview.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
            <label>Date format
              <select value={dateFormat} onChange={(e) => { setDateFormat(e.target.value); setCheck(null); }}>
                <option value="auto">Detect automatically</option>
                <option value="MDY">MM/DD/YYYY</option>
                <option value="DMY">DD/MM/YYYY</option>
                <option value="YMD">YYYY-MM-DD</option>
              </select>
            </label>
            {mapping.amount != null && (
              <label className="check"><input type="checkbox" checked={invert} onChange={(e) => { setInvert(e.target.checked); setCheck(null); }} />
                <span>Positive amounts are expenses</span></label>
            )}
          </div>
          <div className="table-scroll">
            <table className="tx-table raw">
              <thead><tr>{preview.headers.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
              <tbody>{preview.sample.slice(0, 5).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <div className="actions">
            <button className="btn primary" onClick={runCheck} disabled={busy || mapping.date == null}>Preview import</button>
          </div>
        </section>
      )}

      {check && !done && (
        <section className="card">
          <h3>3. Review and import</h3>
          <p>
            <strong>{check.valid}</strong> rows ready to import
            {check.errors.length > 0 && <>, <span className="expense">{check.errors.length} will be skipped</span></>}.
          </p>
          <table className="tx-table">
            <thead><tr><th>Date</th><th>Note</th><th>Category</th><th className="r">Amount</th></tr></thead>
            <tbody>
              {check.preview.map((p) => (
                <tr key={p.row}>
                  <td>{dateLabel(p.date)}</td><td>{p.note}</td><td>{p.categoryName || <span className="muted">—</span>}</td>
                  <td className={`r num ${p.type}`}>{p.type === 'expense' ? '−' : '+'}{money(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {check.errors.length > 0 && (
            <details>
              <summary>Rows that will be skipped</summary>
              <ul className="small">{check.errors.map((e) => <li key={e.row}>Row {e.row}: {e.error}</li>)}</ul>
            </details>
          )}
          <div className="actions">
            <button className="btn primary" onClick={commit} disabled={busy || check.valid === 0}>
              {busy ? 'Importing…' : `Import ${check.valid} transactions`}
            </button>
          </div>
        </section>
      )}

      {done && (
        <section className="card">
          <h3>Import finished</h3>
          <p><strong>{done.imported}</strong> imported · {done.duplicates} already existed · {done.errors.length} skipped.</p>
          <p><Link to="/transactions">View transactions</Link> — tip: filter by “Uncategorized” to tidy them up.</p>
        </section>
      )}

      <section className="card muted small">
        <h3>Exporting</h3>
        <p>To export, go to <Link to="/transactions">Transactions</Link>, set your filters (e.g. this month, one wallet) and click <em>Export CSV</em>.</p>
      </section>
    </>
  );
}
