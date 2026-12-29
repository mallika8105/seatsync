import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool, isUniqueViolation } from '../db/pool.js';
import { requireAuth, signToken } from '../lib/auth.js';
import { HttpError } from '../lib/http.js';

const email = z.email().transform((e) => e.toLowerCase());
const password = z.string().min(8, 'At least 8 characters').max(128);

export const authRouter = Router();

authRouter.post('/register', async (req, res) => {
  const body = z.object({ name: z.string().trim().min(1).max(80), email, password }).parse(req.body);
  try {
    const { rows } = await pool.query<{ id: number; name: string; email: string }>(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email',
      [body.name, body.email, await bcrypt.hash(body.password, 10)],
    );
    res.status(201).json({ user: rows[0], token: signToken(rows[0]!) });
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    throw err;
  }
});

authRouter.post('/login', async (req, res) => {
  const body = z.object({ email, password }).parse(req.body);
  const { rows } = await pool.query<{ id: number; name: string; email: string; password_hash: string }>(
    'SELECT id, name, email, password_hash FROM users WHERE email = $1', [body.email],
  );
  const u = rows[0];
  if (!u || !(await bcrypt.compare(body.password, u.password_hash))) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  const user = { id: u.id, name: u.name, email: u.email };
  res.json({ user, token: signToken(user) });
});

authRouter.get('/me', requireAuth, (req, res) => void res.json({ user: req.user }));
