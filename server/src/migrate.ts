import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';

// Single source of truth for the schema: the Supabase migration files, applied in order.
// Each file is idempotent, so running them on every start is safe.
const migrationsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../supabase/migrations');

function connectionHint(): string {
  const host = (() => { try { return new URL(process.env.DATABASE_URL ?? '').hostname; } catch { return ''; } })();
  if (/^db\..+\.supabase\.co$/.test(host)) {
    return 'You are using Supabase\'s "Direct connection" string, which only works over IPv6 and most home networks '
      + 'cannot reach it. In Supabase click Connect > "Session pooler" and paste that URI into .env instead.';
  }
  if (host.endsWith('.supabase.com') || host.endsWith('.supabase.co')) {
    return 'Check the password in DATABASE_URL (reset it under Project Settings > Database) and your internet connection.';
  }
  return 'Is the database running? For the offline database use `npm run dev:local`.';
}

export async function migrate(): Promise<void> {
  // The local embedded DB may still be booting; a remote DB that fails 3 times won't recover.
  const host = (() => { try { return new URL(process.env.DATABASE_URL ?? '').hostname; } catch { return ''; } })();
  const retries = ['localhost', '127.0.0.1'].includes(host) ? 15 : 3;
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query('SELECT 1');
      break;
    } catch (err) {
      const msg = (err as Error).message || String(err);
      // Wrong password won't fix itself by retrying.
      if (attempt >= retries || /password|authentication|tenant|user.*not found/i.test(msg)) {
        console.error(`\nCould not connect to PostgreSQL: ${msg}\n${connectionHint()}\n`);
        process.exit(1);
      }
      console.log(`Waiting for PostgreSQL... (${attempt}/${retries}) ${msg}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    await pool.query(readFileSync(path.join(migrationsDir, file), 'utf8'));
  }
}
