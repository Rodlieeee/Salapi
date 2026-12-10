import { Router } from 'express';
import multer from 'multer';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { pool, withTx } from '../db.js';
import { HttpError } from '../errors.js';
import { parseAmount, parseCsv, parseDate, suggestMapping } from '../services/csv.js';
import { insertTransaction } from '../services/transactions.js';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

function readFile(file?: Express.Multer.File) {
  if (!file) throw new HttpError(400, 'Attach a CSV file');
  const rows = parseCsv(file.buffer);
  if (rows.length < 2) throw new HttpError(400, 'The CSV needs a header row and at least one data row');
  return { headers: rows[0], data: rows.slice(1) };
}

const col = z.coerce.number().int().min(0).nullable().optional();
const mappingSchema = z.object({
  date: z.coerce.number().int().min(0),
  description: col,
  amount: col,
  debit: col,
  credit: col,
  category: col,
});
const optionsSchema = z.object({
  wallet_id: z.coerce.number().int().positive(),
  dateFormat: z.enum(['auto', 'YMD', 'MDY', 'DMY']).default('auto'),
  // Some banks export expenses as positive numbers; flip the sign if so.
  invert: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  mapping: z.string().transform((s) => mappingSchema.parse(JSON.parse(s))),
});

type Parsed = { row: number; ok: true; date: string; type: 'income' | 'expense'; amount: number; note: string; categoryName: string }
  | { row: number; ok: false; error: string };

function interpret(data: string[][], o: z.infer<typeof optionsSchema>): Parsed[] {
  const m = o.mapping;
  if (m.amount == null && m.debit == null && m.credit == null) {
    throw new HttpError(400, 'Map either an Amount column or Debit/Credit columns');
  }
  return data.map((cells, i) => {
    const row = i + 2; // 1-based + header
    const date = parseDate(cells[m.date], o.dateFormat);
    if (!date) return { row, ok: false, error: `Unrecognized date "${cells[m.date] ?? ''}"` };
    let value: number | null = null;
    if (m.amount != null) {
      value = parseAmount(cells[m.amount]);
      if (value !== null && o.invert) value = -value;
    } else {
      const debit = m.debit != null ? parseAmount(cells[m.debit]) : null;
      const credit = m.credit != null ? parseAmount(cells[m.credit]) : null;
      if (debit) value = -Math.abs(debit);
      else if (credit) value = Math.abs(credit);
    }
    if (value === null || value === 0) return { row, ok: false, error: 'Missing or zero amount' };
    return {
      row, ok: true, date,
      type: value < 0 ? 'expense' : 'income',
      amount: Math.round(Math.abs(value) * 100) / 100,
      note: (m.description != null ? cells[m.description] ?? '' : '').slice(0, 500),
      categoryName: m.category != null ? (cells[m.category] ?? '').trim() : '',
    };
  });
}

/** Step 1: upload → headers, sample rows and a suggested column mapping. */
r.post('/preview', upload.single('file'), async (req, res) => {
  const { headers, data } = readFile(req.file);
  res.json({ headers, sample: data.slice(0, 10), totalRows: data.length, suggested: suggestMapping(headers) });
});

/** Step 2 (dry run): show how rows will be interpreted with the chosen mapping. */
r.post('/check', upload.single('file'), async (req, res) => {
  const { data } = readFile(req.file);
  const parsed = interpret(data, optionsSchema.parse(req.body));
  res.json({
    valid: parsed.filter((p) => p.ok).length,
    errors: parsed.filter((p) => !p.ok).slice(0, 50),
    preview: parsed.filter((p) => p.ok).slice(0, 10),
  });
});

/** Step 3: import every valid row in one DB transaction. Re-importing the same file skips duplicates. */
r.post('/commit', upload.single('file'), async (req, res) => {
  const { data } = readFile(req.file);
  const o = optionsSchema.parse(req.body);
  const parsed = interpret(data, o);
  const cats = (await pool.query('SELECT id, name, kind FROM categories WHERE user_id = $1', [req.user.id])).rows;
  const catId = (name: string, kind: string) =>
    cats.find((c) => c.kind === kind && c.name.toLowerCase() === name.toLowerCase())?.id ?? null;

  const result = await withTx(async (c) => {
    let imported = 0, duplicates = 0;
    const seen = new Map<string, number>();
    for (const p of parsed) {
      if (!p.ok) continue;
      // Identical rows inside one file are legitimate (two ₱50 rides), so number each occurrence.
      const base = `${p.date}|${p.type}|${p.amount}|${p.note}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const hash = createHash('sha1').update(`${base}|${n}`).digest('hex');
      const tx = await insertTransaction(c, req.user.id, {
        wallet_id: o.wallet_id,
        category_id: p.categoryName ? catId(p.categoryName, p.type) : null,
        type: p.type, amount: p.amount, occurred_on: p.date, note: p.note,
      }, { import_hash: hash });
      if (tx) imported++; else duplicates++;
    }
    return { imported, duplicates };
  });
  res.json({ ...result, errors: parsed.filter((p) => !p.ok) });
});

export default r;
