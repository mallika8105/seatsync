import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export interface AuthUser { id: number; name: string; email: string }

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user?: AuthUser } }
}

export const signToken = (u: AuthUser) => jwt.sign({ name: u.name, email: u.email }, config.jwtSecret, { subject: String(u.id), expiresIn: '12h' });

export function verifyToken(token: string): AuthUser {
  const c = jwt.verify(token, config.jwtSecret) as { sub: string; name: string; email: string };
  return { id: Number(c.sub), name: c.name, email: c.email };
}

const bearer = (req: Request) => {
  const h = req.header('authorization');
  return h?.startsWith('Bearer ') ? h.slice(7) : undefined;
};

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = bearer(req);
  if (!token) return void res.status(401).json({ error: 'UNAUTHENTICATED' });
  try {
    req.user = verifyToken(token);
    next();
  } catch (err) {
    res.status(401).json({ error: err instanceof jwt.TokenExpiredError ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN' });
  }
}

/** Attaches the user when a valid token is present; anonymous otherwise (seat maps are public). */
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req);
  if (token) {
    try { req.user = verifyToken(token); } catch { /* treat as anonymous */ }
  }
  next();
}
