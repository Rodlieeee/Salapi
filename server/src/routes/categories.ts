import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { HttpError } from '../errors.js';

const r = Router();
const schema = z.object({
  name: z.string().trim().min(1).max(40),
  kind: z.enum(['income', 'expense']),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#64748b'),
});

r.get('/', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, name, kind, color FROM categories WHERE user_id = $1 ORDER BY kind DESC, name', [req.user.id]);
  res.json(rows);
});

r.post('/', async (req, res) => {
  const c = schema.parse(req.body);
  const { rows } = await pool.query(
    'INSERT INTO categories (user_id, name, kind, color) VALUES ($1,$2,$3,$4) RETURNING id, name, kind, color',
    [req.user.id, c.name, c.kind, c.color]);
  res.status(201).json(rows[0]);
});

r.put('/:id', async (req, res) => {
  const c = schema.omit({ kind: true }).parse(req.body);
  const { rows } = await pool.query(
    'UPDATE categories SET name=$1, color=$2 WHERE id=$3 AND user_id=$4 RETURNING id, name, kind, color',
    [c.name, c.color, Number(req.params.id), req.user.id]);
  if (!rows[0]) throw new HttpError(404, 'Category not found');
  res.json(rows[0]);
});

r.delete('/:id', async (req, res) => {
  // Transactions keep existing and become "Uncategorized" (ON DELETE SET NULL).
  await pool.query('DELETE FROM categories WHERE id=$1 AND user_id=$2', [Number(req.params.id), req.user.id]);
  res.status(204).end();
});

export default r;
