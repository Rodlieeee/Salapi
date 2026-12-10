import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { errorHandler } from './errors.js';
import wallets from './routes/wallets.js';
import categories from './routes/categories.js';
import transactions from './routes/transactions.js';
import budgets from './routes/budgets.js';
import recurring, { processAutoBills } from './routes/recurring.js';
import analytics from './routes/analytics.js';
import importCsv from './routes/importCsv.js';
import { inbox, inbound } from './routes/inbox.js';
import { requireAuth } from './auth.js';
import { pollImap } from './services/imap.js';

/** The Express app without any startup work: used by the local server (index.ts) and by Vercel (api/index.js). */
export const app = express();
app.use(cors());
app.use(express.json({ limit: '4mb' })); // Vercel rejects request bodies over 4.5 MB
app.use(express.urlencoded({ extended: false, limit: '4mb' }));

// Public routes
app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
app.use('/api/inbound', inbound); // inbound-email webhook, authenticated by the secret token in the URL

// Scheduled job (Vercel Cron). Vercel sends "Authorization: Bearer <CRON_SECRET>".
app.get('/api/cron', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const billsPosted = await processAutoBills();
  const receiptsStored = await pollImap();
  res.json({ billsPosted, receiptsStored });
});

// Everything else requires a signed-in user
app.use('/api', requireAuth);
app.use('/api/wallets', wallets);
app.use('/api/categories', categories);
app.use('/api/transactions', transactions);
app.use('/api/budgets', budgets);
app.use('/api/recurring', recurring);
app.use('/api/analytics', analytics);
app.use('/api/import', importCsv);
app.use('/api/inbox', inbox);
app.use('/api', (_req, res) => { res.status(404).json({ error: 'Not found' }); });

// `npm start` serves the built React app from the same server (on Vercel the CDN serves it instead).
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}
app.use(errorHandler);
