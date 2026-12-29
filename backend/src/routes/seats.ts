import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { optionalAuth, requireAuth } from '../lib/auth.js';
import { HttpError } from '../lib/http.js';
import { emitSeat } from '../lib/realtime.js';
import { locks } from '../services/lockService.js';

const eventParam = z.object({ id: z.coerce.number().int().positive() });
const seatParams = z.object({ id: z.coerce.number().int().positive(), seatId: z.coerce.number().int().positive() });

export const seatsRouter = Router({ mergeParams: true });

/** Seat map: durable state from Postgres merged with live holds from Redis. */
seatsRouter.get('/', optionalAuth, async (req, res) => {
  const { id } = eventParam.parse(req.params);
  const { rows } = await pool.query<{ id: number; row_label: string; seat_number: number; tier: string; price: number; status: 'AVAILABLE' | 'BOOKED' }>(
    'SELECT id, row_label, seat_number, tier, price, status FROM event_seats WHERE event_id = $1 ORDER BY row_label, seat_number',
    [id],
  );
  if (rows.length === 0) throw new HttpError(404, 'EVENT_NOT_FOUND');
  const holds = await locks.inspect(id, rows.filter((s) => s.status === 'AVAILABLE').map((s) => s.id));
  res.json({
    serverTime: Date.now(),
    seats: rows.map((s) => {
      const h = holds.get(s.id);
      return {
        id: s.id, row: s.row_label, number: s.seat_number, tier: s.tier, price: s.price,
        status: s.status === 'BOOKED' ? 'BOOKED' : h ? 'HELD' : 'AVAILABLE',
        mine: !!h && h.holder === req.user?.id,
        holdExpiresAt: h?.expiresAt ?? null,
      };
    }),
  });
});

seatsRouter.post('/:seatId/hold', requireAuth, async (req, res) => {
  const { id, seatId } = seatParams.parse(req.params);
  const { rows } = await pool.query<{ status: string }>('SELECT status FROM event_seats WHERE id = $1 AND event_id = $2', [seatId, id]);
  if (!rows[0]) throw new HttpError(404, 'SEAT_NOT_FOUND');
  if (rows[0].status === 'BOOKED') throw new HttpError(409, 'SEAT_BOOKED', 'This seat is already booked');

  const result = await locks.hold(id, seatId, req.user!.id);
  if (!result.ok) {
    throw result.reason === 'HOLD_LIMIT'
      ? new HttpError(409, 'HOLD_LIMIT', 'You can hold up to 6 seats at a time')
      : new HttpError(409, 'SEAT_HELD', 'Someone else is holding this seat');
  }
  if (!result.alreadyMine) emitSeat(id, { type: 'seat:held', seatId, expiresAt: result.expiresAt });
  res.json({ seatId, expiresAt: result.expiresAt });
});

seatsRouter.delete('/:seatId/hold', requireAuth, async (req, res) => {
  const { id, seatId } = seatParams.parse(req.params);
  if (!(await locks.release(id, seatId, req.user!.id))) throw new HttpError(409, 'NOT_YOUR_HOLD', 'You are not holding this seat');
  emitSeat(id, { type: 'seat:released', seatId });
  res.status(204).end();
});
