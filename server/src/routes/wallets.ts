import { Router } from 'express';
import { z } from 'zod';
import { pool, withTx } from '../db.js';
import { HttpError } from '../errors.js';
import { dateRegex } from '../dates.js';

const r = Router();
const walletSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(['cash', 'bank', 'ewallet', 'credit', 'other']),
  opening_balance: z.coerce.number().default(0),
});

r.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT w.id, w.name, w.kind, w.opening_balance, w.balance, w.created_at,
       (SELECT count(*)::int FROM transactions t WHERE t.wallet_id = w.id) AS tx_count
     FROM wallets w WHERE w.user_id = $1 ORDER BY w.created_at, w.id`,
    [req.user.id],
  );
  res.json(rows);
});

r.post('/', async (req, res) => {
  const w = walletSchema.parse(req.body);
  const { rows } = await pool.query(
    'INSERT INTO wallets (user_id, name, kind, opening_balance, balance) VALUES ($1,$2,$3,$4,$4) RETURNING *',
    [req.user.id, w.name, w.kind, w.opening_balance],
  );
  res.status(201).json(rows[0]);
});

r.put('/:id', async (req, res) => {
  const w = walletSchema.parse(req.body);
  // Changing the opening balance shifts the running balance by the same delta.
  const { rows } = await pool.query(
    `UPDATE wallets SET name=$1, kind=$2,
       balance = balance + ($3 - opening_balance), opening_balance=$3
     WHERE id=$4 AND user_id=$5 RETURNING *`,
    [w.name, w.kind, w.opening_balance, Number(req.params.id), req.user.id],
  );
  if (!rows[0]) throw new HttpError(404, 'Wallet not found');
  res.json(rows[0]);
});

r.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query(
    'SELECT count(*)::int AS n FROM transactions WHERE wallet_id=$1 AND user_id=$2', [id, req.user.id]);
  if (rows[0].n > 0) {
    throw new HttpError(409, `This wallet has ${rows[0].n} transaction(s). Delete or move them first.`);
  }
  await pool.query('DELETE FROM wallets WHERE id=$1 AND user_id=$2', [id, req.user.id]);
  res.status(204).end();
});

// Move money between wallets: an expense on one and income on the other, atomically.
r.post('/transfer', async (req, res) => {
  const t = z.object({
    from_wallet_id: z.coerce.number().int().positive(),
    to_wallet_id: z.coerce.number().int().positive(),
    amount: z.coerce.number().positive(),
    occurred_on: z.string().regex(dateRegex),
  }).parse(req.body);
  if (t.from_wallet_id === t.to_wallet_id) throw new HttpError(400, 'Choose two different wallets');
  await withTx(async (c) => {
    const { rows } = await c.query(
      'SELECT id, name FROM wallets WHERE id = ANY($1) AND user_id = $2', [[t.from_wallet_id, t.to_wallet_id], req.user.id]);
    if (rows.length !== 2) throw new HttpError(400, 'Wallet not found');
    const name = (id: number) => rows.find((w) => w.id === id)!.name;
    await c.query(
      `INSERT INTO transactions (user_id, wallet_id, type, amount, occurred_on, note, is_transfer) VALUES
        ($1,$2,'expense',$4,$5,$6,true), ($1,$3,'income',$4,$5,$7,true)`,
      [req.user.id, t.from_wallet_id, t.to_wallet_id, t.amount, t.occurred_on,
        `Transfer to ${name(t.to_wallet_id)}`, `Transfer from ${name(t.from_wallet_id)}`],
    );
    await c.query('UPDATE wallets SET balance = balance - $1 WHERE id=$2', [t.amount, t.from_wallet_id]);
    await c.query('UPDATE wallets SET balance = balance + $1 WHERE id=$2', [t.amount, t.to_wallet_id]);
  });
  res.status(201).json({ ok: true });
});

export default r;
