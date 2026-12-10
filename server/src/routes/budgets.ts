import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { HttpError } from '../errors.js';
import { monthRange, monthSchemaRegex, todayISO } from '../dates.js';

const r = Router();

/** Every expense category with its monthly limit (if any) and spending for the given month. */
export async function budgetProgress(userId: string, month: string) {
  const [start, end] = monthRange(month);
  const { rows } = await pool.query(
    `SELECT c.id AS category_id, c.name, c.color, b.monthly_limit,
       COALESCE(s.spent, 0) AS spent
     FROM categories c
     LEFT JOIN budgets b ON b.category_id = c.id
     LEFT JOIN (
       SELECT category_id, sum(amount) AS spent FROM transactions
       WHERE user_id = $1 AND type = 'expense' AND NOT is_transfer AND occurred_on >= $2 AND occurred_on < $3
       GROUP BY category_id
     ) s ON s.category_id = c.id
     WHERE c.user_id = $1 AND c.kind = 'expense'
     ORDER BY (b.monthly_limit IS NULL), COALESCE(s.spent / NULLIF(b.monthly_limit, 0), 0) DESC, c.name`,
    [userId, start, end],
  );
  return rows.map((row) => {
    const pct = row.monthly_limit ? row.spent / row.monthly_limit : null;
    const status = pct === null ? 'none' : pct > 1 ? 'over' : pct >= 0.8 ? 'warning' : 'ok';
    return { ...row, pct, status };
  });
}

r.get('/', async (req, res) => {
  const { month } = z.object({ month: z.string().regex(monthSchemaRegex).default(todayISO().slice(0, 7)) }).parse(req.query);
  res.json(await budgetProgress(req.user.id, month));
});

r.put('/:categoryId', async (req, res) => {
  const { monthly_limit } = z.object({ monthly_limit: z.coerce.number().positive() }).parse(req.body);
  const categoryId = Number(req.params.categoryId);
  const cat = await pool.query(
    "SELECT 1 FROM categories WHERE id = $1 AND user_id = $2 AND kind = 'expense'", [categoryId, req.user.id]);
  if (!cat.rowCount) throw new HttpError(404, 'Category not found');
  const { rows } = await pool.query(
    `INSERT INTO budgets (user_id, category_id, monthly_limit) VALUES ($1,$2,$3)
     ON CONFLICT (category_id) DO UPDATE SET monthly_limit = EXCLUDED.monthly_limit RETURNING *`,
    [req.user.id, categoryId, monthly_limit],
  );
  res.json(rows[0]);
});

r.delete('/:categoryId', async (req, res) => {
  await pool.query('DELETE FROM budgets WHERE category_id = $1 AND user_id = $2', [Number(req.params.categoryId), req.user.id]);
  res.status(204).end();
});

export default r;
