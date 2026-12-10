// Vercel serverless entry point: every /api/* request is routed here (see vercel.json).
// `npm run build` compiles the server to server/dist before Vercel bundles this function.
import { app } from '../server/dist/app.js';
import { migrate } from '../server/dist/migrate.js';

// Apply the (idempotent) migrations once per function instance, on its first request.
let ready;

export default async function handler(req, res) {
  ready ??= migrate().catch((err) => { ready = undefined; throw err; });
  try {
    await ready;
  } catch (err) {
    console.error(err);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Database unavailable. Check DATABASE_URL in the Vercel project settings.' }));
    return;
  }
  return app(req, res);
}
