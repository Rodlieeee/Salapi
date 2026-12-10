import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { monthRange, monthSchemaRegex, todayISO } from '../dates.js';
import { budgetProgress } from './budgets.js';

const r = Router();

r.get('/summary', async (req, res) => {
  const uid = req.user.id;
  const { month } = z.object({
    month: z.string().regex(monthSchemaRegex).default(todayISO().slice(0, 7)),
  }).parse(req.query);
  const [start, end] = monthRange(month);

  const [totals, prevTotals, byCategory, daily, trend, wallets, budgets] = await Promise.all([
    pool.query(
      `SELECT COALESCE(sum(amount) FILTER (WHERE type='income'),0) AS income,
              COALESCE(sum(amount) FILTER (WHERE type='expense'),0) AS expense,
              count(*)::int AS count
       FROM transactions WHERE user_id = $3 AND NOT is_transfer AND occurred_on >= $1 AND occurred_on < $2`, [start, end, uid]),
    pool.query(
      `SELECT COALESCE(sum(amount) FILTER (WHERE type='expense'),0) AS expense
       FROM transactions WHERE user_id = $2 AND NOT is_transfer AND occurred_on >= ($1::date - interval '1 month') AND occurred_on < $1`, [start, uid]),
    pool.query(
      `SELECT c.id AS category_id, COALESCE(c.name,'Uncategorized') AS name, COALESCE(c.color,'#94a3b8') AS color,
              sum(t.amount) AS total, count(*)::int AS count
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = $3 AND t.type='expense' AND NOT t.is_transfer AND t.occurred_on >= $1 AND t.occurred_on < $2
       GROUP BY c.id, c.name, c.color ORDER BY total DESC`, [start, end, uid]),
    pool.query(
      `SELECT d::date AS day,
              COALESCE(sum(t.amount) FILTER (WHERE t.type='expense'),0) AS expense,
              COALESCE(sum(t.amount) FILTER (WHERE t.type='income'),0) AS income
       FROM generate_series($1::date, $2::date - 1, interval '1 day') d
       LEFT JOIN transactions t ON t.occurred_on = d::date AND NOT t.is_transfer AND t.user_id = $3
       GROUP BY d ORDER BY d`, [start, end, uid]),
    pool.query(
      `SELECT to_char(m, 'YYYY-MM') AS month,
              COALESCE(sum(t.amount) FILTER (WHERE t.type='income'),0) AS income,
              COALESCE(sum(t.amount) FILTER (WHERE t.type='expense'),0) AS expense
       FROM generate_series($1::date - interval '5 months', $1::date, interval '1 month') m
       LEFT JOIN transactions t ON date_trunc('month', t.occurred_on)::date = m::date AND NOT t.is_transfer AND t.user_id = $2
       GROUP BY m ORDER BY m`, [start, uid]),
    pool.query('SELECT id, name, kind, balance FROM wallets WHERE user_id = $1 ORDER BY created_at, id', [uid]),
    budgetProgress(uid, month),
  ]);

  // Cumulative spend for the month (handy for pacing against the total budget)
  let running = 0;
  const dailyRows = daily.rows.map((d) => ({ ...d, cumulative: (running += d.expense) }));

  res.json({
    month,
    totals: { ...totals.rows[0], net: totals.rows[0].income - totals.rows[0].expense },
    previousExpense: prevTotals.rows[0].expense,
    byCategory: byCategory.rows,
    daily: dailyRows,
    trend: trend.rows,
    wallets: wallets.rows,
    netWorth: wallets.rows.reduce((s, w) => s + w.balance, 0),
    budgets: budgets.filter((b) => b.monthly_limit),
  });
});

export default r;
