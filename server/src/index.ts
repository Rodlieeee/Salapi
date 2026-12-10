import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { migrate } from './migrate.js';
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
import { startImapPolling } from './services/imap.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: false, limit: '5mb' }));

// Public routes
app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
app.use('/api/inbound', inbound); // inbound-email webhook, authenticated by the secret token in the URL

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

// In production, serve the built React app from the same server.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}
app.use(errorHandler);

const port = Number(process.env.PORT ?? 4000);
await migrate();
const posted = await processAutoBills();
if (posted) console.log(`Auto-posted ${posted} recurring bill(s)`);
setInterval(() => processAutoBills().catch(console.error), 60 * 60 * 1000);
startImapPolling();
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
