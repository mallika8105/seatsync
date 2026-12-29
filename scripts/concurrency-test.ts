/**
 * Proves double booking is impossible under concurrency, against the running API + database.
 *
 *   npm run test:concurrency            # API on http://localhost:4100
 *
 * 1. 50 users try to hold and book the same seat at the same moment (Redis layer)
 * 2. 20 parallel checkouts of one held seat with different idempotency keys (Postgres layer)
 * 3. 20 parallel retries with the same idempotency key (idempotency layer)
 */
import pg from 'pg';

const BASE = process.env.SS_URL ?? 'http://localhost:4100';
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://seatsync:seatsync@localhost:5444/seatsync' });
const EVENT_ID = Number(process.env.EVENT_ID ?? 1);
const run = Date.now().toString(36);

type Seat = { id: number; row: string; number: number; status: string };

async function register(i: number): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `Load user ${i}`, email: `load-${run}-${i}@seatsync.dev`, password: `pw-${run}-${i}-x` }),
  });
  return ((await res.json()) as { token: string }).token;
}

const headers = (token: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, 'content-type': 'application/json', ...extra });
const hold = (token: string, seat: Seat) => fetch(`${BASE}/api/events/${EVENT_ID}/seats/${seat.id}/hold`, { method: 'POST', headers: headers(token) });
const confirm = (token: string, seat: Seat, key: string) =>
  fetch(`${BASE}/api/bookings/confirm`, { method: 'POST', headers: headers(token, { 'idempotency-key': key }), body: JSON.stringify({ eventId: EVENT_ID, seatIds: [seat.id] }) });

async function freeSeats(n: number): Promise<Seat[]> {
  const { seats } = (await (await fetch(`${BASE}/api/events/${EVENT_ID}/seats`)).json()) as { seats: Seat[] };
  const free = seats.filter((s) => s.status === 'AVAILABLE').slice(0, n);
  if (free.length < n) throw new Error(`event ${EVENT_ID} has fewer than ${n} free seats; set EVENT_ID or reseed`);
  return free;
}

const tally = (codes: number[]) => Object.entries(codes.reduce<Record<number, number>>((m, c) => ({ ...m, [c]: (m[c] ?? 0) + 1 }), {})).map(([c, n]) => `${c}: ${n}`).join('  ');
const bookingRows = async (seatId: number) => (await db.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM bookings WHERE seat_id = $1', [seatId])).rows[0]!.n;

async function main() {
  const [seat1, seat2, seat3] = await freeSeats(3);
  const label = (s: Seat) => `${s.row}${s.number}`;
  process.stdout.write('registering 52 test users');
  const tokens = await Promise.all(Array.from({ length: 52 }, (_, i) => register(i)));
  console.log(' done\n');
  const line = '─'.repeat(66);

  // 1. Fifty users race for one seat: each holds, and books if the hold succeeded.
  const racers = tokens.slice(0, 50);
  const t0 = performance.now();
  const outcomes = await Promise.all(racers.map(async (t, i) => {
    const h = await hold(t, seat1!);
    if (h.status !== 200) return h.status;
    return (await confirm(t, seat1!, `race-${run}-${i}`)).status;
  }));
  const ms1 = Math.round(performance.now() - t0);
  console.log(line);
  console.log(` 1. ${racers.length} users book seat ${label(seat1!)} at the same moment (${ms1} ms)`);
  console.log(line);
  console.log(` Total requests: ${outcomes.length} | 201 Created: ${outcomes.filter((c) => c === 201).length} | 409 Conflict: ${outcomes.filter((c) => c === 409).length} | DB booked rows for ${label(seat1!)}: ${await bookingRows(seat1!.id)}`);

  // 2. One user holds a seat, then fires 20 checkouts with different keys (a buggy client).
  //    All pass the Redis check before the first commits, so only the row lock stops them.
  const user = tokens[50]!;
  await hold(user, seat2!);
  const codes2 = await Promise.all(Array.from({ length: 20 }, (_, i) => confirm(user, seat2!, `dup-${run}-${i}`).then((r) => r.status)));
  console.log(line);
  console.log(` 2. 20 parallel checkouts of held seat ${label(seat2!)}, different idempotency keys`);
  console.log(line);
  console.log(` Responses  ${tally(codes2)}   | DB booked rows for ${label(seat2!)}: ${await bookingRows(seat2!.id)}`);

  // 3. The same checkout retried 20 times at once with one key (double click / network retry).
  const user3 = tokens[51]!;
  await hold(user3, seat3!);
  const key = `retry-${run}`;
  const responses3 = await Promise.all(Array.from({ length: 20 }, () => confirm(user3, seat3!, key)));
  const orderIds = new Set(await Promise.all(responses3.map(async (r) => ((await r.json()) as { order?: { id: number } }).order?.id)));
  const orders = (await db.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM orders WHERE idempotency_key = $1', [key])).rows[0]!.n;
  console.log(line);
  console.log(` 3. 20 parallel retries of one checkout, same idempotency key`);
  console.log(line);
  console.log(` Responses  ${tally(responses3.map((r) => r.status))}   | distinct orders returned: ${orderIds.size} | orders in DB: ${orders} | booked rows: ${await bookingRows(seat3!.id)}`);
  console.log(line);

  await db.end();
}

main().catch(async (err) => {
  console.error(err);
  await db.end();
  process.exit(1);
});
