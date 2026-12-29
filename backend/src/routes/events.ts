import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { decodeCursor, encodeCursor, HttpError } from '../lib/http.js';

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  city: z.string().trim().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(6),
  cursor: z.string().optional(),
});

export const eventsRouter = Router();

/**
 * Upcoming events, soonest first, with keyset pagination on (event_date, id):
 * stable under inserts, and O(limit) instead of OFFSET's O(offset + limit).
 */
eventsRouter.get('/', async (req, res) => {
  const q = listQuery.parse(req.query);
  const after = decodeCursor(q.cursor);
  const { rows } = await pool.query(
    `SELECT e.id, e.title, e.category, e.venue, e.city, e.event_date,
            MIN(s.price)::int AS min_price,
            COUNT(*) FILTER (WHERE s.status = 'AVAILABLE')::int AS seats_left
       FROM events e JOIN event_seats s ON s.event_id = e.id
      WHERE e.event_date > NOW()
        AND ($1::text IS NULL OR e.title ILIKE '%' || $1 || '%' OR e.venue ILIKE '%' || $1 || '%' OR e.category ILIKE '%' || $1 || '%' OR e.city ILIKE '%' || $1 || '%')
        AND ($2::text IS NULL OR e.city ILIKE $2)
        AND ($3::timestamptz IS NULL OR (e.event_date, e.id) > ($3::timestamptz, $4::bigint))
      GROUP BY e.id
      ORDER BY e.event_date, e.id
      LIMIT $5`,
    [q.q || null, q.city || null, after?.value ?? null, after?.id ?? null, q.limit + 1],
  );
  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];
  res.json({
    events: page,
    nextCursor: rows.length > q.limit && last ? encodeCursor(last.event_date.toISOString(), last.id) : null,
  });
});

eventsRouter.get('/:id', async (req, res) => {
  const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
  const { rows } = await pool.query(
    `SELECT e.*, COUNT(*) FILTER (WHERE s.status = 'AVAILABLE')::int AS seats_left
       FROM events e JOIN event_seats s ON s.event_id = e.id WHERE e.id = $1 GROUP BY e.id`,
    [id],
  );
  if (!rows[0]) throw new HttpError(404, 'EVENT_NOT_FOUND');
  res.json({ event: rows[0] });
});
