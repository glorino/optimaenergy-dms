-- ---------------------------------------------------------------------------
-- 005 — Folders (e-filing tree) + digital signatures
--
-- Folders
--   Every department owns its own tree of folders/sub-folders. Any signed-in
--   user may create one; documents point at a folder (NULL = Unfiled). Deleting
--   a folder re-files its documents into Unfiled rather than destroying them.
--
-- Signatures
--   `signatures`            — one saved signature per user (reusable default)
--   `document_signatures`   — an immutable attestation stamped onto a record:
--                             who signed, when, from where, with which image.
-- ---------------------------------------------------------------------------

-- --------------------------------------------------------------- folders
CREATE TABLE IF NOT EXISTS folders (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  parent_id     UUID REFERENCES folders(id) ON DELETE CASCADE,
  name          TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Folder names are unique inside a department at the same level. Postgres
-- treats NULLs as distinct in UNIQUE constraints, so the root level (no
-- parent) is folded in with a sentinel UUID.
CREATE UNIQUE INDEX IF NOT EXISTS uq_folders_sibling_name
  ON folders (
    department_id,
    COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(btrim(name))
  );

CREATE INDEX IF NOT EXISTS idx_folders_department ON folders(department_id);
CREATE INDEX IF NOT EXISTS idx_folders_parent     ON folders(parent_id);
CREATE INDEX IF NOT EXISTS idx_folders_created_by ON folders(created_by);

-- Documents may now live in a folder.
ALTER TABLE documents ADD COLUMN IF NOT EXISTS folder_id UUID REFERENCES folders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_documents_folder ON documents(folder_id)
  WHERE deleted_at IS NULL AND purged_at IS NULL;

-- ----------------------------------------------------------- signatures
-- The signer's own signature image, kept so signing is one click next time.
CREATE TABLE IF NOT EXISTS signatures (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  image      BYTEA NOT NULL,
  mime       TEXT NOT NULL DEFAULT 'image/png',
  source     TEXT NOT NULL DEFAULT 'DRAWN' CHECK (source IN ('DRAWN', 'UPLOADED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Immutable per-document attestations. Rows are never updated or deleted by
-- the application — the audit trail must not be rewritable.
CREATE TABLE IF NOT EXISTS document_signatures (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  signer_name TEXT NOT NULL,
  signer_role TEXT NOT NULL,
  image       BYTEA NOT NULL,
  mime        TEXT NOT NULL DEFAULT 'image/png',
  source      TEXT NOT NULL DEFAULT 'DRAWN' CHECK (source IN ('DRAWN', 'UPLOADED')),
  note        TEXT CHECK (note IS NULL OR char_length(note) <= 300),
  ip          TEXT,
  user_agent  TEXT,
  signed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_document_signatures_document
  ON document_signatures(document_id, signed_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_signatures_user
  ON document_signatures(user_id);

-- Keep folder.updated_at honest.
DROP TRIGGER IF EXISTS set_folders_updated_at ON folders;
CREATE TRIGGER set_folders_updated_at
  BEFORE UPDATE ON folders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
