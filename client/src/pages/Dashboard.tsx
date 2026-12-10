import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Plus } from 'lucide-react';
import { useApi } from '../hooks';
import { api } from '../api';
import { dateLabel, money, moneyShort, monthBounds, monthLabel, thisMonth, today, walletKindLabel } from '../format';
import type { Bill, Summary } from '../types';
import MonthPicker from '../components/MonthPicker';
import BudgetBar from '../components/BudgetBar';
import TransactionForm from '../components/TransactionForm';
import Sparkline from '../components/Sparkline';
import Money from '../components/Money';
import { useToast } from '../components/Toast';
import { GRID, SERIES, TICK, tooltipStyle } from '../components/chartTheme';

function Delta({ value, suffix, goodWhenUp }: { value: number | null; suffix: string; goodWhenUp: boolean }) {
  if (value === null || !Number.isFinite(value)) return <span className="kpi-foot muted">{suffix}</span>;
  const up = value >= 0;
  const good = up === goodWhenUp;
  return (
    <span className="kpi-foot">
      <span className={good ? 'delta-good' : 'delta-bad'}>{up ? '+' : '−'}{Math.abs(Math.round(value * 100))}%</span> {suffix}
    </span>
  );
}

export default function Dashboard() {
  const toast = useToast();
  const [month, setMonth] = useState(thisMonth());
  const [adding, setAdding] = useState(false);
  const summary = useApi<Summary>(`/analytics/summary?month=${month}`);
  const due = useApi<Bill[]>('/recurring/due');
  const s = summary.data;

  const reloadAll = () => { summary.reload(); due.reload(); };

  async function confirmBill(b: Bill) {
    try {
      await api.post(`/recurring/${b.id}/confirm`);
      toast(`Logged ${b.name} (${money(b.amount)})`);
      reloadAll();
    } catch (e) { toast((e as Error).message, 'error'); }
  }
  async function skipBill(b: Bill) {
    await api.post(`/recurring/${b.id}/skip`);
    toast(`Skipped ${b.name} for this cycle`);
    reloadAll();
  }

  const prevTrend = s?.trend[s.trend.length - 2];
  const spendChange = s && s.previousExpense > 0 ? (s.totals.expense - s.previousExpense) / s.previousExpense : null;
  const incomeChange = s && prevTrend && prevTrend.income > 0 ? (s.totals.income - prevTrend.income) / prevTrend.income : null;
  const [start, end] = monthBounds(month);

  const maxCat = s?.byCategory[0]?.total ?? 1;

  // For the current month, stop at today instead of drawing future days as ₱0.
  const lastDay = month === thisMonth() ? today() : end;
  const daily = s?.daily.filter((d) => d.day <= lastDay) ?? [];
  let runIncome = 0, runNet = 0;
  const incomeSeries = daily.map((d) => (runIncome += d.income));
  const netSeries = daily.map((d) => (runNet += d.income - d.expense));
  const avgPerDay = s ? s.totals.expense / (daily.length || 1) : 0;

  return (
    <>
      <div className="page-title">
        <div className="page-title-left">
          <h1>Overview</h1>
          <span className="pill">{monthLabel(month)}</span>
        </div>
        <div className="head-actions">
          <MonthPicker value={month} onChange={setMonth} />
          <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> Add transaction</button>
        </div>
      </div>

      {summary.error && <p className="error">{summary.error}</p>}

      {due.data && due.data.length > 0 && (
        <section className="card due-card">
          <div className="card-head">
            <div>
              <h3>Bills needing attention</h3>
              <p className="card-sub">Confirm to log them as expenses</p>
            </div>
          </div>
          <ul className="due-list">
            {due.data.map((b) => (
              <li key={b.id} className={b.overdue ? 'overdue' : ''}>
                <div>
                  <strong>{b.name}</strong>
                  <span className="muted"> · {b.wallet_name} · {b.overdue ? 'due ' : 'upcoming '}{dateLabel(b.next_due)}</span>
                </div>
                <span className="num">{money(b.amount)}</span>
                {b.overdue ? (
                  <span className="due-actions">
                    <button className="btn small primary" onClick={() => confirmBill(b)}>Mark paid</button>
                    <button className="btn small ghost" onClick={() => skipBill(b)}>Skip</button>
                  </span>
                ) : <span className="tag">in {Math.ceil((new Date(b.next_due).getTime() - Date.now()) / 864e5)}d</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {s && (
        <>
          <section className="kpis">
            <article className="kpi">
              <h3>Spent</h3>
              <p className="card-sub">Expenses this month</p>
              <Money className="kpi-value" value={s.totals.expense} />
              <Delta value={spendChange} suffix="from last month" goodWhenUp={false} />
              <Sparkline data={daily.map((d) => d.cumulative)} color={SERIES.expense} />
            </article>
            <article className="kpi">
              <h3>Income</h3>
              <p className="card-sub">Money received this month</p>
              <Money className="kpi-value" value={s.totals.income} />
              <Delta value={incomeChange} suffix="from last month" goodWhenUp />
              <Sparkline data={incomeSeries} color={SERIES.income} />
            </article>
            <article className="kpi">
              <h3>Net savings</h3>
              <p className="card-sub">Income minus expenses</p>
              <Money className="kpi-value" value={s.totals.net} />
              <span className="kpi-foot">
                {s.totals.income > 0
                  ? <><span className={s.totals.net >= 0 ? 'delta-good' : 'delta-bad'}>{Math.round((s.totals.net / s.totals.income) * 100)}%</span> savings rate</>
                  : <span className="muted">No income logged</span>}
              </span>
              <Sparkline data={netSeries} color={SERIES.net} />
            </article>
            <article className="kpi">
              <h3>Total balance</h3>
              <p className="card-sub">Across {s.wallets.length} wallet{s.wallets.length === 1 ? '' : 's'}</p>
              <Money className="kpi-value" value={s.netWorth} />
              <span className="kpi-foot muted">{s.totals.count} transactions this month</span>
              <Sparkline data={s.trend.map((t) => t.income - t.expense)} color={SERIES.income} />
            </article>
          </section>

          <div className="grid-main">
            <section className="card">
              <div className="card-head">
                <div>
                  <h3>Spending chart</h3>
                  <p className="card-sub">Daily expenses in {monthLabel(month)}</p>
                </div>
                <button className="icon-btn" onClick={() => setAdding(true)} aria-label="Add transaction"><Plus size={16} /></button>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart data={daily} margin={{ top: 10, right: 6, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={SERIES.income} stopOpacity={0.3} />
                      <stop offset="100%" stopColor={SERIES.income} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="day" tickFormatter={(d: string) => String(Number(d.slice(8)))} tick={TICK}
                    axisLine={false} tickLine={false} minTickGap={18} />
                  <YAxis tickFormatter={moneyShort} tick={TICK} axisLine={false} tickLine={false} width={56} />
                  <Tooltip {...tooltipStyle} formatter={(v: number) => [money(v), 'Spent']} labelFormatter={(d: string) => dateLabel(d)} />
                  <Area type="monotone" dataKey="expense" isAnimationActive={false} stroke={SERIES.income} strokeWidth={2} fill="url(#spendFill)"
                    activeDot={{ r: 5, stroke: '#121514', strokeWidth: 2, fill: SERIES.income }}
                    style={{ filter: `drop-shadow(0 0 8px ${SERIES.income}66)` }} />
                </AreaChart>
              </ResponsiveContainer>
              <div className="chart-foot">
                <div><span className="muted">AVG per day</span><strong>{money(avgPerDay)}</strong></div>
                <div className="r"><span className="muted">Period</span><strong>{dateLabel(start)} – {dateLabel(end)}</strong></div>
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <div>
                  <h3>Where it went</h3>
                  <p className="card-sub">Top spending categories</p>
                </div>
              </div>
              {s.byCategory.length === 0 ? <p className="muted">No expenses this month.</p> : (
                <ul className="cat-list">
                  {s.byCategory.slice(0, 6).map((c) => (
                    <li key={c.category_id ?? 'none'}>
                      <span className="cat-icon" style={{ background: c.color }}>{c.name.charAt(0)}</span>
                      <span className="cat-name">{c.name}</span>
                      <span className="cat-bar"><span style={{ width: `${(c.total / maxCat) * 100}%`, background: c.color }} /></span>
                      <span className="num">{money(c.total)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {s.byCategory.length > 0 && (
                <div className="chart-foot">
                  <div><span className="muted">Biggest category</span><strong>{Math.round((s.byCategory[0].total / s.totals.expense) * 100)}% of spending</strong></div>
                </div>
              )}
            </section>
          </div>

          <div className="grid2">
            <section className="card">
              <div className="card-head">
                <div>
                  <h3>Last 6 months</h3>
                  <p className="card-sub">Income vs expenses</p>
                </div>
                <div className="legend">
                  <span><i style={{ background: SERIES.income }} />Income</span>
                  <span><i style={{ background: SERIES.expense }} />Expenses</span>
                </div>
              </div>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={s.trend} margin={{ top: 8, right: 6, left: 0, bottom: 0 }} barGap={2}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="month" tickFormatter={(m: string) => monthLabel(m, 'short')} tick={TICK} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={moneyShort} tick={TICK} axisLine={false} tickLine={false} width={56} />
                  <Tooltip {...tooltipStyle} cursor={{ fill: '#ffffff08' }}
                    formatter={(v: number, n: string) => [money(v), n === 'income' ? 'Income' : 'Expenses']}
                    labelFormatter={(m: string) => monthLabel(m)} />
                  <Bar dataKey="income" isAnimationActive={false} fill={SERIES.income} radius={[4, 4, 0, 0]} maxBarSize={20} />
                  <Bar dataKey="expense" isAnimationActive={false} fill={SERIES.expense} radius={[4, 4, 0, 0]} maxBarSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </section>

            <section className="card">
              <div className="card-head">
                <div>
                  <h3>Budgets</h3>
                  <p className="card-sub">Monthly limits by category</p>
                </div>
                <Link to="/budgets" className="link-btn">Manage</Link>
              </div>
              {s.budgets.length === 0 ? (
                <p className="muted">No budgets yet. <Link to="/budgets">Set a monthly limit</Link> for a category to track it here.</p>
              ) : s.budgets.slice(0, 4).map((b) => <BudgetBar key={b.category_id} b={b} />)}
            </section>
          </div>

          <section className="card">
            <div className="card-head">
              <div>
                <h3>Wallets</h3>
                <p className="card-sub">Current balance in each account</p>
              </div>
              <Link to="/wallets" className="link-btn">Manage</Link>
            </div>
            {s.wallets.length === 0 ? <p className="muted">No wallets yet. <Link to="/wallets">Add your first wallet</Link>: Cash, GCash, your bank account.</p> : (
              <div className="wallet-strip">
                {s.wallets.map((w) => (
                  <div key={w.id} className="wallet-mini">
                    <span className="muted">{walletKindLabel[w.kind]}</span>
                    <strong>{w.name}</strong>
                    <Money className={w.balance < 0 ? 'expense' : ''} value={w.balance} />
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {adding && <TransactionForm onClose={() => setAdding(false)} onSaved={reloadAll} />}
    </>
  );
}
