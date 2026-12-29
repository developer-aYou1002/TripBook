-- Initial migration. Keep tables out of the public Data API schema.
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
CREATE UNIQUE INDEX IF NOT EXISTS single_owner ON tripbook.devices(room) WHERE owner;
CREATE TABLE IF NOT EXISTS tripbook.invites (
  room text PRIMARY KEY REFERENCES tripbook.rooms(id) ON DELETE CASCADE,
  digest bytea NOT NULL UNIQUE,
  expires timestamptz NOT NULL
);
REVOKE ALL ON tripbook.rooms, tripbook.devices, tripbook.invites FROM PUBLIC;
COMMIT;
