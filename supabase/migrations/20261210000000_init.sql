-- Ledgerly schema. Applied automatically by the API on startup (idempotent),
-- or run it yourself: Supabase Dashboard > SQL Editor, or `supabase db push`.

CREATE TABLE IF NOT EXISTS wallets (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'cash' CHECK (kind IN ('cash','bank','ewallet','credit','other')),
  opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
  balance NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('income','expense')),
  color TEXT NOT NULL DEFAULT '#64748b',
  UNIQUE (name, kind)
);

CREATE TABLE IF NOT EXISTS recurring_bills (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  wallet_id INT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
  category_id INT REFERENCES categories(id) ON DELETE SET NULL,
  day_of_month INT NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
  next_due DATE NOT NULL,
  auto_post BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS transactions (
  id SERIAL PRIMARY KEY,
  wallet_id INT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  category_id INT REFERENCES categories(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN ('income','expense')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  occurred_on DATE NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  recurring_id INT REFERENCES recurring_bills(id) ON DELETE SET NULL,
  import_hash TEXT,
  is_transfer BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Transfers between wallets move money but are not real income/spending.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS is_transfer BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS transactions_occurred_on_idx ON transactions (occurred_on DESC, id DESC);
CREATE INDEX IF NOT EXISTS transactions_category_idx ON transactions (category_id);
CREATE INDEX IF NOT EXISTS transactions_wallet_idx ON transactions (wallet_id);
CREATE UNIQUE INDEX IF NOT EXISTS transactions_import_hash_uq
  ON transactions (wallet_id, import_hash) WHERE import_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS budgets (
  id SERIAL PRIMARY KEY,
  category_id INT NOT NULL UNIQUE REFERENCES categories(id) ON DELETE CASCADE,
  monthly_limit NUMERIC(14,2) NOT NULL CHECK (monthly_limit > 0)
);

-- Row Level Security: the API connects as the table owner (bypasses RLS).
-- With RLS on and no policies, Supabase's public REST/GraphQL API (anon key) cannot read or write these tables.
ALTER TABLE wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE recurring_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE budgets ENABLE ROW LEVEL SECURITY;
