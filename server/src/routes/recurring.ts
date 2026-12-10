import { Router } from 'express';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import { pool, withTx } from '../db.js';
import { HttpError } from '../errors.js';
import { dateRegex, firstDueOnOrAfter, nextMonthlyDue, todayISO } from '../dates.js';
import { assertOwned, insertTransaction } from '../services/transactions.js';

const r = Router();

const billSchema = z.object({
  name: z.string().trim().min(1).max(80),
  amount: z.coerce.number().positive(),
  wallet_id: z.coerce.number().int().positive(),
  category_id: z.coerce.number().int().positive().nullable().optional(),
  day_of_month: z.coerce.number().int().min(1).max(31),
  auto_post: z.boolean().default(false),
  active: z.boolean().default(true),
  start_date: z.string().regex(dateRegex).optional(),
});

const selectBills = `SELECT b.id, b.name, b.amount, b.wallet_id, b.category_id, b.day_of_month, b.next_due,
    b.auto_post, b.active, w.name AS wallet_name, c.name AS category_name, c.color AS category_color
  FROM recurring_bills b JOIN wallets w ON w.id = b.wallet_id LEFT JOIN categories c ON c.id = b.category_id`;

/** Post one occurrence of a bill (at its current next_due) and advance next_due. */
async function postOccurrence(c: PoolClient, bill: any, override?: { amount?: number; occurred_on?: string }) {
  await insertTransaction(c, bill.user_id, {
    wallet_id: bill.wallet_id,
    category_id: bill.category_id,
    type: 'expense',
    amount: override?.amount ?? bill.amount,
    occurred_on: override?.occurred_on ?? bill.next_due,
    note: bill.name,
  }, { recurring_id: bill.id });
  await c.query('UPDATE recurring_bills SET next_due=$1 WHERE id=$2', [nextMonthlyDue(bill.next_due, bill.day_of_month), bill.id]);
}

/** Auto-post every overdue occurrence of bills marked auto_post (all users). Safe to call repeatedly. */
export async function processAutoBills(userId?: string): Promise<number> {
  const today = todayISO();
  const { rows } = await pool.query(
    `SELECT id FROM recurring_bills WHERE active AND auto_post AND next_due <= $1
       AND user_id IS NOT NULL AND ($2::uuid IS NULL OR user_id = $2)`, [today, userId ?? null]);
  let posted = 0;
  for (const { id } of rows) {
    await withTx(async (c) => {
      for (let i = 0; i < 24; i++) {
        const { rows: [bill] } = await c.query('SELECT * FROM recurring_bills WHERE id=$1 FOR UPDATE', [id]);
        if (!bill || !bill.active || !bill.auto_post || bill.next_due > today) break;
        await postOccurrence(c, bill);
        posted++;
      }
    });
  }
  return posted;
}

async function lockBill(c: PoolClient, id: number, userId: string) {
  const { rows: [bill] } = await c.query('SELECT * FROM recurring_bills WHERE id=$1 AND user_id=$2 FOR UPDATE', [id, userId]);
  if (!bill) throw new HttpError(404, 'Bill not found');
  return bill;
}

r.get('/', async (req, res) => {
  const { rows } = await pool.query(`${selectBills} WHERE b.user_id = $1 ORDER BY b.active DESC, b.next_due, b.name`, [req.user.id]);
  res.json(rows);
});

/** Bills that are due now (need confirmation) or coming up within 7 days. */
r.get('/due', async (req, res) => {
  await processAutoBills(req.user.id);
  const today = todayISO();
  const { rows } = await pool.query(
    `${selectBills} WHERE b.user_id = $2 AND b.active AND b.next_due <= ($1::date + 7) ORDER BY b.next_due`, [today, req.user.id]);
  res.json(rows.map((b) => ({ ...b, overdue: b.next_due <= today })));
});

r.post('/', async (req, res) => {
  const b = billSchema.parse(req.body);
  const nextDue = firstDueOnOrAfter(b.start_date ?? todayISO(), b.day_of_month);
  const row = await withTx(async (c) => {
    await assertOwned(c, req.user.id, b, 'expense');
    const { rows } = await c.query(
      `INSERT INTO recurring_bills (user_id, name, amount, wallet_id, category_id, day_of_month, next_due, auto_post, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.user.id, b.name, b.amount, b.wallet_id, b.category_id ?? null, b.day_of_month, nextDue, b.auto_post, b.active],
    );
    return rows[0];
  });
  res.status(201).json(row);
});

r.put('/:id', async (req, res) => {
  const b = billSchema.extend({ next_due: z.string().regex(dateRegex).optional() }).parse(req.body);
  const row = await withTx(async (c) => {
    await assertOwned(c, req.user.id, b, 'expense');
    const { rows } = await c.query(
      `UPDATE recurring_bills SET name=$1, amount=$2, wallet_id=$3, category_id=$4, day_of_month=$5,
         auto_post=$6, active=$7, next_due=COALESCE($8, next_due)
       WHERE id=$9 AND user_id=$10 RETURNING *`,
      [b.name, b.amount, b.wallet_id, b.category_id ?? null, b.day_of_month, b.auto_post, b.active,
        b.next_due ?? null, Number(req.params.id), req.user.id],
    );
    if (!rows[0]) throw new HttpError(404, 'Bill not found');
    return rows[0];
  });
  res.json(row);
});

r.delete('/:id', async (req, res) => {
  await pool.query('DELETE FROM recurring_bills WHERE id=$1 AND user_id=$2', [Number(req.params.id), req.user.id]);
  res.status(204).end();
});

/** One-click confirm: log this occurrence as an expense (optionally with a different amount/date). */
r.post('/:id/confirm', async (req, res) => {
  const o = z.object({
    amount: z.coerce.number().positive().optional(),
    occurred_on: z.string().regex(dateRegex).optional(),
  }).parse(req.body ?? {});
  await withTx(async (c) => postOccurrence(c, await lockBill(c, Number(req.params.id), req.user.id), o));
  res.json({ ok: true });
});

/** Skip this occurrence without logging anything. */
r.post('/:id/skip', async (req, res) => {
  await withTx(async (c) => {
    const bill = await lockBill(c, Number(req.params.id), req.user.id);
    await c.query('UPDATE recurring_bills SET next_due=$1 WHERE id=$2', [nextMonthlyDue(bill.next_due, bill.day_of_month), bill.id]);
  });
  res.json({ ok: true });
});

export default r;
