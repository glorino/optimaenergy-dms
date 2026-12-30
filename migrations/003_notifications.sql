-- ---------------------------------------------------------------------------
-- Notifications — Manager / Department Admin send messages to one or more
-- departments (or broadcast to everyone); everyone reads them in-app via the
-- bell icon and the /notifications page.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Earlier drafts kept a single department_id; targets are many-to-many now.
ALTER TABLE notifications DROP COLUMN IF EXISTS department_id;

CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications (created_at DESC);

-- Target departments. Zero rows for a notification = broadcast to everyone.
CREATE TABLE IF NOT EXISTS notification_departments (
  notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  department_id   UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  PRIMARY KEY (notification_id, department_id)
);

CREATE INDEX IF NOT EXISTS idx_notification_dept ON notification_departments (department_id);

-- One row per (notification, reader). Absence = still unread.
CREATE TABLE IF NOT EXISTS notification_reads (
  notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_notification_reads_user ON notification_reads (user_id);
