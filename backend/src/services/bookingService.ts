import type { PoolClient } from 'pg';
import { pool, isUniqueViolation } from '../db/pool.js';
import { HttpError } from '../lib/http.js';
import { emitSeat } from '../lib/realtime.js';
import { locks as defaultLocks, type LockService } from './lockService.js';

export interface ConfirmInput {
  userId: number;
  eventId: number;
  seatIds: number[];
  idempotencyKey: string;
}

export interface OrderView {
  id: number;
  eventId: number;
  totalAmount: number;
  status: string;
  createdAt: string;
  seats: { id: number; row: string; number: number; tier: string; price: number }[];
}

async function loadOrder(db: PoolClient | typeof pool, where: string, params: unknown[]): Promise<OrderView | null> {
  const { rows } = await db.query(
    `SELECT o.id, o.event_id, o.total_amount, o.status, o.created_at,
            COALESCE(json_agg(json_build_object('id', s.id, 'row', s.row_label, 'number', s.seat_number, 'tier', s.tier, 'price', b.amount)
                     ORDER BY s.row_label, s.seat_number) FILTER (WHERE s.id IS NOT NULL), '[]') AS seats
       FROM orders o
       LEFT JOIN bookings b ON b.order_id = o.id
       LEFT JOIN event_seats s ON s.id = b.seat_id
      WHERE ${where}
      GROUP BY o.id`,
    params,
  );
  const r = rows[0];
  return r ? { id: r.id, eventId: r.event_id, totalAmount: r.total_amount, status: r.status, createdAt: r.created_at.toISOString(), seats: r.seats } : null;
}

const sameSeats = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const byOwnKey = 'o.user_id = $1 AND o.idempotency_key = $2';

/**
 * Two-layer double-booking prevention:
 *   1. Redis: every seat must still be held by this user (SET NX EX hold).
 *   2. PostgreSQL: SELECT ... FOR UPDATE on the seat rows, re-check AVAILABLE, then write.
 *      UNIQUE(bookings.seat_id) is a third, last-resort guarantee.
 * The idempotency key makes retries (double clicks, network timeouts) return the first result.
 * Payment is simulated: confirming = paid.
 */
export async function confirmBooking(input: ConfirmInput, locks: LockService = defaultLocks): Promise<{ order: OrderView; replayed: boolean }> {
  const seatIds = [...new Set(input.seatIds)].sort((a, b) => a - b);

  // Retry of a request that already succeeded -> same answer, nothing booked twice.
  const previous = await loadOrder(pool, byOwnKey, [input.userId, input.idempotencyKey]);
  if (previous) {
    const prevSeats = previous.seats.map((s) => s.id).sort((a, b) => a - b);
    if (previous.eventId !== input.eventId || !sameSeats(prevSeats, seatIds)) {
      throw new HttpError(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different booking');
    }
    return { order: previous, replayed: true };
  }

  // Layer 1: the user must still hold every seat in Redis.
  const holds = await locks.inspect(input.eventId, seatIds);
  const notHeld = seatIds.filter((id) => holds.get(id)?.holder !== input.userId);
  if (notHeld.length) throw new HttpError(409, 'HOLD_EXPIRED', 'Your hold on some seats has expired', { seatIds: notHeld });

  const client = await pool.connect();
  let orderId: number;
  try {
    await client.query('BEGIN');
    try {
      const { rows } = await client.query<{ id: number }>(
        'INSERT INTO orders (user_id, event_id, idempotency_key, total_amount) VALUES ($1, $2, $3, 0) RETURNING id',
        [input.userId, input.eventId, input.idempotencyKey],
      );
      orderId = rows[0]!.id;
    } catch (err) {
      // A concurrent request with the same key committed first: return its result.
      if (!isUniqueViolation(err)) throw err;
      await client.query('ROLLBACK');
      const winner = await loadOrder(pool, byOwnKey, [input.userId, input.idempotencyKey]);
      if (!winner) throw err;
      return { order: winner, replayed: true };
    }

    // Layer 2: row locks, taken in id order so concurrent checkouts can't deadlock.
    const { rows: seats } = await client.query<{ id: number; status: string; price: number }>(
      'SELECT id, status, price FROM event_seats WHERE event_id = $1 AND id = ANY($2::bigint[]) ORDER BY id FOR UPDATE',
      [input.eventId, seatIds],
    );
    if (seats.length !== seatIds.length) throw new HttpError(404, 'SEAT_NOT_FOUND');
    const taken = seats.filter((s) => s.status !== 'AVAILABLE').map((s) => s.id);
    if (taken.length) throw new HttpError(409, 'SEAT_ALREADY_BOOKED', 'Some seats were just booked by someone else', { seatIds: taken });

    const values = seats.flatMap((s) => [orderId, input.userId, input.eventId, s.id, s.price]);
    const tuples = seats.map((_, i) => `($${i * 5 + 1}, $${i * 5 + 2}, $${i * 5 + 3}, $${i * 5 + 4}, $${i * 5 + 5})`).join(',');
    try {
      await client.query(`INSERT INTO bookings (order_id, user_id, event_id, seat_id, amount) VALUES ${tuples}`, values);
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, 'SEAT_ALREADY_BOOKED', 'Some seats were just booked by someone else');
      throw err;
    }
    await client.query(`UPDATE event_seats SET status = 'BOOKED', version = version + 1 WHERE id = ANY($1::bigint[])`, [seatIds]);
    await client.query('UPDATE orders SET total_amount = $2 WHERE id = $1', [orderId, seats.reduce((n, s) => n + s.price, 0)]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  // After commit: free the holds and tell every open seat map.
  await Promise.all(seatIds.map((id) => locks.release(input.eventId, id, input.userId)));
  for (const id of seatIds) emitSeat(input.eventId, { type: 'seat:booked', seatId: id });

  return { order: (await loadOrder(pool, 'o.id = $1', [orderId]))!, replayed: false };
}

export async function listOrders(userId: number, limit: number, after: { value: string; id: number } | null) {
  const { rows } = await pool.query(
    `SELECT o.id, o.total_amount, o.status, o.created_at,
            e.id AS event_id, e.title, e.venue, e.city, e.event_date,
            json_agg(json_build_object('row', s.row_label, 'number', s.seat_number, 'tier', s.tier) ORDER BY s.row_label, s.seat_number) AS seats
       FROM orders o
       JOIN events e ON e.id = o.event_id
       JOIN bookings b ON b.order_id = o.id
       JOIN event_seats s ON s.id = b.seat_id
      WHERE o.user_id = $1
        AND ($2::timestamptz IS NULL OR (o.created_at, o.id) < ($2::timestamptz, $3::bigint))
      GROUP BY o.id, e.id
      ORDER BY o.created_at DESC, o.id DESC
      LIMIT $4`,
    [userId, after?.value ?? null, after?.id ?? null, limit + 1],
  );
  return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
}
