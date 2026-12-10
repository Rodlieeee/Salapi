import type { NextFunction, Request, Response } from 'express';
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type JWTPayload } from 'jose';
import { randomBytes } from 'node:crypto';
import { pool, withTx } from './db.js';
import { HttpError } from './errors.js';

export interface AuthUser { id: string; email: string }

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { user: AuthUser }
  }
}

const SUPABASE_URL = process.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;
// Legacy Supabase projects sign tokens with a shared HS256 secret; newer ones publish
// public keys (JWKS). Both are supported.
const HS_SECRET = process.env.SUPABASE_JWT_SECRET ? new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET) : null;
const JWKS = SUPABASE_URL ? createRemoteJWKSet(new URL(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`)) : null;

if (!SUPABASE_URL && !HS_SECRET) {
  console.warn('Auth is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env');
}

const apiCache = new Map<string, { user: AuthUser; until: number }>();

/** Fallback for HS256 tokens without a configured secret: ask Supabase who this is. */
async function verifyViaSupabase(token: string): Promise<AuthUser> {
  const hit = apiCache.get(token);
  if (hit && hit.until > Date.now()) return hit.user;
  if (!SUPABASE_URL || !ANON_KEY) throw new HttpError(401, 'Auth is not configured on the server');
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: ANON_KEY } });
  if (!res.ok) throw new HttpError(401, 'Session expired. Please sign in again.');
  const u = await res.json();
  const user = { id: u.id, email: u.email };
  apiCache.set(token, { user, until: Date.now() + 60_000 });
  return user;
}

export async function verifyToken(token: string): Promise<AuthUser> {
  let payload: JWTPayload;
  try {
    const { alg } = decodeProtectedHeader(token);
    if (alg === 'HS256') {
      if (!HS_SECRET) return await verifyViaSupabase(token);
      payload = (await jwtVerify(token, HS_SECRET, { audience: 'authenticated' })).payload;
    } else {
      if (!JWKS) throw new HttpError(401, 'Auth is not configured on the server');
      payload = (await jwtVerify(token, JWKS, { audience: 'authenticated', issuer: `${SUPABASE_URL}/auth/v1` })).payload;
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(401, 'Session expired. Please sign in again.');
  }
  if (!payload.sub) throw new HttpError(401, 'Invalid session');
  return { id: payload.sub, email: String(payload.email ?? '') };
}

// ---------- First sign-in setup ----------

const defaultCategories: [string, 'income' | 'expense', string][] = [
  ['Food & Dining', 'expense', '#e07a5f'],
  ['Groceries', 'expense', '#81b29a'],
  ['Transportation', 'expense', '#3d5a80'],
  ['Rent & Housing', 'expense', '#9c6644'],
  ['Utilities', 'expense', '#f2cc8f'],
  ['Internet & Phone', 'expense', '#5e81ac'],
  ['Subscriptions', 'expense', '#b48ead'],
  ['Shopping', 'expense', '#d08770'],
  ['Health', 'expense', '#a3be8c'],
  ['Entertainment', 'expense', '#bf616a'],
  ['Education', 'expense', '#88c0d0'],
  ['Other Expense', 'expense', '#7b8794'],
  ['Salary', 'income', '#2a9d8f'],
  ['Freelance', 'income', '#43aa8b'],
  ['Gifts', 'income', '#90be6d'],
  ['Other Income', 'income', '#577590'],
];
const OWNED_TABLES = ['wallets', 'categories', 'recurring_bills', 'transactions', 'budgets'];
const readyUsers = new Set<string>();

/**
 * Runs once per user per server process:
 *  - creates user_settings (inbox token)
 *  - the first account ever to sign in claims data created before login existed
 *  - seeds default categories for brand-new accounts
 */
export async function ensureUserSetup(user: AuthUser): Promise<void> {
  if (readyUsers.has(user.id)) return;
  await withTx(async (c) => {
    // Serialize setup so two simultaneous first requests can't both claim/seed.
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['salapi-user-setup']);
    await c.query(
      `INSERT INTO user_settings (user_id, email, inbox_token) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email`,
      [user.id, user.email, randomBytes(6).toString('hex')],
    );
    const others = await c.query('SELECT 1 FROM user_settings WHERE user_id <> $1 LIMIT 1', [user.id]);
    if (!others.rowCount) {
      for (const t of OWNED_TABLES) await c.query(`UPDATE ${t} SET user_id = $1 WHERE user_id IS NULL`, [user.id]);
    }
    const { rows } = await c.query('SELECT count(*)::int AS n FROM categories WHERE user_id = $1', [user.id]);
    if (rows[0].n === 0) {
      for (const [name, kind, color] of defaultCategories) {
        await c.query('INSERT INTO categories (user_id, name, kind, color) VALUES ($1,$2,$3,$4)', [user.id, name, kind, color]);
      }
    }
  });
  readyUsers.add(user.id);
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new HttpError(401, 'Please sign in');
  req.user = await verifyToken(token);
  await ensureUserSetup(req.user);
  next();
}

/** Used by the IMAP poller / webhook to find which user an email belongs to. */
export async function findUserByToken(token: string): Promise<string | null> {
  const { rows } = await pool.query('SELECT user_id FROM user_settings WHERE inbox_token = $1', [token]);
  return rows[0]?.user_id ?? null;
}
export async function findUserByEmail(email: string): Promise<string | null> {
  const { rows } = await pool.query('SELECT user_id FROM user_settings WHERE lower(email) = lower($1) LIMIT 1', [email]);
  return rows[0]?.user_id ?? null;
}
