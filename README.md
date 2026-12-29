# SeatSync

**Live seat booking with real-time seat maps and two-layer double-booking prevention.** You pick an exact seat, hold it for 5 minutes, and pay. Everyone else viewing the same event sees seats get held, released and booked instantly. Fifty people clicking the same seat at the same millisecond still produce exactly one booking.

![Live seat map](docs/screenshots/seatmap.png)

*Blue: your held seats, with the hold countdown. Amber: seats another user is holding right now. Grey: booked. The amber seats appeared without a page reload.*

**Stack:** Next.js 16 · React 19 · TypeScript · Tailwind CSS · Node.js · Express 5 · Socket.io · PostgreSQL 16 · Redis 7 · Zod · JWT · Vitest · Docker/Podman · GitHub Actions

---

## How double booking is prevented

```mermaid
sequenceDiagram
  participant U as Browser
  participant A as API (Express + Socket.io)
  participant R as Redis
  participant P as PostgreSQL
  U->>A: POST /events/:id/seats/:seat/hold
  A->>R: SET seat:lock:{event}:{seat} {user} NX EX 300 (Lua: also per-user limit)
  R-->>A: OK, or nil if someone else holds it (409)
  A-->>U: 200 { expiresAt }  and  seat:held to the event's room
  U->>A: POST /bookings/confirm  (Idempotency-Key)
  A->>P: existing order for this key? return it (200, replayed)
  A->>R: does this user still hold every seat?
  A->>P: BEGIN · INSERT order · SELECT seats ... FOR UPDATE · still AVAILABLE?
  A->>P: INSERT bookings (UNIQUE seat_id) · UPDATE seats BOOKED · COMMIT
  A->>R: release holds (compare-and-delete Lua)
  A-->>U: 201 order  and  seat:booked to the room
  R--)A: hold key expired (keyspace notification)
  A--)U: seat:released to the room
```

1. **Redis hold (fast path).** `SET seat:lock:{eventId}:{seatId} {userId} NX EX 300` runs inside a Lua script that also enforces "max 6 held seats per user" atomically. Exactly one of any number of simultaneous clicks gets the seat. The rest get `409` before touching Postgres.
2. **PostgreSQL row lock (source of truth).** Checkout re-checks that the user still holds every seat, then in one transaction runs `SELECT … FOR UPDATE` (in id order, so concurrent multi-seat checkouts can't deadlock), confirms the seats are still `AVAILABLE`, writes the order and bookings, and marks the seats `BOOKED`. This layer also covers a hold that expires between the Redis check and the commit.
3. **Database constraint (last resort).** `UNIQUE (bookings.seat_id)`: even a bug in the code above can't store two bookings for one seat.
4. **Idempotent checkout.** Every checkout sends an `Idempotency-Key`. A retry (double-click, network timeout) returns the original order with `200` and `Idempotent-Replayed: true`, enforced by `UNIQUE (orders.user_id, idempotency_key)`. Reusing a key for *different* seats returns `422`.
5. **Safe release.** Holds are released with compare-and-delete Lua (`if GET == me then DEL`). A plain `DEL` could delete a lock that expired and was re-acquired by someone else.

## Results

### `npm run test:concurrency`

Real output against the running API and database:

```
──────────────────────────────────────────────────────────────────
 1. 50 users book seat A1 at the same moment (25 ms)
──────────────────────────────────────────────────────────────────
 Total requests: 50 | 201 Created: 1 | 409 Conflict: 49 | DB booked rows for A1: 1
──────────────────────────────────────────────────────────────────
 2. 20 parallel checkouts of held seat A2, different idempotency keys
──────────────────────────────────────────────────────────────────
 Responses  201: 1  409: 19   | DB booked rows for A2: 1
──────────────────────────────────────────────────────────────────
 3. 20 parallel retries of one checkout, same idempotency key
──────────────────────────────────────────────────────────────────
 Responses  200: 19  201: 1   | distinct orders returned: 1 | orders in DB: 1 | booked rows: 1
──────────────────────────────────────────────────────────────────
```

- **Scenario 1** is the Redis layer: 49 of 50 users are turned away at the hold.
- **Scenario 2** gets past Redis on purpose (one user, 20 different keys, all holding the seat), so only the **Postgres row lock** stands between them and 20 bookings.
- **Scenario 3** is idempotency.

The same script runs in CI on every push.

### Tests: `npm test` (backend)

**13 integration tests** against real Postgres and Redis:
- the Redis layer: 50 concurrent holds and exactly 1 winner, the per-user limit under concurrency, compare-and-delete release, expired holds
- the booking transaction: a multi-seat order, idempotent replays, a reused key returning `422`, missing holds, 15 parallel checkouts giving 1 booking, and 10 same-key retries giving 1 order

### Verified in the browser

User A (headless Chrome) clicked two seats while user B held three seats through the API. A's map showed B's seats as held with no reload. When B released one, it turned available on A's screen, and A's payment confirmed the booking live. A hold left to expire (3-second TTL in a test run) was pushed to every viewer as `seat:released` by Redis keyspace notifications, with no polling.

## Features

- **Events catalog:** search across title, venue, category and city, city filters, and **keyset (cursor) pagination** on `(event_date, id)` with an opaque cursor. It's stable when new events are added and doesn't slow down on deep pages the way `OFFSET` does.
- **Seat map:** 10 seeded events × 96 seats (rows A–H × 12, with an aisle), in VIP, Regular and Balcony price tiers. The state comes from one HTTP snapshot, then live Socket.io deltas in a per-event room. It re-syncs automatically after a reconnect.
- **Hold timer:** a 5:00 countdown that turns red in the last minute, adjusted for clock skew using the server's time.
- **Checkout:** up to 6 seats in one order, with simulated payment. A network failure tells you to press Pay again; it can't charge twice.
- **My bookings:** ticket-style order cards with cursor pagination.
- **Auth:** email/password with bcrypt and a JWT. Seat maps are public; holding and booking need a sign-in.

## Screens

| Catalog | My bookings |
|---|---|
| ![Catalog](docs/screenshots/catalog.png) | ![Bookings](docs/screenshots/bookings.png) |

![Booked](docs/screenshots/booked.png)

## Run it locally

Requirements: Node 22+, and Podman or Docker.

**Everything in containers:**

```bash
podman compose up -d --build        # or: docker compose up -d --build
```

Open **http://localhost:3002**. The API runs on :4100 and seeds 10 events on first start.

**For development:**

```bash
cp .env.example backend/.env
podman compose up -d postgres redis
cd backend && npm install && npm run seed && npm run dev     # API + Socket.io on :4100
cd frontend && npm install && npm run dev                    # web on :3002
```

**Tests:**

```bash
cd backend && npm test                      # 13 integration tests (needs postgres + redis up)
npm install && npm run test:concurrency     # from the repo root, with the API running
```

To see it live, open the same event in **two browser windows with two different accounts** and hold seats in one.

## API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | — | Returns a JWT |
| GET | `/api/events?q=&city=&cursor=&limit=` | — | Upcoming events, keyset paginated |
| GET | `/api/events/:id` | — | Event details |
| GET | `/api/events/:id/seats` | optional | Seat map: `AVAILABLE` / `HELD` / `BOOKED`, `mine`, `holdExpiresAt` |
| POST / DELETE | `/api/events/:id/seats/:seatId/hold` | JWT | Hold (`409 SEAT_HELD` / `SEAT_BOOKED` / `HOLD_LIMIT`) / release |
| POST | `/api/bookings/confirm` | JWT + `Idempotency-Key` | Checkout. `201` new, `200` replay, `409` hold expired or seat taken, `422` key reused |
| GET | `/api/bookings?cursor=` | JWT | My orders |
| Socket.io | `event:join` → `seat:held` / `seat:released` / `seat:booked` | — | Live updates per event room. Holder ids are never broadcast |

## Design notes

- **Holds belong in Redis, bookings in Postgres.** A hold is temporary and needs a TTL and an atomic set-if-absent, which Redis does natively and cheaply. A booking is permanent money-backed state, so it needs transactions and constraints.
- **Expiry is an event, not a cron job.** Redis is started with `notify-keyspace-events Ex`. When a hold key expires, the API turns that `expired` event into `seat:released` for the room, so no sweeper process scans for stale holds.
- **No holder ids on the wire.** Broadcasts say *that* a seat is held, not *who* holds it. A client learns its own holds from its HTTP responses and the `mine` flag in the snapshot.
- **Next.js 16 Cache Components:** the header reads auth from `localStorage` and streams in under `<Suspense>`. Rendering the account area only after mount avoids a hydration mismatch between server and client HTML.
- **Scaling further:** with several API instances, Socket.io would need the Redis adapter so a hold on one instance reaches viewers on another. The hold Lua script reads keys derived from a user's hold set, so it targets a single Redis node rather than Redis Cluster.

## Project layout

```
seatsync/
├── docker-compose.yml           # Postgres 16, Redis 7 (keyspace notifications), api, web
├── backend/src/
│   ├── index.ts · app.ts        # one HTTP server for Express and Socket.io
│   ├── realtime.ts              # rooms per event, expired-hold listener
│   ├── routes/                  # auth, events, seats, bookings
│   ├── services/                # lockService (Redis + Lua), bookingService (Postgres tx) + tests
│   └── db/                      # schema.sql, seed (10 events × 96 seats), migrate
├── frontend/src/
│   ├── app/                     # catalog, events/[id] seat map, bookings, login
│   ├── hooks/useLiveSeats.ts    # snapshot + Socket.io deltas + resync on reconnect
│   └── components/              # SeatMap, Header
├── scripts/concurrency-test.ts  # 50-user race, row-lock race, idempotent retries
└── .github/workflows/ci.yml
```
