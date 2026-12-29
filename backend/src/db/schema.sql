-- SeatSync schema (idempotent)

CREATE TABLE IF NOT EXISTS users (
  id            BIGSERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
  id          BIGSERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  category    TEXT NOT NULL,
  venue       TEXT NOT NULL,
  city        TEXT NOT NULL,
  event_date  TIMESTAMPTZ NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Keyset pagination: upcoming events ordered by (event_date, id)
CREATE INDEX IF NOT EXISTS events_date_id_idx ON events (event_date, id);

DO $$ BEGIN
  CREATE TYPE seat_tier AS ENUM ('VIP', 'REGULAR', 'BALCONY');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE seat_status AS ENUM ('AVAILABLE', 'BOOKED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Holds live in Redis (they expire); only the durable BOOKED state lives here.
CREATE TABLE IF NOT EXISTS event_seats (
  id          BIGSERIAL PRIMARY KEY,
  event_id    BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  row_label   TEXT NOT NULL,
  seat_number INT NOT NULL,
  tier        seat_tier NOT NULL,
  price       INT NOT NULL CHECK (price > 0),          -- rupees
  status      seat_status NOT NULL DEFAULT 'AVAILABLE',
  version     INT NOT NULL DEFAULT 0,                  -- bumped on every state change
  CONSTRAINT event_seats_position_uniq UNIQUE (event_id, row_label, seat_number)
);
CREATE INDEX IF NOT EXISTS event_seats_event_idx ON event_seats (event_id);

-- One order per checkout; the idempotency key makes a retried "Pay" return the same order.
CREATE TABLE IF NOT EXISTS orders (
  id              BIGSERIAL PRIMARY KEY,
  user_id         BIGINT NOT NULL REFERENCES users(id),
  event_id        BIGINT NOT NULL REFERENCES events(id),
  idempotency_key TEXT NOT NULL,
  total_amount    INT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'CONFIRMED',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT orders_user_idem_uniq UNIQUE (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS orders_user_created_idx ON orders (user_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS bookings (
  id         BIGSERIAL PRIMARY KEY,
  order_id   BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  user_id    BIGINT NOT NULL REFERENCES users(id),
  event_id   BIGINT NOT NULL REFERENCES events(id),
  seat_id    BIGINT NOT NULL REFERENCES event_seats(id),
  amount     INT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'CONFIRMED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Last line of defence: the database itself refuses a second booking of a seat.
  CONSTRAINT bookings_seat_uniq UNIQUE (seat_id)
);
CREATE INDEX IF NOT EXISTS bookings_order_idx ON bookings (order_id);
