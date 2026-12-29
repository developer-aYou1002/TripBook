-- Apply auth.sql first. Keep tables out of the public Data API schema.
BEGIN;
CREATE SCHEMA IF NOT EXISTS tripbook;
REVOKE ALL ON SCHEMA tripbook FROM PUBLIC;
CREATE TABLE IF NOT EXISTS tripbook.rooms (
  id text PRIMARY KEY,
  revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  trip text NOT NULL CHECK (octet_length(trip) <= 5242880)
);
CREATE TABLE IF NOT EXISTS tripbook.devices (
  id text PRIMARY KEY,
  room text NOT NULL REFERENCES tripbook.rooms(id) ON DELETE CASCADE,
  device text NOT NULL CHECK (length(device) BETWEEN 1 AND 64),
  owner boolean NOT NULL,
  token bytea NOT NULL UNIQUE,
  added timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS members ON tripbook.devices(room);

CREATE TABLE IF NOT EXISTS tripbook.invites (
  room text PRIMARY KEY REFERENCES tripbook.rooms(id) ON DELETE CASCADE,
  digest bytea NOT NULL UNIQUE,
  expires timestamptz NOT NULL
);
REVOKE ALL ON tripbook.rooms, tripbook.devices, tripbook.invites FROM PUBLIC;
-- V3.4. An anonymous device remains an independent membership. A signed-in
-- device is a session-scoped credential for a persistent account membership.
-- Signing out removes only the former. No email or raw token goes in a trip.
ALTER TABLE tripbook.rooms ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '';
ALTER TABLE tripbook.devices ADD COLUMN IF NOT EXISTS session text REFERENCES tripbook.sessions(id) ON DELETE CASCADE;
ALTER TABLE tripbook.devices ADD COLUMN IF NOT EXISTS viewer boolean NOT NULL DEFAULT false;
ALTER TABLE tripbook.invites ADD COLUMN IF NOT EXISTS viewer boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS single_guest_owner ON tripbook.devices(room)
  WHERE owner AND session IS NULL;
DROP INDEX IF EXISTS tripbook.single_owner;
CREATE UNIQUE INDEX IF NOT EXISTS session_trip ON tripbook.devices(session, room);
CREATE TABLE IF NOT EXISTS tripbook.memberships (
  id text PRIMARY KEY,
  room text NOT NULL REFERENCES tripbook.rooms(id) ON DELETE CASCADE,
  account text NOT NULL REFERENCES tripbook.accounts(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','editor','viewer')),
  device text NOT NULL,
  added timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (account, room)
);
CREATE UNIQUE INDEX IF NOT EXISTS single_account_owner ON tripbook.memberships(room) WHERE role='owner';
CREATE INDEX IF NOT EXISTS room_accounts ON tripbook.memberships(room);

-- Backups survive closure of a room. Room + revision record provenance only.
CREATE TABLE IF NOT EXISTS tripbook.backups (
  id text PRIMARY KEY,
  account text NOT NULL REFERENCES tripbook.accounts(id) ON DELETE CASCADE,
  room text,
  revision bigint,
  title text NOT NULL,
  trip text NOT NULL CHECK (octet_length(trip) <= 5242880),
  created timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Clock granularity differs by host. Keep ordering stable across ties and
-- clock resets, including a batch of simultaneous account backups.
ALTER TABLE tripbook.backups ADD COLUMN IF NOT EXISTS seq bigint GENERATED ALWAYS AS IDENTITY;
CREATE INDEX IF NOT EXISTS history_by_sequence ON tripbook.backups(account,seq DESC);
REVOKE ALL ON tripbook.memberships, tripbook.backups FROM PUBLIC;
COMMIT;
