-- TravelVibe PostgreSQL / Relational Production Schema
-- Target tables matching API contracts with atomic seat checks and idempotent bookings.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  role_preference TEXT NOT NULL DEFAULT 'PASSENGER' CHECK (role_preference IN ('PASSENGER', 'DRIVER')),
  phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  emergency_contact_name TEXT DEFAULT '',
  emergency_contact_phone TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  vehicle_type TEXT NOT NULL,
  total_seats INTEGER NOT NULL CHECK (total_seats >= 2),
  registration_no TEXT DEFAULT '',
  rc_verified BOOLEAN NOT NULL DEFAULT FALSE,
  dl_verified BOOLEAN NOT NULL DEFAULT FALSE,
  insurance_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rides (
  id TEXT PRIMARY KEY,
  driver_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  vehicle_id TEXT REFERENCES vehicles(id) ON DELETE SET NULL,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  departure_at TIMESTAMPTZ NOT NULL,
  buffer_mins INTEGER NOT NULL DEFAULT 15,
  pickup_landmark TEXT DEFAULT '',
  ride_mode TEXT NOT NULL DEFAULT 'FUEL_TOLL_SPLIT' CHECK (ride_mode IN ('FUEL_TOLL_SPLIT', 'PER_SEAT_TICKET')),
  price_per_seat INTEGER NOT NULL CHECK (price_per_seat > 0),
  seats_total_offered INTEGER NOT NULL CHECK (seats_total_offered >= 1),
  seats_available INTEGER NOT NULL CHECK (seats_available >= 0 AND seats_available <= seats_total_offered),
  gender_preference TEXT NOT NULL DEFAULT 'ANYONE' CHECK (gender_preference IN ('ANYONE', 'FEMALE_ONLY', 'CUSTOM_MIX')),
  luggage_space TEXT NOT NULL DEFAULT 'ENOUGH' CHECK (luggage_space IN ('LOW', 'ENOUGH', 'LOTS')),
  auto_approve BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'COMPLETED', 'CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rides_route_departure
  ON rides (origin, destination, departure_at)
  WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS ride_stops (
  id TEXT PRIMARY KEY,
  ride_id TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL CHECK (stop_order >= 1),
  location_name TEXT NOT NULL,
  distance_from_origin_km NUMERIC(7, 2),
  UNIQUE (ride_id, stop_order)
);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  ride_id TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  passenger_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  idempotency_key TEXT UNIQUE,
  seats_requested INTEGER NOT NULL CHECK (seats_requested >= 1),
  luggage_space TEXT NOT NULL DEFAULT 'ENOUGH' CHECK (luggage_space IN ('LOW', 'ENOUGH', 'LOTS')),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'DECLINED', 'CANCELLED', 'COMPLETED')),
  emergency_contact_name TEXT DEFAULT '',
  emergency_contact_phone TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_bookings_ride_status ON bookings (ride_id, status);
CREATE INDEX IF NOT EXISTS idx_bookings_passenger ON bookings (passenger_id, created_at DESC);

-- Reference atomic PostgreSQL booking transaction:
-- BEGIN;
-- UPDATE rides
-- SET seats_available = seats_available - $1
-- WHERE id = $2 AND status = 'ACTIVE' AND seats_available >= $1
-- RETURNING id, seats_available;
-- -- Proceed only when a row is returned:
-- INSERT INTO bookings (id, ride_id, passenger_id, idempotency_key, seats_requested, status)
-- VALUES ($3, $2, $4, $5, $1, 'APPROVED');
-- COMMIT;
