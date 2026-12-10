# Salapi — Expense Tracker

Multi-user expense tracker with multiple wallets, monthly category budgets, recurring bills, CSV import/export, an email **receipts inbox** that turns GCash / bank payment emails into transactions, and SQL-powered analytics.

**Stack:** React + TypeScript (Vite) · Node.js + Express + TypeScript · PostgreSQL + Auth on **Supabase**

## Setup

1. **Create a Supabase project** at https://supabase.com/dashboard. Save the database password.
2. **Database connection:** click **Connect** (top bar) → **Session pooler** → copy the URI into `.env` as `DATABASE_URL`.
   Replace `[YOUR-PASSWORD]` *including the brackets* with your password. Don't use the "Direct connection" string: it needs IPv6, which most home networks lack.
3. **Login keys:** **Project Settings → API Keys** → copy the **publishable** (or legacy *anon*) key into `.env`:
   ```
   VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
   VITE_SUPABASE_ANON_KEY=sb_publishable_...
   ```
   Never use the *secret* / *service_role* key here; `VITE_` values are visible in the browser.
4. **Auth URLs:** **Authentication → URL Configuration**
   - **Site URL:** `http://localhost:5173` (Supabase defaults to `localhost:3000`, which breaks confirmation emails)
   - **Redirect URLs:** add `http://localhost:5173/reset-password`
5. **Install and run:**
   ```
   npm install
   npm run dev
   ```
   Open http://localhost:5173, create an account, confirm your email, sign in.

The schema lives in `supabase/migrations/` and the API applies every file in order on startup (each is idempotent). You can also run them in the Supabase **SQL Editor** or with `supabase db push`.

## Accounts & security

- **Supabase Auth** handles sign-up, email confirmation, password reset and sessions; passwords never touch this server.
- The React app sends the user's access token on every API call. The API verifies it locally against Supabase's public signing keys (JWKS, ES256), or with `SUPABASE_JWT_SECRET` on older projects that still use HS256.
- **Every table has a `user_id`**, and every query filters by the signed-in user. Wallet/category IDs sent by the client are checked for ownership before use, so one user can't post to or read another user's data.
- On Supabase, `user_id` references `auth.users(id) ON DELETE CASCADE`: deleting an account deletes its data.
- **Row Level Security is enabled with no policies** on all tables. The Node API connects as the table owner (bypasses RLS), while Supabase's public REST/GraphQL API cannot read or write anything. Keep `DATABASE_URL` secret.
- Data created before login existed is claimed by the **first account** that signs in.

## Receipts inbox (email forwarding)

GCash, Maya and Philippine banks don't offer public APIs for reading a personal account, so Salapi reads the **payment notification emails** they already send.

**Ways in**
1. **Gmail forwarding (works on localhost).** Create a Gmail account for receipts (e.g. `salapi.receipts@gmail.com`), turn on 2-Step Verification, create an **App Password**, and set `IMAP_USER` / `IMAP_PASSWORD` in `.env`. Each user gets a personal address like `salapi.receipts+3f9a1c2b7d4e@gmail.com` (shown on the inbox page). They add it as a forwarding address in their own Gmail; the confirmation email shows up in the app with an *Approve* button; then a Gmail filter like `from:(gcash.com OR maya.ph OR bpi.com.ph)` forwards receipts automatically. The server checks the mailbox every 2 minutes (or on **Check now**).
2. **Inbound-email webhook (when deployed).** Postmark, Mailgun, SendGrid or Cloudflare Email Workers can POST to `/api/inbound/<token>` (JSON fields, multipart form, or `{ "raw": "<MIME>" }`).
3. **Paste a receipt** on the inbox page: handy for demos and SMS notifications.

**What happens to an email**
- `server/src/services/receiptParser.ts` extracts the **amount** (ignoring "available balance" lines), **direction** (sent/paid vs. received/cash-in), **merchant**, **reference number**, **date** and **provider** (from the sender, including hand-forwarded mail), plus a confidence score.
- The **category** is guessed from your own history first (how you categorized that merchant before), then keyword rules (Grab → Transportation, Meralco → Utilities…).
- The **wallet** comes from your provider → wallet mapping. Confirming a receipt teaches it automatically.
- Receipts wait in **To review** for a one-click **Add** (editable first). Optional **auto-confirm** adds confident receipts immediately, but only for mail proven to be yours (secret `+token` address, webhook, or paste). Mail matched only by a From/To address could be spoofed, so it always waits for review.
- Duplicates are skipped (same Message-ID, or same provider + reference number). Promos and other non-payment emails are filed under History.

**Limitations.** The parser is rule-based and was tested on sample emails written to resemble common GCash/Maya/bank notifications, not on a corpus of real ones, so some real formats may need tweaks. Anything uncertain is marked *Please check* instead of being added silently.

## Features

| Area | What it does |
|---|---|
| **Accounts** | Register (name, email, password), email confirmation, sign in, forgot/reset password, profile page (name, password), sign out. |
| **Wallets** | Cash, GCash, bank, credit… Every create/edit/delete of a transaction updates the wallet balance inside one DB transaction (`BEGIN/COMMIT`, row locks on edits). Transfers between wallets are atomic and excluded from income/spending reports. |
| **Transactions** | Income/expense with category, date, note, wallet. Server-side search, date range, type, wallet and category filters, sorting and pagination, with filtered totals. |
| **Budgets** | Monthly limit per expense category. Bars turn yellow at 80 % and red when exceeded, with "On track / Near limit / Over budget" labels. |
| **Recurring bills** | Monthly bills (day 31 = last day of shorter months). *Auto* bills post themselves; *confirm* bills show on the dashboard with **Mark paid** / **Skip**. |
| **Receipts inbox** | See above. |
| **CSV import / export** | Column auto-mapping, dry-run preview, single-transaction import, duplicate-safe re-imports (`samples/sample-ewallet-statement.csv`). Export follows the current filters. |
| **Analytics** | Month totals, savings rate, change vs last month, daily spending, category breakdown, 6-month trend: all computed in SQL (`GROUP BY`, `FILTER`, `generate_series`). |

## Project layout

```
supabase/migrations/      SQL schema, user ownership, inbox tables, RLS
server/src/
  auth.ts                 token verification, first-sign-in setup
  db.ts                   pg pool (SSL for Supabase) + withTx helper
  services/               transactions/balances, CSV parsing, receipt parser, inbox, IMAP poller
  routes/                 wallets, categories, transactions, budgets, recurring, analytics, import, inbox
client/src/
  auth/                   Supabase client + auth context
  pages/                  Auth pages, Dashboard, Transactions, Wallets, Budgets, Inbox, Recurring, Import, Categories, Profile
  components/             forms, charts, budget gauge, toasts
```

## Deploying to Vercel

The repo is ready for Vercel: the React app is served from Vercel's CDN and the Express API runs as one serverless function (`api/index.js`, configured in `vercel.json`).

1. **Import the repo** at https://vercel.com/new and leave the build settings alone (`vercel.json` sets them).
2. **Environment variables** (Project → Settings → Environment Variables):

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | Supabase **Transaction pooler** URI (Connect → Transaction pooler, port **6543**); suits serverless better than the session pooler |
   | `VITE_SUPABASE_URL` | `https://YOUR-PROJECT-REF.supabase.co` |
   | `VITE_SUPABASE_ANON_KEY` | your publishable key |
   | `CRON_SECRET` | any long random string (protects the daily job) |
   | `PG_POOL_MAX` | `1` |
   | `IMAP_USER`, `IMAP_PASSWORD` | optional, for Gmail receipt forwarding |
3. **Deploy**, then in Supabase → Authentication → URL Configuration set **Site URL** to your Vercel URL (e.g. `https://salapi.vercel.app`) and add `https://salapi.vercel.app/reset-password` to **Redirect URLs**.

**What changes on Vercel.** Serverless functions don't run in the background, so:
- a **daily cron** (`/api/cron`, 06:00 Philippine time) posts auto-pay recurring bills and checks the receipts mailbox (the Hobby plan allows one cron run a day);
- the receipts inbox also checks the mailbox each time you open it, and **Check now** still works;
- migrations run on each function instance's first request.

Every push to `main` redeploys automatically.

## Production (own server)

```
npm run build
npm start        # serves API + built React app on http://localhost:4000
```

When deploying, add your real URL to Supabase's Site URL / Redirect URLs, serve over HTTPS, and keep `.env` out of version control.
