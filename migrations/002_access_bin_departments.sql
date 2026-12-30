-- ============================================================================
-- Optima Energy Resources — DMS schema v2
--
--   1. Per-document access level  (view only  vs  view + download)
--   2. Recycle bin → permanent archive lifecycle (30-day grace)
--   3. Department changes: Finance → Account, plus Admin / Maintenance &
--      Technical / Laboratory
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Access level
-- ---------------------------------------------------------------------------
ALTER TABLE documents ADD COLUMN IF NOT EXISTS access_level TEXT NOT NULL DEFAULT 'VIEW_DOWNLOAD';
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_access_level_check;
ALTER TABLE documents ADD CONSTRAINT documents_access_level_check
  CHECK (access_level IN ('VIEW_ONLY', 'VIEW_DOWNLOAD'));

-- ---------------------------------------------------------------------------
-- 2. Recycle bin → archive lifecycle
--
--   deleted_at  set            → the record sits in the Recycle Bin
--   purge_after deleted_at+30d → due for automatic move to the archive
--   purged_at   set            → permanent Archive (Super Admin only,
--                                never deletable, restorable to its folder)
-- ---------------------------------------------------------------------------
ALTER TABLE documents ADD COLUMN IF NOT EXISTS deleted_at   TIMESTAMPTZ;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS deleted_by   UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS purge_after  TIMESTAMPTZ;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS purged_at    TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_documents_bin
  ON documents (purge_after)
  WHERE deleted_at IS NOT NULL AND purged_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_documents_archive
  ON documents (purged_at)
  WHERE purged_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3a. Finance → Account (name, code and stored references follow)
-- ---------------------------------------------------------------------------
UPDATE departments
   SET name = 'Account',
       code = 'ACC',
       description = 'Invoices, receipts, payment records and management accounts.'
 WHERE name = 'Finance';

-- References are stored strings; rewrite the department segment so old and new
-- records share one code. Audit history is append-only and keeps its wording.
UPDATE documents
   SET reference = replace(reference, '/FIN/', '/ACC/')
 WHERE reference LIKE 'OPT/FIN/%';

-- ---------------------------------------------------------------------------
-- 3b. New departments
-- ---------------------------------------------------------------------------
INSERT INTO departments (name, code, description) VALUES
  ('Admin',                  'ADM', 'Administrative records, memos, circulars and office correspondence.'),
  ('Maintenance & Technical', 'MNT', 'Maintenance logs, equipment history, repairs and technical reports.'),
  ('Laboratory',             'LAB', 'Sample test results, quality analysis and laboratory reports.')
ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description;

-- ---------------------------------------------------------------------------
-- Demo personas: sign-in should land on the dashboard, not the forced-password
-- screen. Accounts created through the UI still start with
-- must_change_password = TRUE (application default).
-- ---------------------------------------------------------------------------
UPDATE users
   SET must_change_password = FALSE,
       failed_attempts = 0,
       locked_until = NULL
 WHERE email IN (
   'admin@optimaenergyresources.com',
   'manager@optimaenergyresources.com',
   'trading.admin@optimaenergyresources.com',
   'j.okonkwo@optimaenergyresources.com',
   't.balogun@optimaenergyresources.com'
 );
