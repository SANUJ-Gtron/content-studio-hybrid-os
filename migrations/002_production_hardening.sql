-- Content Studio Hybrid OS (V3) — Production Hardening Tables (Backups, Idempotency Keys, RBAC Users)
-- Compatible with PostgreSQL 14+ and Supabase PostgreSQL.

CREATE TABLE IF NOT EXISTS studio_backups (
  id              TEXT PRIMARY KEY,
  trigger_source  TEXT NOT NULL DEFAULT 'manual',
  checksum_sha256 TEXT NOT NULL,
  size_bytes      INTEGER NOT NULL DEFAULT 0,
  record_counts   JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot_json   JSONB NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_studio_backups_created_at ON studio_backups (created_at DESC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key_hash        TEXT PRIMARY KEY,
  namespace       TEXT NOT NULL,
  response_json   JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at      TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires_at ON idempotency_keys (expires_at);

CREATE TABLE IF NOT EXISTS studio_users (
  id              TEXT PRIMARY KEY,
  username        TEXT NOT NULL UNIQUE,
  password_hash   TEXT NOT NULL, -- Argon2id hash ($argon2id$...)
  role            TEXT NOT NULL CHECK (role IN ('admin', 'operator', 'client_portal')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
