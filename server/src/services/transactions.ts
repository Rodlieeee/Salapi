import type { PoolClient } from 'pg';
import { z } from 'zod';
import { HttpError } from '../errors.js';
import { dateRegex } from '../dates.js';

export const txInputSchema = z.object({
  wallet_id: z.coerce.number().int().positive(),
  category_id: z.coerce.number().int().positive().nullable().optional(),
  type: z.enum(['income', 'expense']),
  amount: z.coerce.number().positive().max(1e12),
  occurred_on: z.string().regex(dateRegex, 'must be YYYY-MM-DD'),
  note: z.string().max(500).optional().default(''),
});
export type TxInput = z.infer<typeof txInputSchema>;

const signed = (type: string, amount: number) => (type === 'income' ? amount : -amount);

/** Rejects wallet/category ids that don't exist or belong to another user. */
export async function assertOwned(
  c: PoolClient,
  userId: string,
  refs: { wallet_id?: number | null; category_id?: number | null },
  type?: 'income' | 'expense',
) {
  if (refs.wallet_id != null) {
    const w = await c.query('SELECT 1 FROM wallets WHERE id = $1 AND user_id = $2', [refs.wallet_id, userId]);
    if (!w.rowCount) throw new HttpError(400, 'Wallet not found');
  }
  if (refs.category_id != null) {
    const cat = await c.query('SELECT kind FROM categories WHERE id = $1 AND user_id = $2', [refs.category_id, userId]);
    if (!cat.rowCount) throw new HttpError(400, 'Category not found');
    if (type && cat.rows[0].kind !== type) {
      throw new HttpError(400, `That category is for ${cat.rows[0].kind}, not ${type}`);
    }
  }
}

/**
 * Inserts a transaction and adjusts its wallet balance. Must be called inside a DB transaction.
 * Returns null when skipped as a duplicate import.
 */
export async function insertTransaction(
  c: PoolClient,
  userId: string,
  t: TxInput,
  extra: { recurring_id?: number; import_hash?: string } = {},
) {
  await assertOwned(c, userId, t, t.type);
  const { rows } = await c.query(
    `INSERT INTO transactions (user_id, wallet_id, category_id, type, amount, occurred_on, note, recurring_id, import_hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (wallet_id, import_hash) WHERE import_hash IS NOT NULL DO NOTHING
     RETURNING *`,
    [userId, t.wallet_id, t.category_id ?? null, t.type, t.amount, t.occurred_on, t.note ?? '',
      extra.recurring_id ?? null, extra.import_hash ?? null],
  );
  if (!rows[0]) return null;
  await c.query('UPDATE wallets SET balance = balance + $1 WHERE id = $2', [signed(t.type, t.amount), t.wallet_id]);
  return rows[0];
}

export async function updateTransaction(c: PoolClient, userId: string, id: number, t: TxInput) {
  const old = await c.query('SELECT * FROM transactions WHERE id = $1 AND user_id = $2 FOR UPDATE', [id, userId]);
  if (!old.rowCount) throw new HttpError(404, 'Transaction not found');
  await assertOwned(c, userId, t, t.type);
  const o = old.rows[0];
  if (o.is_transfer) throw new HttpError(400, 'Transfers can only be deleted, not edited');
  await c.query('UPDATE wallets SET balance = balance - $1 WHERE id = $2', [signed(o.type, o.amount), o.wallet_id]);
  const { rows } = await c.query(
    `UPDATE transactions SET wallet_id=$1, category_id=$2, type=$3, amount=$4, occurred_on=$5, note=$6
     WHERE id=$7 RETURNING *`,
    [t.wallet_id, t.category_id ?? null, t.type, t.amount, t.occurred_on, t.note ?? '', id],
  );
  await c.query('UPDATE wallets SET balance = balance + $1 WHERE id = $2', [signed(t.type, t.amount), t.wallet_id]);
  return rows[0];
}

export async function deleteTransaction(c: PoolClient, userId: string, id: number) {
  const { rows } = await c.query('DELETE FROM transactions WHERE id = $1 AND user_id = $2 RETURNING *', [id, userId]);
  if (!rows[0]) throw new HttpError(404, 'Transaction not found');
  await c.query('UPDATE wallets SET balance = balance - $1 WHERE id = $2', [signed(rows[0].type, rows[0].amount), rows[0].wallet_id]);
}

// ---- Filtering (shared by list + CSV export) ----

export const filterSchema = z.object({
  q: z.string().trim().optional(),
  from: z.string().regex(dateRegex).optional(),
  to: z.string().regex(dateRegex).optional(),
  type: z.enum(['income', 'expense']).optional(),
  wallet_id: z.coerce.number().int().positive().optional(),
  // a number, or "none" for uncategorized
  category_id: z.union([z.literal('none'), z.coerce.number().int().positive()]).optional(),
  sort: z.enum(['date_desc', 'date_asc', 'amount_desc', 'amount_asc']).default('date_desc'),
});
export type TxFilter = z.infer<typeof filterSchema>;

export function buildFilter(userId: string, f: TxFilter) {
  const params: unknown[] = [userId];
  const where: string[] = ['t.user_id = $1'];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replaceAll('?', `$${params.length}`));
  };
  if (f.q) add('(t.note ILIKE ? OR c.name ILIKE ?)', `%${f.q}%`);
  if (f.from) add('t.occurred_on >= ?', f.from);
  if (f.to) add('t.occurred_on <= ?', f.to);
  if (f.type) add('t.type = ?', f.type);
  if (f.wallet_id) add('t.wallet_id = ?', f.wallet_id);
  if (f.category_id === 'none') where.push('t.category_id IS NULL');
  else if (f.category_id) add('t.category_id = ?', f.category_id);

  const order = {
    date_desc: 't.occurred_on DESC, t.id DESC',
    date_asc: 't.occurred_on ASC, t.id ASC',
    amount_desc: 't.amount DESC, t.id DESC',
    amount_asc: 't.amount ASC, t.id ASC',
  }[f.sort];

  return {
    from: `FROM transactions t
           JOIN wallets w ON w.id = t.wallet_id
           LEFT JOIN categories c ON c.id = t.category_id`,
    where: `WHERE ${where.join(' AND ')}`,
    order: `ORDER BY ${order}`,
    params,
  };
}

export const txSelectCols = `t.id, t.wallet_id, t.category_id, t.type, t.amount, t.occurred_on, t.note,
  t.recurring_id, t.is_transfer, w.name AS wallet_name, c.name AS category_name, c.color AS category_color`;
