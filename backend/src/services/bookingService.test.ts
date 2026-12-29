import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { pool } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { LockService } from './lockService.js';
import { confirmBooking } from './bookingService.js';

// Integration tests: real Postgres (a throwaway event) and Redis db 14 (lock tests use 15; files run in parallel).
const redis = new Redis((process.env.REDIS_URL ?? 'redis://localhost:6391') + '/14');
const locks = new LockService(redis, 60, 6);
let eventId: number;
let seatIds: number[];
let alice: number;
let bob: number;
const run = Date.now().toString(36);

async function user(name: string) {
  const { rows } = await pool.query<{ id: number }>("INSERT INTO users (name, email, password_hash) VALUES ($1, $2, 'x') RETURNING id", [name, `${name}-${run}@test.dev`]);
  return rows[0]!.id;
}

beforeAll(async () => {
  await migrate();
  alice = await user('alice');
  bob = await user('bob');
  const { rows } = await pool.query<{ id: number }>("INSERT INTO events (title, category, venue, city, event_date) VALUES ('Test event', 'Test', 'Hall', 'Pune', NOW() + interval '7 days') RETURNING id");
  eventId = rows[0]!.id;
  const seats = await pool.query<{ id: number }>(
    "INSERT INTO event_seats (event_id, row_label, seat_number, tier, price) SELECT $1, 'A', n, 'REGULAR', 500 FROM generate_series(1, 6) n RETURNING id",
    [eventId],
  );
  seatIds = seats.rows.map((r) => r.id).sort((a, b) => a - b);
});

beforeEach(async () => { await redis.flushdb(); });

afterAll(async () => {
  await pool.query('DELETE FROM bookings WHERE event_id = $1', [eventId]);
  await pool.query('DELETE FROM orders WHERE event_id = $1', [eventId]);
  await pool.query('DELETE FROM events WHERE id = $1', [eventId]);
  await pool.query('DELETE FROM users WHERE id = ANY($1)', [[alice, bob]]);
  await redis.flushdb();
  redis.disconnect();
  await pool.end();
});

const bookedRows = async (seatId: number) => (await pool.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM bookings WHERE seat_id = $1', [seatId])).rows[0]!.n;

describe('confirmBooking', () => {
  it('books held seats in one order and releases the holds', async () => {
    const [s1, s2] = seatIds;
    await locks.hold(eventId, s1!, alice);
    await locks.hold(eventId, s2!, alice);
    const { order, replayed } = await confirmBooking({ userId: alice, eventId, seatIds: [s2!, s1!], idempotencyKey: `k1-${run}` }, locks);
    expect(replayed).toBe(false);
    expect(order.totalAmount).toBe(1000);
    expect(order.seats.map((s) => s.id).sort()).toEqual([s1, s2].sort());
    expect(await redis.exists(`seat:lock:${eventId}:${s1}`)).toBe(0);
    const { rows } = await pool.query("SELECT COUNT(*)::int AS n FROM event_seats WHERE id = ANY($1) AND status = 'BOOKED'", [[s1, s2]]);
    expect(rows[0].n).toBe(2);
  });

  it('returns the same order for a retried idempotency key', async () => {
    const first = await confirmBooking({ userId: alice, eventId, seatIds: [seatIds[0]!, seatIds[1]!], idempotencyKey: `k1-${run}` }, locks);
    expect(first.replayed).toBe(true);
    expect(await bookedRows(seatIds[0]!)).toBe(1);
  });

  it('rejects a reused key for a different booking', async () => {
    await expect(confirmBooking({ userId: alice, eventId, seatIds: [seatIds[2]!], idempotencyKey: `k1-${run}` }, locks)).rejects.toMatchObject({ status: 422, code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('rejects seats the user does not hold', async () => {
    await locks.hold(eventId, seatIds[2]!, bob);
    await expect(confirmBooking({ userId: alice, eventId, seatIds: [seatIds[2]!], idempotencyKey: `k2-${run}` }, locks)).rejects.toMatchObject({ status: 409, code: 'HOLD_EXPIRED' });
  });

  it('lets exactly one of many parallel checkouts for the same seat succeed', async () => {
    const seat = seatIds[3]!;
    await locks.hold(eventId, seat, bob);
    const results = await Promise.allSettled(Array.from({ length: 15 }, (_, i) => confirmBooking({ userId: bob, eventId, seatIds: [seat], idempotencyKey: `race-${run}-${i}` }, locks)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected').every((r) => [409].includes((r as PromiseRejectedResult).reason.status))).toBe(true);
    expect(await bookedRows(seat)).toBe(1);
  });

  it('collapses parallel retries with one key into a single order', async () => {
    const seat = seatIds[4]!;
    await locks.hold(eventId, seat, bob);
    const results = await Promise.all(Array.from({ length: 10 }, () => confirmBooking({ userId: bob, eventId, seatIds: [seat], idempotencyKey: `same-${run}` }, locks)));
    expect(new Set(results.map((r) => r.order.id)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await bookedRows(seat)).toBe(1);
  });
});
