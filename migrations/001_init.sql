-- ============================================================================
-- Optima Energy Resources — Document Management System
-- Schema v1
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Departments
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS departments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL UNIQUE,
  code          TEXT NOT NULL UNIQUE,
  description   TEXT,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_by    UUID,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexed on the raw column: Neon's default ICU collation is nondeterministic,
-- so lower() is not IMMUTABLE and cannot appear in an index expression.
-- Case-insensitive lookups below use ILIKE / explicit LOWER() at query time.
CREATE INDEX IF NOT EXISTS idx_departments_name ON departments (name);

-- ---------------------------------------------------------------------------
-- Users
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email                 TEXT NOT NULL UNIQUE,
  name                  TEXT NOT NULL,
  password_hash         TEXT NOT NULL,
  role                  TEXT NOT NULL DEFAULT 'STAFF'
                        CHECK (role IN ('SUPER_ADMIN','MANAGER','DEPARTMENT_ADMIN','STAFF')),
  department_id         UUID REFERENCES departments(id) ON DELETE SET NULL,
  job_title             TEXT,
  phone                 TEXT,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password  BOOLEAN NOT NULL DEFAULT TRUE,
  failed_attempts       INTEGER NOT NULL DEFAULT 0,
  locked_until          TIMESTAMPTZ,
  last_login_at         TIMESTAMPTZ,
  last_login_ip         TEXT,
  password_changed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by            UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_users_department ON users (department_id);
CREATE INDEX IF NOT EXISTS idx_users_role       ON users (role);
CREATE INDEX IF NOT EXISTS idx_users_active     ON users (is_active);

-- Manager/Super Admin are global: they must not be pinned to one department.
-- STAFF and DEPARTMENT_ADMIN must belong to a department.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_department_required;
ALTER TABLE users ADD CONSTRAINT users_department_required
  CHECK (
    role IN ('SUPER_ADMIN','MANAGER')
    OR department_id IS NOT NULL
  );

-- ---------------------------------------------------------------------------
-- Sessions (server-side revocable)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    TEXT NOT NULL,
  ip_address    TEXT,
  user_agent    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user    ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

-- ---------------------------------------------------------------------------
-- Documents (e-Filing)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS documents (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference         TEXT NOT NULL UNIQUE,
  title             TEXT NOT NULL,
  description       TEXT,
  document_type     TEXT NOT NULL DEFAULT 'OTHER',
  product           TEXT NOT NULL DEFAULT 'OTHER',          -- AGO / PMS / DPK / JET_A1 / OTHER
  department_id     UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  filing_year       INTEGER NOT NULL,                       -- YEAR filter dimension
  filing_date       DATE NOT NULL DEFAULT CURRENT_DATE,
  period_start      DATE,
  period_end        DATE,
  counterparty      TEXT,                                   -- supplier / customer / partner
  status            TEXT NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE','PENDING_REVIEW','ARCHIVED','SUPERSEDED')),
  confidentiality   TEXT NOT NULL DEFAULT 'INTERNAL'
                    CHECK (confidentiality IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  tags              TEXT[] NOT NULL DEFAULT '{}',

  -- File payload (one of the two is populated depending on storage driver)
  file_key          TEXT,
  file_url          TEXT,
  storage_driver    TEXT NOT NULL DEFAULT 'postgres',
  file_name         TEXT NOT NULL,
  mime_type         TEXT NOT NULL,
  size_bytes        BIGINT NOT NULL DEFAULT 0,
  sha256            TEXT,
  page_count        INTEGER,

  uploaded_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  version           INTEGER NOT NULL DEFAULT 1,
  download_count    INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  archived_at       TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_documents_dept      ON documents (department_id);
CREATE INDEX IF NOT EXISTS idx_documents_year      ON documents (filing_year);
CREATE INDEX IF NOT EXISTS idx_documents_type      ON documents (document_type);
CREATE INDEX IF NOT EXISTS idx_documents_product   ON documents (product);
CREATE INDEX IF NOT EXISTS idx_documents_status    ON documents (status);
CREATE INDEX IF NOT EXISTS idx_documents_filed     ON documents (filing_date);
CREATE INDEX IF NOT EXISTS idx_documents_uploaded  ON documents (uploaded_by);
CREATE INDEX IF NOT EXISTS idx_documents_ref       ON documents (reference);

-- ---------------------------------------------------------------------------
-- Full-text search across the descriptive columns.
--
-- array-to-text casting is only STABLE in PostgreSQL (it can dispatch to type
-- output functions), so it cannot be used directly in an index expression.
-- This wrapper is declared IMMUTABLE so the tags column can be indexed; the
-- cast itself is deterministic for a given input.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION dms_immutable_tags(t text[]) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT AS
$$ SELECT t::text $$;

CREATE INDEX IF NOT EXISTS idx_documents_search ON documents
  USING gin (
    to_tsvector('english',
      coalesce(title,'') || ' ' ||
      coalesce(description,'') || ' ' ||
      coalesce(counterparty,'') || ' ' ||
      coalesce(reference,'') || ' ' ||
      coalesce(dms_immutable_tags(tags),'')
    )
  );

-- ---------------------------------------------------------------------------
-- Binary payloads for the "postgres" storage driver.
-- Kept in a separate table so list/search queries never drag blobs into memory.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS document_files (
  document_id UUID PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  content     BYTEA,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Document versions (immutable history)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS document_versions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id   UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version       INTEGER NOT NULL,
  file_key      TEXT,
  file_url      TEXT,
  file_name     TEXT NOT NULL,
  mime_type     TEXT NOT NULL,
  size_bytes    BIGINT NOT NULL DEFAULT 0,
  sha256        TEXT,
  note          TEXT,
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (document_id, version)
);

CREATE INDEX IF NOT EXISTS idx_doc_versions_doc ON document_versions (document_id);

-- ---------------------------------------------------------------------------
-- Audit log — every sensitive action, append-only
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id            BIGSERIAL PRIMARY KEY,
  actor_id      UUID,
  actor_name    TEXT,
  actor_role    TEXT,
  department_id UUID,
  action        TEXT NOT NULL,
  entity_type   TEXT,
  entity_id     TEXT,
  summary       TEXT,
  metadata      JSONB NOT NULL DEFAULT '{}',
  ip_address    TEXT,
  user_agent    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_actor  ON audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_time   ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_dept   ON audit_logs (department_id);

-- Block UPDATE/DELETE so history cannot be rewritten from the application.
CREATE OR REPLACE FUNCTION forbid_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_immutable ON audit_logs;
CREATE TRIGGER trg_audit_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();

-- ---------------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------
-- Rate limiting (sliding window, survives serverless cold starts)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket        TEXT PRIMARY KEY,
  attempts      INTEGER NOT NULL DEFAULT 0,
  window_start  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits (window_start);

DROP TRIGGER IF EXISTS trg_departments_updated ON departments;
CREATE TRIGGER trg_departments_updated BEFORE UPDATE ON departments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_users_updated ON users;
CREATE TRIGGER trg_users_updated BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_documents_updated ON documents;
CREATE TRIGGER trg_documents_updated BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
