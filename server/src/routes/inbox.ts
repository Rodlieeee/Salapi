import { Router } from 'express';
import { z } from 'zod';
import { simpleParser } from 'mailparser';
import multer from 'multer';
import { pool } from '../db.js';
import { HttpError } from '../errors.js';
import { dateRegex } from '../dates.js';
import { findUserByToken } from '../auth.js';
import { confirmReceipt, ingestEmail } from '../services/inbox.js';
import { PROVIDERS } from '../services/receiptParser.js';
import { forwardingAddressFor, imapStatus, pollImap, toIncoming } from '../services/imap.js';

/** Authenticated routes: /api/inbox/... */
export const inbox = Router();

inbox.get('/', async (req, res) => {
  const { view } = z.object({ view: z.enum(['pending', 'history']).default('pending') }).parse(req.query);
  const statuses = view === 'pending' ? ['pending', 'verification'] : ['confirmed', 'dismissed'];
  const { rows } = await pool.query(
    `SELECT id, source, provider, from_address, subject, left(body, 1500) AS body, received_at, status, parsed,
            transaction_id, note
     FROM inbox_receipts WHERE user_id = $1 AND status = ANY($2)
     ORDER BY received_at DESC, id DESC LIMIT 100`,
    [req.user.id, statuses],
  );
  res.json(rows);
});

inbox.get('/count', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending,
            count(*) FILTER (WHERE status = 'verification')::int AS verification
     FROM inbox_receipts WHERE user_id = $1`, [req.user.id]);
  res.json(rows[0]);
});

inbox.post('/paste', async (req, res) => {
  const b = z.object({
    text: z.string().trim().min(10, 'Paste the receipt text').max(20000),
    subject: z.string().max(300).optional(),
    from: z.string().max(200).optional(),
  }).parse(req.body);
  const result = await ingestEmail(req.user.id, { text: b.text, subject: b.subject ?? '', from: b.from ?? '', date: new Date() }, 'paste');
  res.status(201).json(result);
});

inbox.post('/:id/confirm', async (req, res) => {
  const o = z.object({
    type: z.enum(['income', 'expense']).optional(),
    amount: z.coerce.number().positive().optional(),
    wallet_id: z.coerce.number().int().positive().optional(),
    category_id: z.coerce.number().int().positive().nullable().optional(),
    occurred_on: z.string().regex(dateRegex).optional(),
    note: z.string().max(500).optional(),
  }).parse(req.body ?? {});
  const tx = await confirmReceipt(req.user.id, Number(req.params.id), o);
  res.json(tx);
});

inbox.post('/:id/dismiss', async (req, res) => {
  const { rowCount } = await pool.query(
    `UPDATE inbox_receipts SET status = 'dismissed' WHERE id = $1 AND user_id = $2 AND status <> 'confirmed'`,
    [Number(req.params.id), req.user.id]);
  if (!rowCount) throw new HttpError(404, 'Receipt not found');
  res.json({ ok: true });
});

inbox.post('/:id/restore', async (req, res) => {
  await pool.query(
    `UPDATE inbox_receipts SET status = 'pending', note = NULL WHERE id = $1 AND user_id = $2 AND status = 'dismissed'`,
    [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
});

inbox.delete('/:id', async (req, res) => {
  await pool.query('DELETE FROM inbox_receipts WHERE id = $1 AND user_id = $2', [Number(req.params.id), req.user.id]);
  res.status(204).end();
});

inbox.get('/settings', async (req, res) => {
  const [{ rows: [s] }, { rows: sources }] = await Promise.all([
    pool.query('SELECT inbox_token, auto_confirm FROM user_settings WHERE user_id = $1', [req.user.id]),
    pool.query('SELECT provider, wallet_id FROM email_sources WHERE user_id = $1', [req.user.id]),
  ]);
  res.json({
    forwardingAddress: forwardingAddressFor(s.inbox_token),
    webhookPath: `/api/inbound/${s.inbox_token}`,
    auto_confirm: s.auto_confirm,
    imap: imapStatus(),
    providers: PROVIDERS.map((p) => ({ id: p.id, name: p.name, wallet_id: sources.find((x) => x.provider === p.id)?.wallet_id ?? null })),
  });
});

inbox.put('/settings', async (req, res) => {
  const { auto_confirm } = z.object({ auto_confirm: z.boolean() }).parse(req.body);
  await pool.query('UPDATE user_settings SET auto_confirm = $1 WHERE user_id = $2', [auto_confirm, req.user.id]);
  res.json({ ok: true });
});

inbox.put('/sources/:provider', async (req, res) => {
  const { wallet_id } = z.object({ wallet_id: z.coerce.number().int().positive().nullable() }).parse(req.body);
  const provider = String(req.params.provider);
  if (!PROVIDERS.some((p) => p.id === provider)) throw new HttpError(400, 'Unknown provider');
  if (wallet_id === null) {
    await pool.query('DELETE FROM email_sources WHERE user_id = $1 AND provider = $2', [req.user.id, provider]);
  } else {
    const w = await pool.query('SELECT 1 FROM wallets WHERE id = $1 AND user_id = $2', [wallet_id, req.user.id]);
    if (!w.rowCount) throw new HttpError(400, 'Wallet not found');
    await pool.query(
      `INSERT INTO email_sources (user_id, provider, wallet_id) VALUES ($1,$2,$3)
       ON CONFLICT (user_id, provider) DO UPDATE SET wallet_id = EXCLUDED.wallet_id`, [req.user.id, provider, wallet_id]);
  }
  res.json({ ok: true });
});

/** "Check now" button: poll the receipts mailbox immediately. */
inbox.post('/sync', async (_req, res) => {
  const stored = await pollImap();
  res.json({ stored, imap: imapStatus() });
});

/**
 * Public webhook for inbound-email services (Postmark, Mailgun, SendGrid, Cloudflare Email Workers...).
 * The secret token in the URL identifies the user, so keep the URL private.
 * Accepts { raw: "<MIME message>" } or parsed fields (generic or Postmark naming).
 */
export const inbound = Router();

// Mailgun / SendGrid post multipart forms; attachments are ignored.
const form = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }).any();

inbound.post('/:token', form, async (req, res) => {
  const userId = await findUserByToken(String(req.params.token));
  if (!userId) throw new HttpError(404, 'Unknown inbox');
  const b = req.body ?? {};
  const email = typeof b.raw === 'string'
    ? toIncoming(await simpleParser(b.raw))
    : {
      messageId: b.messageId ?? b.MessageID ?? b['Message-Id'] ?? null,
      from: b.from ?? b.From ?? b.sender ?? '',
      subject: b.subject ?? b.Subject ?? '',
      text: b.text ?? b.TextBody ?? b['body-plain'] ?? '',
      html: b.html ?? b.HtmlBody ?? b['body-html'] ?? '',
      date: b.date ?? b.Date ?? new Date(),
    };
  const result = await ingestEmail(userId, email, 'webhook');
  res.status(result ? 201 : 200).json(result ?? { duplicate: true });
});
