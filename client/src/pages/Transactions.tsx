import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, download, qs } from '../api';
import { useApi } from '../hooks';
import { dateLabel, money, monthBounds, thisMonth } from '../format';
import type { Category, Transaction, TxPage, Wallet } from '../types';
import TransactionForm from '../components/TransactionForm';
import { useToast } from '../components/Toast';

const PAGE_SIZE = 20;

export default function Transactions() {
  const toast = useToast();
  const [from0, to0] = monthBounds(thisMonth());
  const [params, setParams] = useSearchParams();
  const urlQ = params.get('q') ?? '';
  const [search, setSearch] = useState(urlQ);
  const [q, setQ] = useState(urlQ);
  const [from, setFrom] = useState(from0);
  const [to, setTo] = useState(to0);
  const [type, setType] = useState('');
  const [walletId, setWalletId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [sort, setSort] = useState('date_desc');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Transaction | null | 'new'>(null);

  // Sidebar search navigates here with ?q=; pick it up even if we're already on this page.
  useEffect(() => {
    if (params.has('q')) {
      setSearch(urlQ); setQ(urlQ); setFrom(''); setTo(''); setPage(1);
      setParams({}, { replace: true });
    }
  }, [urlQ]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounce the search box so we don't query on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => { setQ(search); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const filters = { q, from, to, type, wallet_id: walletId, category_id: categoryId, sort };
  const filterQs = qs(filters);
  const list = useApi<TxPage>(`/transactions${qs({ ...filters, page, pageSize: PAGE_SIZE })}`);
  const wallets = useApi<Wallet[]>('/wallets').data ?? [];
  const categories = useApi<Category[]>('/categories').data ?? [];
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE_SIZE)) : 1;

  const set = (fn: (v: string) => void) => (e: { target: { value: string } }) => { fn(e.target.value); setPage(1); };

  const catOptions = useMemo(() => {
    const filtered = type ? categories.filter((c) => c.kind === type) : categories;
    return filtered;
  }, [categories, type]);

  async function remove(t: Transaction) {
    if (!confirm(`Delete ${t.type} of ${money(t.amount)}${t.note ? ` (“${t.note}”)` : ''}? The wallet balance will be adjusted.`)) return;
    try {
      await api.del(`/transactions/${t.id}`);
      toast('Transaction deleted');
      list.reload();
    } catch (e) { toast((e as Error).message, 'error'); }
  }

  function clearFilters() {
    setSearch(''); setQ(''); setFrom(''); setTo(''); setType(''); setWalletId(''); setCategoryId(''); setPage(1);
  }

  return (
    <>
      <header className="page-head">
        <h1>Transactions</h1>
        <div className="head-actions">
          <button className="btn ghost" onClick={() => download(`/transactions/export${filterQs}`, 'transactions.csv').catch((e) => toast(e.message, 'error'))}>Export CSV</button>
          <button className="btn primary" onClick={() => setEditing('new')}>Add transaction</button>
        </div>
      </header>

      <section className="filters card">
        <input className="search" placeholder="Search notes or categories…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label>From <input type="date" value={from} onChange={set(setFrom)} /></label>
        <label>To <input type="date" value={to} onChange={set(setTo)} /></label>
        <select value={type} onChange={(e) => { setType(e.target.value); setCategoryId(''); setPage(1); }}>
          <option value="">All types</option>
          <option value="expense">Expenses</option>
          <option value="income">Income</option>
        </select>
        <select value={walletId} onChange={set(setWalletId)}>
          <option value="">All wallets</option>
          {wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <select value={categoryId} onChange={set(setCategoryId)}>
          <option value="">All categories</option>
          <option value="none">Uncategorized</option>
          {catOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={sort} onChange={set(setSort)}>
          <option value="date_desc">Newest first</option>
          <option value="date_asc">Oldest first</option>
          <option value="amount_desc">Largest first</option>
          <option value="amount_asc">Smallest first</option>
        </select>
        <button className="link-btn" onClick={clearFilters}>Clear</button>
      </section>

      {list.data && (
        <p className="result-summary">
          {list.data.total} result{list.data.total === 1 ? '' : 's'} ·
          <span className="income"> +{money(list.data.totals.income)}</span> ·
          <span className="expense"> −{money(list.data.totals.expense)}</span>
        </p>
      )}
      {list.error && <p className="error">{list.error}</p>}

      <section className="card table-card">
        <table className="tx-table">
          <thead>
            <tr><th>Date</th><th>Note</th><th>Category</th><th>Wallet</th><th className="r">Amount</th><th /></tr>
          </thead>
          <tbody>
            {list.data?.items.map((t) => (
              <tr key={t.id}>
                <td className="nowrap">{dateLabel(t.occurred_on)}</td>
                <td>{t.note || <span className="muted">—</span>}{t.recurring_id && <span className="tag">recurring</span>}{t.is_transfer && <span className="tag">transfer</span>}</td>
                <td>
                  {t.category_name
                    ? <span className="cat-chip"><span className="dot" style={{ background: t.category_color ?? '#999' }} />{t.category_name}</span>
                    : <span className="muted">Uncategorized</span>}
                </td>
                <td>{t.wallet_name}</td>
                <td className={`r num ${t.type}`}>{t.type === 'expense' ? '−' : '+'}{money(t.amount)}</td>
                <td className="r nowrap">
                  {!t.is_transfer && <button className="link-btn" onClick={() => setEditing(t)}>Edit</button>}
                  <button className="link-btn danger" onClick={() => remove(t)}>Delete</button>
                </td>
              </tr>
            ))}
            {list.data && list.data.items.length === 0 && (
              <tr><td colSpan={6} className="empty">No transactions match these filters.</td></tr>
            )}
          </tbody>
        </table>
      </section>

      {pages > 1 && (
        <div className="pager">
          <button className="btn ghost small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button className="btn ghost small" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}

      {editing && (
        <TransactionForm tx={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={list.reload} />
      )}
    </>
  );
}
