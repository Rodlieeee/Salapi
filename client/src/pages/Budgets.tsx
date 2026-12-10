import { useState } from 'react';
import { api } from '../api';
import { useApi } from '../hooks';
import { money, thisMonth } from '../format';
import type { BudgetRow } from '../types';
import MonthPicker from '../components/MonthPicker';
import BudgetBar from '../components/BudgetBar';
import { useToast } from '../components/Toast';

export default function Budgets() {
  const toast = useToast();
  const [month, setMonth] = useState(thisMonth());
  const { data, reload, error } = useApi<BudgetRow[]>(`/budgets?month=${month}`);
  const [drafts, setDrafts] = useState<Record<number, string>>({});

  const budgeted = (data ?? []).filter((b) => b.monthly_limit);
  const totalLimit = budgeted.reduce((s, b) => s + (b.monthly_limit ?? 0), 0);
  const totalSpent = budgeted.reduce((s, b) => s + b.spent, 0);

  async function save(b: BudgetRow) {
    const raw = drafts[b.category_id];
    if (raw === undefined) return;
    const n = Number(raw);
    try {
      if (!raw || n <= 0) await api.del(`/budgets/${b.category_id}`);
      else await api.put(`/budgets/${b.category_id}`, { monthly_limit: n });
      setDrafts((d) => { const { [b.category_id]: _, ...rest } = d; return rest; });
      toast(!raw || n <= 0 ? `Removed budget for ${b.name}` : `${b.name}: ${money(n)}/month`);
      reload();
    } catch (e) { toast((e as Error).message, 'error'); }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Budgets</h1>
          <MonthPicker value={month} onChange={setMonth} />
        </div>
      </header>
      {error && <p className="error">{error}</p>}

      {budgeted.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h3>This month</h3>
            <span className="muted">{money(totalSpent)} of {money(totalLimit)} budgeted</span>
          </div>
          <div className="budget-grid">
            {budgeted.map((b) => <BudgetBar key={b.category_id} b={b} />)}
          </div>
          <p className="chart-note">Bars turn yellow at 80% and red once a limit is exceeded.</p>
        </section>
      )}

      <section className="card">
        <h3>Monthly limits</h3>
        <p className="muted">Limits repeat every month. Leave blank to stop tracking a category.</p>
        <table className="tx-table">
          <thead><tr><th>Category</th><th className="r">Spent this month</th><th className="r">Monthly limit (₱)</th></tr></thead>
          <tbody>
            {data?.map((b) => (
              <tr key={b.category_id}>
                <td><span className="cat-chip"><span className="dot" style={{ background: b.color }} />{b.name}</span></td>
                <td className="r num">{money(b.spent)}</td>
                <td className="r">
                  <input className="limit-input" type="number" min="0" step="100" placeholder="No limit"
                    value={drafts[b.category_id] ?? (b.monthly_limit ?? '')}
                    onChange={(e) => setDrafts({ ...drafts, [b.category_id]: e.target.value })}
                    onBlur={() => save(b)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
