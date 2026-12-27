CREATE TABLE cities (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  catalog_prepared boolean NOT NULL DEFAULT false
);

CREATE TABLE places (
  id uuid PRIMARY KEY,
  city_id uuid NOT NULL REFERENCES cities(id),
  name text NOT NULL,
  description text NOT NULL,
  published boolean NOT NULL DEFAULT false
);

CREATE INDEX places_catalog_idx ON places (city_id, published);

CREATE TABLE trips (
  id uuid PRIMARY KEY,
  city_id uuid NOT NULL REFERENCES cities(id),
  creator_account_id uuid NOT NULL REFERENCES accounts(id),
  start_date date NOT NULL,
  end_date date NOT NULL CHECK (end_date >= start_date),
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE TABLE rosters (
  trip_id uuid PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  locked_at timestamptz,
  next_position bigint NOT NULL DEFAULT 2 CHECK (next_position >= 2)
);

CREATE TABLE members (
  id uuid PRIMARY KEY,
  trip_id uuid NOT NULL REFERENCES rosters(trip_id) ON DELETE CASCADE,
  account_id uuid REFERENCES accounts(id),
  display_name text NOT NULL,
  name_key text NOT NULL,
  position bigint NOT NULL CHECK (position > 0),
  UNIQUE (trip_id, id),
  UNIQUE (trip_id, name_key),
  UNIQUE (trip_id, position),
  UNIQUE (trip_id, account_id),
  CHECK (position <> 1 OR account_id IS NOT NULL)
);

CREATE INDEX members_account_idx ON members (account_id);

CREATE TABLE plan_entries (
  id uuid PRIMARY KEY,
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  place_id uuid NOT NULL REFERENCES places(id),
  visit_date date NOT NULL,
  position bigint NOT NULL CHECK (position > 0),
  UNIQUE (trip_id, visit_date, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE expenses (
  id uuid PRIMARY KEY,
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE RESTRICT,
  payer_id uuid NOT NULL,
  title text NOT NULL CHECK (btrim(title) <> ''),
  amount_kop numeric NOT NULL CHECK (amount_kop > 0 AND amount_kop = trunc(amount_kop) AND amount_kop < 'Infinity'::numeric),
  UNIQUE (id, trip_id),
  FOREIGN KEY (trip_id, payer_id) REFERENCES members(trip_id, id)
);

CREATE INDEX expenses_trip_idx ON expenses (trip_id);

CREATE TABLE expense_members (
  trip_id uuid NOT NULL,
  expense_id uuid NOT NULL,
  member_id uuid NOT NULL,
  PRIMARY KEY (expense_id, member_id),
  FOREIGN KEY (expense_id, trip_id) REFERENCES expenses(id, trip_id) ON DELETE CASCADE,
  FOREIGN KEY (trip_id, member_id) REFERENCES members(trip_id, id)
);

CREATE TABLE shared_plan_links (
  token_hash bytea PRIMARY KEY,
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE
);

CREATE INDEX shared_plan_trip_idx ON shared_plan_links (trip_id);

CREATE TABLE idempotent_requests (
  actor_account_id uuid NOT NULL REFERENCES accounts(id),
  scope text NOT NULL,
  operation_key uuid NOT NULL,
  fingerprint bytea NOT NULL,
  resource_id uuid NOT NULL,
  PRIMARY KEY (actor_account_id, scope, operation_key)
);
