import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pool } from './pool.js';
import { migrate } from './migrate.js';

/** Venue layout: 8 rows x 12 seats. Rows A-B VIP, C-F Regular, G-H Balcony. */
export const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export const SEATS_PER_ROW = 12;
const TIERS: Record<string, { tier: 'VIP' | 'REGULAR' | 'BALCONY'; factor: number }> = {
  A: { tier: 'VIP', factor: 2 }, B: { tier: 'VIP', factor: 2 },
  C: { tier: 'REGULAR', factor: 1 }, D: { tier: 'REGULAR', factor: 1 }, E: { tier: 'REGULAR', factor: 1 }, F: { tier: 'REGULAR', factor: 1 },
  G: { tier: 'BALCONY', factor: 0.6 }, H: { tier: 'BALCONY', factor: 0.6 },
};

// Fictional line-up for demos. [title, category, venue, city, days from now, base price]
const EVENTS: [string, string, string, string, number, number][] = [
  ['Monsoon Frequencies: Indie Night', 'Concert', 'Riverside Arena', 'Bengaluru', 9, 1299],
  ['The Stand-Up Hour with Kavya Rao', 'Comedy', 'Laugh Lounge', 'Pune', 12, 799],
  ['Raga to Riches: Fusion Live', 'Concert', 'Harbour Hall', 'Mumbai', 15, 1499],
  ['Midsummer Shadows (Theatre)', 'Theatre', 'Ranga Mandira', 'Bengaluru', 18, 999],
  ['Startup Founders Summit 2027', 'Conference', 'Tech Park Convention Centre', 'Hyderabad', 21, 1999],
  ['Retro Bollywood Night', 'Concert', 'Skyline Amphitheatre', 'Chennai', 24, 899],
  ['Late Night Improv Jam', 'Comedy', 'The Basement Stage', 'Bengaluru', 27, 599],
  ['Symphony Under the Stars', 'Concert', 'Garden Bowl', 'Pune', 33, 1799],
  ['Kathak Rhythms Festival', 'Dance', 'Heritage Auditorium', 'Hyderabad', 38, 1099],
  ['Champions League Screening: Final', 'Sports', 'Fanzone Arena', 'Mumbai', 45, 499],
];

export async function seed(): Promise<{ events: number; seats: number }> {
  await migrate();
  const { rows: existing } = await pool.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM events');
  if (existing[0]!.n > 0) return { events: existing[0]!.n, seats: (await pool.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM event_seats')).rows[0]!.n };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [title, category, venue, city, days, base] of EVENTS) {
      const { rows } = await client.query<{ id: number }>(
        `INSERT INTO events (title, category, venue, city, event_date, description)
         VALUES ($1, $2, $3, $4,
                 -- 7:30 PM India time, N days from today
                 (date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') + make_interval(days => $5) + interval '19 hours 30 minutes') AT TIME ZONE 'Asia/Kolkata',
                 $6)
         RETURNING id`,
        [title, category, venue, city, days, `${category} at ${venue}, ${city}. Doors open 30 minutes before the show.`],
      );
      const eventId = rows[0]!.id;
      const values: unknown[] = [];
      const tuples: string[] = [];
      for (const row of ROWS) {
        for (let n = 1; n <= SEATS_PER_ROW; n++) {
          const t = TIERS[row]!;
          values.push(eventId, row, n, t.tier, Math.round((base * t.factor) / 50) * 50 - 1);
          const i = values.length;
          tuples.push(`($${i - 4}, $${i - 3}, $${i - 2}, $${i - 1}, $${i})`);
        }
      }
      await client.query(`INSERT INTO event_seats (event_id, row_label, seat_number, tier, price) VALUES ${tuples.join(',')}`, values);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  const counts = await pool.query<{ e: number; s: number }>('SELECT (SELECT COUNT(*) FROM events)::int AS e, (SELECT COUNT(*) FROM event_seats)::int AS s');
  return { events: counts.rows[0]!.e, seats: counts.rows[0]!.s };
}

const here = fileURLToPath(import.meta.url);
if (process.argv[1] && here === path.resolve(process.argv[1])) {
  seed().then((r) => { console.log(`[seed] ${r.events} events, ${r.seats} seats`); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
}
