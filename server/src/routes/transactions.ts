import { Router } from 'express';
import { z } from 'zod';
import { stringify } from 'csv-stringify/sync';
import { pool, withTx } from '../db.js';
import {
  buildFilter, deleteTransaction, filterSchema, insertTransaction, txInputSchema, txSelectCols, updateTransaction,
} from '../services/transactions.js';

const r = Router();

r.get('/', async (req, res) => {
  const f = filterSchema.parse(req.query);
  const { page, pageSize } = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(20),
  }).parse(req.query);
  const q = buildFilter(req.user.id, f);
  const n = q.params.length;
  const [items, agg] = await Promise.all([
    pool.query(
      `SELECT ${txSelectCols} ${q.from} ${q.where} ${q.order} LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...q.params, pageSize, (page - 1) * pageSize],
    ),
    pool.query(
      `SELECT count(*)::int AS total,
         COALESCE(sum(t.amount) FILTER (WHERE t.type='income'), 0) AS income,
         COALESCE(sum(t.amount) FILTER (WHERE t.type='expense'), 0) AS expense
       ${q.from} ${q.where}`,
      q.params,
    ),
  ]);
  const a = agg.rows[0];
  res.json({ items: items.rows, total: a.total, page, pageSize, totals: { income: a.income, expense: a.expense } });
});

r.get('/export', async (req, res) => {
  const f = filterSchema.parse(req.query);
  const q = buildFilter(req.user.id, f);
  const { rows } = await pool.query(`SELECT ${txSelectCols} ${q.from} ${q.where} ${q.order}`, q.params);
  const csv = stringify(
    rows.map((t) => [t.occurred_on, t.type, t.type === 'expense' ? -t.amount : t.amount,
      t.category_name ?? 'Uncategorized', t.wallet_name, t.note]),
    { header: true, columns: ['Date', 'Type', 'Amount', 'Category', 'Wallet', 'Note'] },
  );
  const name = `transactions_${f.from ?? 'all'}_${f.to ?? 'all'}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send('﻿' + csv); // BOM so Excel reads ₱ correctly
});

r.post('/', async (req, res) => {
  const t = txInputSchema.parse(req.body);
  const row = await withTx((c) => insertTransaction(c, req.user.id, t));
  res.status(201).json(row);
});

r.put('/:id', async (req, res) => {
  const t = txInputSchema.parse(req.body);
  const row = await withTx((c) => updateTransaction(c, req.user.id, Number(req.params.id), t));
  res.json(row);
});

r.delete('/:id', async (req, res) => {
  await withTx((c) => deleteTransaction(c, req.user.id, Number(req.params.id)));
  res.status(204).end();
});

export default r;
