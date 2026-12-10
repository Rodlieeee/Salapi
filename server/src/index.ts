import { app } from './app.js';
import { migrate } from './migrate.js';
import { processAutoBills } from './routes/recurring.js';
import { startImapPolling } from './services/imap.js';

// Long-running server (npm run dev / npm start). On Vercel, api/index.js is used instead.
const port = Number(process.env.PORT ?? 4000);
try {
  await migrate();
} catch (err) {
  console.error(`\n${(err as Error).message}\n`);
  process.exit(1);
}
const posted = await processAutoBills();
if (posted) console.log(`Auto-posted ${posted} recurring bill(s)`);
setInterval(() => processAutoBills().catch(console.error), 60 * 60 * 1000);
startImapPolling();
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
