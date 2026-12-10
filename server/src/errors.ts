import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    res.status(400).json({ error: `${first.path.join('.') || 'input'}: ${first.message}` });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  // Postgres constraint errors
  if (err?.code === '23505') {
    res.status(409).json({ error: 'That already exists.' });
    return;
  }
  if (err?.code === '23503') {
    res.status(409).json({ error: 'This record is still referenced by other data.' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
};
