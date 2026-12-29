import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string, public details?: unknown) {
    super(message ?? code);
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return void res.status(err.status).json({ error: err.code, message: err.message, details: err.details });
  if (err instanceof ZodError) return void res.status(400).json({ error: 'VALIDATION_FAILED', details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  if (err instanceof SyntaxError && 'body' in err) return void res.status(400).json({ error: 'MALFORMED_JSON' });
  console.error('[api] unhandled', err);
  res.status(500).json({ error: 'INTERNAL_ERROR' });
}

/** Opaque keyset cursor: base64url("<sort value>|<id>"). */
export const encodeCursor = (value: string, id: number) => Buffer.from(`${value}|${id}`).toString('base64url');
export function decodeCursor(cursor: string | undefined): { value: string; id: number } | null {
  if (!cursor) return null;
  const [value, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (!value || !id || Number.isNaN(Number(id))) throw new HttpError(400, 'BAD_CURSOR');
  return { value, id: Number(id) };
}
