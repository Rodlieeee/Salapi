export type TxType = 'income' | 'expense';
export type WalletKind = 'cash' | 'bank' | 'ewallet' | 'credit' | 'other';

export interface Wallet {
  id: number; name: string; kind: WalletKind; opening_balance: number; balance: number; tx_count?: number;
}
export interface Category { id: number; name: string; kind: TxType; color: string }
export interface Transaction {
  id: number; wallet_id: number; category_id: number | null; type: TxType; amount: number;
  occurred_on: string; note: string; recurring_id: number | null; is_transfer: boolean;
  wallet_name: string; category_name: string | null; category_color: string | null;
}
export interface TxPage {
  items: Transaction[]; total: number; page: number; pageSize: number;
  totals: { income: number; expense: number };
}
export interface BudgetRow {
  category_id: number; name: string; color: string; monthly_limit: number | null; spent: number;
  pct: number | null; status: 'none' | 'ok' | 'warning' | 'over';
}
export interface Bill {
  id: number; name: string; amount: number; wallet_id: number; category_id: number | null;
  day_of_month: number; next_due: string; auto_post: boolean; active: boolean;
  wallet_name: string; category_name: string | null; category_color: string | null; overdue?: boolean;
}
export interface Summary {
  month: string;
  totals: { income: number; expense: number; net: number; count: number };
  previousExpense: number;
  byCategory: { category_id: number | null; name: string; color: string; total: number; count: number }[];
  daily: { day: string; expense: number; income: number; cumulative: number }[];
  trend: { month: string; income: number; expense: number }[];
  wallets: { id: number; name: string; kind: WalletKind; balance: number }[];
  netWorth: number;
  budgets: BudgetRow[];
}

export interface ParsedReceipt {
  provider: string | null; providerName: string | null; type: TxType | null; amount: number | null;
  merchant: string | null; reference: string | null; occurred_on: string | null; confidence: number;
  wallet_id: number | null; category_id: number | null;
  verification?: { code: string | null; link: string | null; forEmail: string | null };
}
export interface InboxReceipt {
  id: number; source: 'imap' | 'webhook' | 'paste'; provider: string | null; from_address: string | null;
  subject: string; body: string; received_at: string; status: 'pending' | 'confirmed' | 'dismissed' | 'verification';
  parsed: ParsedReceipt; transaction_id: number | null; note: string | null;
}
export interface InboxSettings {
  forwardingAddress: string | null; webhookPath: string; auto_confirm: boolean;
  imap: { enabled: boolean; lastRun: string | null; lastError: string | null; intervalSec: number; background: boolean };
  providers: { id: string; name: string; wallet_id: number | null }[];
}
