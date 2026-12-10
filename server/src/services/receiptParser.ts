/**
 * Turns a payment notification email (GCash, Maya, banks...) into a transaction suggestion.
 *
 * Rule-based on purpose: e-wallet/bank email layouts change often and none publish a spec,
 * so instead of one template per provider we look for the pieces every receipt has:
 * an amount in PHP, wording that says money went out or came in, a counterparty,
 * a reference number and a date. The result carries a confidence score so the UI can
 * ask the user to confirm anything uncertain.
 */
import { parseAmount, parseDate } from './csv.js';

export interface EmailInput {
  from?: string;
  subject?: string;
  text?: string;
  html?: string;
  date?: Date | string;
}

export interface ParsedReceipt {
  provider: string | null;      // gcash | maya | bpi | ...
  providerName: string | null;  // display name
  type: 'income' | 'expense' | null;
  amount: number | null;
  merchant: string | null;
  reference: string | null;
  occurred_on: string | null;   // YYYY-MM-DD
  confidence: number;           // 0..1
  verification?: { code: string | null; link: string | null; forEmail: string | null }; // Gmail forwarding confirmation
}

export const PROVIDERS: { id: string; name: string; match: RegExp }[] = [
  { id: 'gcash', name: 'GCash', match: /gcash|mynt\.xyz|globe fintech/i },
  { id: 'maya', name: 'Maya', match: /\bmaya\b|maya\.ph|paymaya/i },
  { id: 'gotyme', name: 'GoTyme', match: /gotyme/i },
  { id: 'seabank', name: 'SeaBank', match: /seabank/i },
  { id: 'shopeepay', name: 'ShopeePay', match: /shopeepay/i },
  { id: 'grabpay', name: 'GrabPay', match: /grabpay/i },
  { id: 'bpi', name: 'BPI', match: /bpi\.com\.ph|\bBPI\b/ },
  { id: 'bdo', name: 'BDO', match: /bdo\.com\.ph|\bBDO\b/ },
  { id: 'unionbank', name: 'UnionBank', match: /unionbank/i },
  { id: 'metrobank', name: 'Metrobank', match: /metrobank/i },
  { id: 'securitybank', name: 'Security Bank', match: /security ?bank/i },
  { id: 'rcbc', name: 'RCBC', match: /\bRCBC\b|rcbc\.com/i },
  { id: 'landbank', name: 'Landbank', match: /landbank/i },
  { id: 'chinabank', name: 'China Bank', match: /china ?bank/i },
  { id: 'pnb', name: 'PNB', match: /\bPNB\b|pnb\.com\.ph/ },
];

const EXPENSE_WORDS = /\b(sent|send money|you(?:'ve| have)? paid|paid|payment(?: to| for)?|purchase[ds]?|debited|withdrawn|withdrawal|bought|charged|spent|transferred to|transfer to|bills? ?pay(?:ment)?|cash[- ]?out|pay bills|scan to pay|qr ?ph payment)\b/gi;
const INCOME_WORDS = /\b(received|you(?:'ve| have)? received|cash[- ]?in|credited|refund(?:ed)?|deposit(?:ed)?|incoming|you got|transfer(?:red)? to your|salary|payroll)\b/gi;
// PHP 1,234.50 | ₱1,234.50 | P1,234.50 (bare P only with centavos) | 1,234.50 PHP
const AMOUNT_RE = /(?:PHP|Php|php|₱)\s?(-?\d[\d,]*(?:\.\d{1,2})?)|\bP(\d[\d,]*\.\d{2})\b|(\d[\d,]*\.\d{2})\s?(?:PHP|Php)\b/g;

export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#8369;|&#x20b1;/gi, '₱')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

/** When an email was forwarded by hand, the original sender is inside the body. */
export function forwardedFrom(text: string): string | null {
  const m = text.match(/-{2,}\s*Forwarded message\s*-{2,}[\s\S]{0,40}?From:\s*([^\n]+)/i)
    ?? text.match(/^From:\s*([^\n]+@[^\n]+)$/im);
  return m ? m[1].trim() : null;
}

function detectProvider(...sources: (string | null | undefined)[]) {
  for (const s of sources) {
    if (!s) continue;
    const p = PROVIDERS.find((x) => x.match.test(s));
    if (p) return p;
  }
  return null;
}

function pickAmount(text: string): number | null {
  const lines = text.split('\n');
  const candidates: { value: number; score: number; index: number }[] = [];
  lines.forEach((line, index) => {
    for (const m of line.matchAll(AMOUNT_RE)) {
      const value = parseAmount(m[1] ?? m[2] ?? m[3]);
      if (value === null || value === 0) continue;
      let score = 0;
      if (/balance|available|limit|points/i.test(line)) score -= 5;  // "Available balance: ₱1,234"
      if (/\bfee\b|service charge|convenience/i.test(line)) score -= 2;
      if (/amount|total|paid|sent|received|transferred|debited|credited|purchase/i.test(line)) score += 3;
      candidates.push({ value: Math.abs(value), score, index });
    }
  });
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || a.index - b.index);
  return candidates[0].score < -1 ? null : candidates[0].value;
}

function count(re: RegExp, s: string) {
  return (s.match(re) ?? []).length;
}

const STOP = /\s+(?:on|with|via|using|for|ref(?:erence)?|amounting|worth|amount|has been|was|is|at \d)\b.*$/i;
function cleanName(s: string): string | null {
  const name = s.replace(STOP, '').replace(/[.,:;!]+$/, '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 50 || /^(php|p|₱)?\s*[\d,.]+$/i.test(name)) return null;
  return name;
}

function pickMerchant(text: string, type: 'income' | 'expense' | null): string | null {
  const labeled = text.match(/\b(?:merchant|biller|recipient|sent to|paid to|receiver|payee|store)(?: name)?\s*[:\-]\s*([^\n]+)/i);
  if (labeled) return cleanName(labeled[1]);
  if (type === 'income') {
    const m = text.match(/\b(?:received|from|sender)\b[^\n]{0,30}?\bfrom\s+([A-Z0-9][^\n]{1,60})/i)
      ?? text.match(/\bfrom\s+([A-Z][^\n]{1,60})/);
    if (m) return cleanName(m[1]);
  }
  const m = text.match(/\b(?:paid|sent|payment|transfer(?:red)?|send money)\b[^\n]{0,40}?\bto\s+([A-Z0-9][^\n]{1,60})/i)
    ?? text.match(/\b(?:purchase|payment|spent|charged)\b[^\n]{0,40}?\bat\s+([A-Z0-9][^\n]{1,60})/i);
  return m ? cleanName(m[1]) : null;
}

function pickReference(text: string): string | null {
  // 'Ref. No. 123', 'Reference Number: BP2026...', 'Transaction ID: MY888'. The value must contain a digit,
  // so a label with no value ("Reference Number") is never captured as the reference itself.
  const m = text.match(/\b(?:ref(?:erence)?|transaction(?: id| no\.?| number)?|trace)\.?\s*(?:no\.?|number|#|id)?\s*[:#.]?\s*((?=[A-Z-]*\d)[A-Z0-9][A-Z0-9-]{5,})/i);
  return m ? m[1] : null;
}

function localISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function pickDate(text: string, fallback?: Date | string): string | null {
  const re = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|[A-Z][a-z]{2,8}\.? \d{1,2},? \d{4}|\d{1,2} [A-Z][a-z]{2,8},? \d{4})\b/g;
  const today = new Date();
  const tomorrow = localISO(new Date(today.getTime() + 864e5));
  const yearAgo = localISO(new Date(today.getTime() - 400 * 864e5));
  for (const m of text.matchAll(re)) {
    const iso = parseDate(m[1]);
    if (iso && iso <= tomorrow && iso >= yearAgo) return iso;
  }
  if (fallback) {
    const d = new Date(fallback);
    if (!Number.isNaN(d.getTime())) return localISO(d);
  }
  return null;
}

/** Gmail sends this when you add a forwarding address; surface the code so the user can approve it. */
function parseGmailVerification(from: string, subject: string, text: string) {
  if (!/forwarding-noreply@google\.com/i.test(from) && !/Gmail Forwarding Confirmation/i.test(subject)) return null;
  const code = subject.match(/#(\d{6,})/)?.[1] ?? text.match(/Confirmation code:\s*(\d+)/i)?.[1] ?? null;
  const link = text.match(/https:\/\/mail(?:-settings)?\.google\.com\/mail\/[^\s>"]+/i)?.[0] ?? null;
  const forEmail = subject.match(/from\s+(\S+@\S+)/i)?.[1] ?? text.match(/(\S+@\S+)\s+has requested to automatically forward/i)?.[1] ?? null;
  return { code, link, forEmail };
}

export function parseReceipt(email: EmailInput): ParsedReceipt {
  const subject = email.subject ?? '';
  const from = email.from ?? '';
  let text = (email.text && email.text.trim()) || (email.html ? htmlToText(email.html) : '');
  if (/<(?:table|div|p|br|td|span|html)\b[^>]*>/i.test(text)) text = htmlToText(text); // HTML pasted as text
  const full = `${subject}\n${text}`;

  const verification = parseGmailVerification(from, subject, text);
  if (verification) {
    return { provider: null, providerName: null, type: null, amount: null, merchant: null, reference: null, occurred_on: null, confidence: 0, verification };
  }

  const provider = detectProvider(from, forwardedFrom(text), subject, text);

  const exp = count(EXPENSE_WORDS, subject) * 2 + count(EXPENSE_WORDS, text);
  const inc = count(INCOME_WORDS, subject) * 2 + count(INCOME_WORDS, text);
  const type: ParsedReceipt['type'] = exp === 0 && inc === 0 ? null : inc > exp ? 'income' : 'expense';

  const amount = pickAmount(full);
  const merchant = pickMerchant(text, type) ?? pickMerchant(subject, type);
  const reference = pickReference(full);
  const occurred_on = pickDate(text, email.date);

  let confidence = 0;
  if (amount !== null) confidence += 0.4;
  if (type !== null) confidence += Math.abs(exp - inc) >= 1 ? 0.25 : 0.1;
  if (provider) confidence += 0.15;
  if (merchant) confidence += 0.1;
  if (reference) confidence += 0.1;

  return {
    provider: provider?.id ?? null,
    providerName: provider?.name ?? null,
    type,
    amount,
    merchant,
    reference,
    occurred_on,
    confidence: Math.round(confidence * 100) / 100,
  };
}

// ---------- Category guessing ----------

const KEYWORD_CATEGORIES: [RegExp, string][] = [
  [/grab(?!pay)|angkas|joyride|move ?it|lalamove|\blrt\b|\bmrt\b|beep|autosweep|easytrip|petron|shell|caltex|seaoil|cleanfuel|toll/i, 'Transportation'],
  [/jollibee|mcdo|mcdonald|kfc|starbucks|chowking|mang inasal|greenwich|foodpanda|grabfood|tim hortons|dunkin|coffee|cafe|restaurant|bakery|pizza|burger|milk ?tea/i, 'Food & Dining'],
  [/puregold|sm (?:super|hyper)market|savemore|robinsons (?:supermarket|easymart)|7-?eleven|alfamart|ministop|uncle john|waltermart|landers|s&r|metro (?:supermarket|gaisano)|grocery/i, 'Groceries'],
  [/meralco|maynilad|manila water|electric|water district/i, 'Utilities'],
  [/pldt|globe|smart|converge|\bdito\b|sky ?cable|sky ?fiber|\bload\b|postpaid|prepaid/i, 'Internet & Phone'],
  [/netflix|spotify|youtube|disney|hbo|apple\.com|icloud|google (?:one|play)|viu|prime video|canva|chatgpt|openai/i, 'Subscriptions'],
  [/shopee|lazada|zalora|temu|shein|tiktok shop|uniqlo|\bsm store\b|department store/i, 'Shopping'],
  [/mercury drug|watsons|southstar|rose pharmacy|generika|hospital|clinic|medical|dental|pharmacy/i, 'Health'],
  [/cinema|sm cinema|steam|playstation|nintendo|concert|ticket/i, 'Entertainment'],
  [/tuition|school|university|college|bookstore|national book/i, 'Education'],
  [/rent|condo|apartment|dorm|association dues/i, 'Rent & Housing'],
];
const INCOME_KEYWORDS: [RegExp, string][] = [
  [/salary|payroll|payslip/i, 'Salary'],
  [/upwork|fiverr|onlinejobs|freelance|invoice|client/i, 'Freelance'],
];

/** Keyword fallback when the user has no history for this merchant yet. */
export function keywordCategory(type: 'income' | 'expense', ...texts: (string | null)[]): string | null {
  const hay = texts.filter(Boolean).join(' ');
  for (const [re, name] of type === 'income' ? INCOME_KEYWORDS : KEYWORD_CATEGORIES) if (re.test(hay)) return name;
  return null;
}
