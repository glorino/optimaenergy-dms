-- ---------------------------------------------------------------------------
-- Unique usernames — each account can sign in with its email address OR a
-- short unique username (e.g. j.okonkwo). Usernames never contain "@" so the
-- login lookup can never confuse the two.
-- ---------------------------------------------------------------------------
ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT;

-- Backfill from the email local-part, then de-duplicate with a numeric suffix.
UPDATE users
   SET username = lower(split_part(email, '@', 1))
 WHERE username IS NULL OR username = '';

WITH ranked AS (
  SELECT id,
         row_number() OVER (PARTITION BY lower(username) ORDER BY created_at, id) AS rn
    FROM users
   WHERE username IS NOT NULL
)
UPDATE users u
   SET username = u.username || '-' || (r.rn - 1)
  FROM ranked r
 WHERE u.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users (lower(username));
