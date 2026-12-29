import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { decodeCursor, encodeCursor, HttpError } from '../lib/http.js';
import { confirmBooking, listOrders } from '../services/bookingService.js';

const confirmBody = z.object({
  eventId: z.number().int().positive(),
  seatIds: z.array(z.number().int().positive()).min(1).max(6),
});
const idempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/, 'Idempotency-Key must be 8-128 characters [A-Za-z0-9_-]');

export const bookingsRouter = Router();
bookingsRouter.use(requireAuth);

bookingsRouter.post('/confirm', async (req, res) => {
  const key = idempotencyKey.safeParse(req.header('idempotency-key'));
  if (!key.success) throw new HttpError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key header (e.g. a UUID) so retries are safe');
  const body = confirmBody.parse(req.body);
  const { order, replayed } = await confirmBooking({ userId: req.user!.id, eventId: body.eventId, seatIds: body.seatIds, idempotencyKey: key.data });
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
  res.status(replayed ? 200 : 201).json({ order });
});

bookingsRouter.get('/', async (req, res) => {
  const q = z.object({ limit: z.coerce.number().int().min(1).max(50).default(10), cursor: z.string().optional() }).parse(req.query);
  const { rows, hasMore } = await listOrders(req.user!.id, q.limit, decodeCursor(q.cursor));
  const last = rows[rows.length - 1];
  res.json({ orders: rows, nextCursor: hasMore && last ? encodeCursor(last.created_at.toISOString(), last.id) : null });
});
