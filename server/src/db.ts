import pg from 'pg';

// Return NUMERIC as JS numbers and DATE as plain 'YYYY-MM-DD' strings (no timezone shifts).
pg.types.setTypeParser(1700, (v) => parseFloat(v));
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, (v) => parseInt(v, 10));

const rawUrl = process.env.DATABASE_URL;
if (!rawUrl) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env and paste your Supabase connection string.');
}
// SSL is configured below; an `sslmode` in the URL would override that config, so drop it.
const url = new URL(rawUrl);
url.searchParams.delete('sslmode');
const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname);

// Supabase requires SSL. Its certificate is signed by Supabase's own CA, so by default we
// encrypt without verifying the chain. Set PGSSL_VERIFY=true (plus NODE_EXTRA_CA_CERTS
// pointing at the CA file from your Supabase dashboard) for full verification.
export const pool = new pg.Pool({
  connectionString: url.toString(),
  ssl: isLocal ? false : { rejectUnauthorized: process.env.PGSSL_VERIFY === 'true' },
  max: Number(process.env.PG_POOL_MAX ?? 5),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000, // fail fast instead of hanging on an unreachable host
});
pool.on('error', (err) => console.error('PostgreSQL pool error:', err.message));

export type Db = pg.Pool | pg.PoolClient;

/** Run `fn` inside a single BEGIN/COMMIT; rolls back on any error. */
export async function withTx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
