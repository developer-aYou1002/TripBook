-- Run before schema.sql. Authentication and travel device grants are separate.
BEGIN;
CREATE SCHEMA IF NOT EXISTS tripbook;
REVOKE ALL ON SCHEMA tripbook FROM PUBLIC;
CREATE TABLE IF NOT EXISTS tripbook.accounts (
  id text PRIMARY KEY,
  email text UNIQUE,
  created timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Upgrade an existing 3.4 database in place. An old identity only becomes
-- sign-in capable after its owner sets credentials in an existing session.
ALTER TABLE tripbook.accounts ALTER COLUMN email DROP NOT NULL;
ALTER TABLE tripbook.accounts ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE tripbook.accounts ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE tripbook.accounts ADD COLUMN IF NOT EXISTS recovery_hash bytea;
CREATE UNIQUE INDEX IF NOT EXISTS accounts_login_name
  ON tripbook.accounts (lower(username COLLATE "C"));
-- 3.6: add a stable public number without replacing the internal ID.
ALTER TABLE tripbook.accounts ADD COLUMN IF NOT EXISTS profile_id bigint GENERATED ALWAYS AS IDENTITY (START WITH 10001);
CREATE UNIQUE INDEX IF NOT EXISTS profile_number ON tripbook.accounts(profile_id);
ALTER TABLE tripbook.accounts ADD COLUMN IF NOT EXISTS nickname text;
ALTER TABLE tripbook.accounts ADD COLUMN IF NOT EXISTS avatar text NOT NULL DEFAULT 'sea';
ALTER TABLE tripbook.accounts ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS tripbook.registration_codes (
  id text PRIMARY KEY,
  digest bytea UNIQUE NOT NULL,
  issuer text REFERENCES tripbook.accounts(id) ON DELETE CASCADE,
  created timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires timestamptz NOT NULL,
  remaining integer NOT NULL CHECK (remaining BETWEEN 0 AND 10),
  grants_admin boolean NOT NULL DEFAULT false,
  CHECK (issuer IS NULL OR NOT grants_admin)
);
REVOKE ALL ON tripbook.registration_codes FROM PUBLIC;
CREATE INDEX IF NOT EXISTS codes_by_issuer ON tripbook.registration_codes(issuer,expires);
CREATE TABLE IF NOT EXISTS tripbook.sessions (
  id text PRIMARY KEY,
  account text NOT NULL REFERENCES tripbook.accounts(id) ON DELETE CASCADE,
  token bytea UNIQUE NOT NULL,
  device text NOT NULL,
  added timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_by_account ON tripbook.sessions(account,expires);
CREATE INDEX IF NOT EXISTS sessions_expiry ON tripbook.sessions(expires);
-- No secrets or raw login names in the throttle table. Shared by all function instances.
CREATE TABLE IF NOT EXISTS tripbook.auth_limits (
  bucket bytea PRIMARY KEY,
  count integer NOT NULL,
  expires timestamptz NOT NULL
);
REVOKE ALL ON tripbook.accounts, tripbook.sessions, tripbook.auth_limits FROM PUBLIC;
COMMIT;
