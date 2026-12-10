/**
 * Polls a dedicated receipts mailbox (e.g. a Gmail account with an app password) over IMAP.
 * Users forward their GCash / bank emails to  receipts+<their token>@gmail.com ; Gmail
 * delivers plus-addresses to the same inbox, and the token tells us whose receipt it is.
 * Works on localhost: no public URL or domain needed.
 */
import { ImapFlow } from 'imapflow';
import { simpleParser, type ParsedMail } from 'mailparser';
import { findUserByEmail, findUserByToken } from '../auth.js';
import { ingestEmail, type IncomingEmail } from './inbox.js';
import { parseReceipt } from './receiptParser.js';

const cfg = {
  host: process.env.IMAP_HOST || 'imap.gmail.com',
  port: Number(process.env.IMAP_PORT || 993),
  user: process.env.IMAP_USER || '',
  pass: (process.env.IMAP_PASSWORD || '').replace(/\s+/g, ''), // Gmail shows app passwords with spaces
  intervalSec: Number(process.env.IMAP_POLL_SECONDS || 120),
};

export const imapEnabled = Boolean(cfg.user && cfg.pass);

/** receipts@gmail.com + token → receipts+token@gmail.com */
export function forwardingAddressFor(token: string): string | null {
  if (!imapEnabled) return null;
  const [local, domain] = cfg.user.split('@');
  return `${local.split('+')[0]}+${token}@${domain}`;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
function headerEmails(mail: ParsedMail, keys: string[]): string[] {
  return mail.headerLines
    .filter((h) => keys.includes(h.key.toLowerCase()))
    .flatMap((h) => h.line.match(EMAIL_RE) ?? []);
}

/**
 * Work out which Salapi user a message belongs to.
 * `trusted` is true only when the secret +token matched; address matches can be spoofed.
 */
export async function routeMessageWithTrust(mail: ParsedMail): Promise<{ userId: string; trusted: boolean } | null> {
  // 1. receipts+TOKEN@... in any recipient header
  const recipients = headerEmails(mail, ['delivered-to', 'x-forwarded-to', 'x-original-to', 'to', 'cc', 'envelope-to']);
  for (const addr of recipients) {
    const token = addr.match(/\+([a-f0-9]{12})@/i)?.[1];
    if (token) {
      const user = await findUserByToken(token.toLowerCase());
      if (user) return { userId: user, trusted: true };
    }
  }
  // 2. Gmail auto-forward: X-Forwarded-For: original@gmail.com receipts@gmail.com
  for (const addr of headerEmails(mail, ['x-forwarded-for'])) {
    const user = await findUserByEmail(addr);
    if (user) return { userId: user, trusted: false };
  }
  // 3. Gmail forwarding confirmation ("...Receive Mail from you@gmail.com")
  const verify = parseReceipt({ from: mail.from?.text, subject: mail.subject, text: mail.text }).verification;
  if (verify?.forEmail) {
    const user = await findUserByEmail(verify.forEmail);
    if (user) return { userId: user, trusted: false };
  }
  // 4. Forwarded by hand (From = the user) or the receipt was addressed to the user
  for (const addr of [...headerEmails(mail, ['from', 'reply-to']), ...recipients]) {
    const user = await findUserByEmail(addr);
    if (user) return { userId: user, trusted: false };
  }
  return null;
}

export async function routeMessage(mail: ParsedMail): Promise<string | null> {
  return (await routeMessageWithTrust(mail))?.userId ?? null;
}

export function toIncoming(mail: ParsedMail): IncomingEmail {
  return {
    messageId: mail.messageId ?? null,
    from: mail.from?.text ?? '',
    subject: mail.subject ?? '',
    text: mail.text ?? '',
    html: typeof mail.html === 'string' ? mail.html : '',
    date: mail.date ?? new Date(),
  };
}

let running: Promise<number> | null = null;
let lastError: string | null = null;
let lastRun: Date | null = null;

export function imapStatus() {
  // On Vercel nothing runs in the background: mail is checked when the inbox page opens and by the daily cron.
  return { enabled: imapEnabled, lastRun, lastError, intervalSec: cfg.intervalSec, background: !process.env.VERCEL };
}

/** Fetch unread messages, ingest the ones we can route, mark them read. Returns how many were stored. */
export function pollImap(): Promise<number> {
  if (!imapEnabled) return Promise.resolve(0);
  if (running) return running; // a poll is already in progress; share its result
  running = (async () => {
    const client = new ImapFlow({
      host: cfg.host, port: cfg.port, secure: true, auth: { user: cfg.user, pass: cfg.pass }, logger: false,
    });
    let stored = 0;
    try {
      await client.connect();
      const lock = await client.getMailboxLock('INBOX');
      try {
        const uids = (await client.search({ seen: false }, { uid: true })) || [];
        for (const uid of uids.slice(0, 100)) {
          const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
          if (!msg || !msg.source) continue;
          const mail = await simpleParser(msg.source);
          const route = await routeMessageWithTrust(mail);
          if (route) {
            const r = await ingestEmail(route.userId, toIncoming(mail), 'imap', { trusted: route.trusted });
            if (r) stored++;
          } else {
            console.warn(`Receipts inbox: no matching user for "${mail.subject}" from ${mail.from?.text}`);
          }
          await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
        }
      } finally {
        lock.release();
      }
      await client.logout();
      lastError = null;
    } catch (err) {
      lastError = (err as Error).message;
      console.error('Receipts inbox (IMAP) error:', lastError);
      try { await client.logout(); } catch { /* ignore */ }
    } finally {
      lastRun = new Date();
      running = null;
    }
    return stored;
  })();
  return running;
}

export function startImapPolling() {
  if (!imapEnabled) {
    console.log('Receipts inbox: IMAP not configured (set IMAP_USER and IMAP_PASSWORD to enable email forwarding).');
    return;
  }
  console.log(`Receipts inbox: checking ${cfg.user} every ${cfg.intervalSec}s`);
  pollImap();
  setInterval(() => { pollImap(); }, cfg.intervalSec * 1000);
}
