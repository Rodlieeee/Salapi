import type { PoolClient } from 'pg';
import { pool, withTx } from '../db.js';
import { HttpError } from '../errors.js';
import { todayISO } from '../dates.js';
import { insertTransaction, type TxInput } from './transactions.js';
import { htmlToText, keywordCategory, parseReceipt, type EmailInput, type ParsedReceipt } from './receiptParser.js';

export interface IncomingEmail extends EmailInput {
  messageId?: string | null;
}

/** Auto-confirm only when we're sure: amount + direction + a mapped wallet. */
const AUTO_CONFIRM_MIN = 0.8;

/** Learn from the user's own history first, then fall back to keyword rules. */
async function guessCategory(userId: string, type: 'income' | 'expense', merchant: string | null, subject: string) {
  if (merchant) {
    const { rows } = await pool.query(
      `SELECT category_id FROM transactions
       WHERE user_id = $1 AND type = $2 AND category_id IS NOT NULL AND lower(note) = lower($3)
       GROUP BY category_id ORDER BY count(*) DESC LIMIT 1`,
      [userId, type, merchant],
    );
    if (rows[0]) return rows[0].category_id as number;
  }
  const name = keywordCategory(type, merchant, subject);
  if (!name) return null;
  const { rows } = await pool.query(
    'SELECT id FROM categories WHERE user_id = $1 AND kind = $2 AND lower(name) = lower($3)', [userId, type, name]);
  return rows[0]?.id ?? null;
}

async function walletForProvider(userId: string, provider: string | null): Promise<number | null> {
  if (!provider) return null;
  const { rows } = await pool.query('SELECT wallet_id FROM email_sources WHERE user_id = $1 AND provider = $2', [userId, provider]);
  return rows[0]?.wallet_id ?? null;
}

export type Suggestion = ParsedReceipt & { wallet_id: number | null; category_id: number | null; duplicate_of?: number };

/**
 * Store an email for `userId` and (optionally) auto-confirm it.
 * Returns null if this exact message was already ingested.
 */
export async function ingestEmail(
  userId: string,
  email: IncomingEmail,
  source: 'imap' | 'webhook' | 'paste',
  // Only messages proven to come from this user (secret token / pasted by them) may skip review.
  // Mail matched merely by a From/To address could be spoofed, so it always waits for confirmation.
  { trusted = true }: { trusted?: boolean } = {},
) {
  const parsed = parseReceipt(email);
  const body = (email.text && email.text.trim()) || (email.html ? htmlToText(email.html) : '');
  const suggestion: Suggestion = { ...parsed, wallet_id: null, category_id: null };
  let status: 'pending' | 'verification' | 'dismissed' = parsed.verification ? 'verification' : 'pending';
  let note: string | null = null;

  if (!parsed.verification && parsed.type) {
    suggestion.wallet_id = await walletForProvider(userId, parsed.provider);
    suggestion.category_id = await guessCategory(userId, parsed.type, parsed.merchant, email.subject ?? '');
  }

  // Promos, OTPs, newsletters: nothing that looks like a payment.
  if (!parsed.verification && parsed.amount === null && parsed.type === null) {
    status = 'dismissed';
    note = 'No payment details found';
  }

  // Same provider + reference number already seen → duplicate (e.g. email + SMS-to-email copy).
  if (status === 'pending' && parsed.reference) {
    const dup = await pool.query(
      `SELECT id FROM inbox_receipts WHERE user_id = $1 AND parsed->>'reference' = $2
         AND COALESCE(provider,'') = COALESCE($3,'') AND status IN ('pending','confirmed') LIMIT 1`,
      [userId, parsed.reference, parsed.provider],
    );
    if (dup.rows[0]) {
      status = 'dismissed';
      note = 'Duplicate of an earlier receipt';
      suggestion.duplicate_of = dup.rows[0].id;
    }
  }

  const { rows } = await pool.query(
    `INSERT INTO inbox_receipts (user_id, message_id, source, provider, from_address, subject, body, received_at, status, parsed, note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (user_id, message_id) WHERE message_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [userId, email.messageId ?? null, source, parsed.provider, email.from ?? null, (email.subject ?? '').slice(0, 300),
      body.slice(0, 20000), email.date ? new Date(email.date) : new Date(), status, suggestion, note],
  );
  if (!rows[0]) return null;
  const id: number = rows[0].id;

  if (trusted && status === 'pending' && suggestion.type && suggestion.amount && suggestion.wallet_id && parsed.confidence >= AUTO_CONFIRM_MIN) {
    const { rows: s } = await pool.query('SELECT auto_confirm FROM user_settings WHERE user_id = $1', [userId]);
    if (s[0]?.auto_confirm) {
      try {
        await confirmReceipt(userId, id, {});
        return { id, status: 'confirmed' as const };
      } catch (err) {
        console.warn(`Auto-confirm failed for receipt ${id}:`, (err as Error).message);
      }
    }
  }
  return { id, status };
}

export async function confirmReceipt(userId: string, id: number, overrides: Partial<TxInput>) {
  return withTx(async (c: PoolClient) => {
    const { rows: [r] } = await c.query(
      'SELECT * FROM inbox_receipts WHERE id = $1 AND user_id = $2 FOR UPDATE', [id, userId]);
    if (!r) throw new HttpError(404, 'Receipt not found');
    if (r.status === 'confirmed') throw new HttpError(409, 'Already added');
    const p = r.parsed as Suggestion;
    const tx: TxInput = {
      type: overrides.type ?? p.type ?? 'expense',
      amount: overrides.amount ?? p.amount ?? 0,
      wallet_id: overrides.wallet_id ?? p.wallet_id ?? 0,
      category_id: overrides.category_id !== undefined ? overrides.category_id : p.category_id,
      occurred_on: overrides.occurred_on ?? p.occurred_on ?? todayISO(),
      note: overrides.note ?? p.merchant ?? r.subject ?? '',
    };
    if (!tx.amount || tx.amount <= 0) throw new HttpError(400, 'Enter the amount');
    if (!tx.wallet_id) throw new HttpError(400, 'Choose a wallet');
    const created = await insertTransaction(c, userId, tx);
    await c.query(`UPDATE inbox_receipts SET status = 'confirmed', transaction_id = $1 WHERE id = $2`, [created.id, id]);
    // Remember provider → wallet so future receipts pick the right wallet automatically.
    if (r.provider) {
      await c.query(
        `INSERT INTO email_sources (user_id, provider, wallet_id) VALUES ($1,$2,$3)
         ON CONFLICT (user_id, provider) DO NOTHING`, [userId, r.provider, tx.wallet_id]);
    }
    return created;
  });
}
