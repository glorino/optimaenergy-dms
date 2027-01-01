-- 006: profile pictures + stored version content.
--
-- avatars: a single reusable profile image per user (same pattern as the
--   saved signature). The image is resized client-side to a square ≤320px
--   before upload, so the BYTEA column stays small.
--
-- document_versions.content: the immutable history rows already record the
--   file metadata, but the Postgres storage driver keeps bytes in
--   document_files, whose row is overwritten when a new version is filed.
--   Copying the outgoing bytes into the version row makes every past
--   version downloadable forever.

ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar      BYTEA;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_type TEXT;

ALTER TABLE document_versions ADD COLUMN IF NOT EXISTS content BYTEA;
