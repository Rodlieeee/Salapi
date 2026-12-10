-- Multi-user support (Supabase Auth) + email receipt inbox. Idempotent.

-- 1. Every row belongs to a user (auth.users.id). Existing rows have NULL until the
--    first account signs in and claims them (see server/src/auth.ts).
ALTER TABLE wallets         ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE categories      ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE recurring_bills ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE transactions    ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE budgets         ADD COLUMN IF NOT EXISTS user_id UUID;

CREATE INDEX IF NOT EXISTS wallets_user_idx         ON wallets (user_id);
CREATE INDEX IF NOT EXISTS categories_user_idx      ON categories (user_id);
CREATE INDEX IF NOT EXISTS recurring_bills_user_idx ON recurring_bills (user_id);
CREATE INDEX IF NOT EXISTS transactions_user_date_idx ON transactions (user_id, occurred_on DESC, id DESC);
CREATE INDEX IF NOT EXISTS budgets_user_idx         ON budgets (user_id);

-- Names are unique per user now, not globally.
ALTER TABLE wallets    DROP CONSTRAINT IF EXISTS wallets_name_key;
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_name_kind_key;
CREATE UNIQUE INDEX IF NOT EXISTS wallets_user_name_uq         ON wallets (user_id, name);
CREATE UNIQUE INDEX IF NOT EXISTS categories_user_name_kind_uq ON categories (user_id, name, kind);

-- 2. Per-user settings: email used for matching forwarded mail, and a secret token for
--    the forwarding address (receipts+TOKEN@...) and the inbound webhook URL.
CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  inbox_token TEXT NOT NULL UNIQUE,
  auto_confirm BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_settings_email_idx ON user_settings (lower(email));

-- Which wallet receipts from each provider (GCash, Maya, BPI...) go to.
CREATE TABLE IF NOT EXISTS email_sources (
  id SERIAL PRIMARY KEY,
  user_id UUID NOT NULL,
  provider TEXT NOT NULL,
  wallet_id INT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  UNIQUE (user_id, provider)
);

-- 3. Receipts waiting for review.
CREATE TABLE IF NOT EXISTS inbox_receipts (
  id SERIAL PRIMARY KEY,
  user_id UUID NOT NULL,
  message_id TEXT,
  source TEXT NOT NULL CHECK (source IN ('imap', 'webhook', 'paste')),
  provider TEXT,
  from_address TEXT,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'dismissed', 'verification')),
  parsed JSONB NOT NULL DEFAULT '{}'::jsonb,
  transaction_id INT REFERENCES transactions(id) ON DELETE SET NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS inbox_receipts_message_uq
  ON inbox_receipts (user_id, message_id) WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS inbox_receipts_user_status_idx ON inbox_receipts (user_id, status, received_at DESC);

-- 4. On Supabase, tie rows to auth.users so deleting an account deletes its data.
--    Skipped on a plain local PostgreSQL that has no auth schema.
DO $$
DECLARE t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN
    FOREACH t IN ARRAY ARRAY['wallets','categories','recurring_bills','transactions','budgets','user_settings','email_sources','inbox_receipts'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = t || '_user_fk') THEN
        BEGIN
          EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE', t, t || '_user_fk');
        EXCEPTION WHEN others THEN
          RAISE NOTICE 'Could not add % foreign key: %', t, SQLERRM;
        END;
      END IF;
    END LOOP;
  END IF;
END $$;

-- 5. Same lock-down as the other tables: only the Node API (table owner) can access.
ALTER TABLE user_settings  ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_sources  ENABLE ROW LEVEL SECURITY;
ALTER TABLE inbox_receipts ENABLE ROW LEVEL SECURITY;
