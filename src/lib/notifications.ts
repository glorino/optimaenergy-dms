import "server-only";
import { sql } from "./db";
import type { SessionUser } from "./auth";
import { isGlobalRole } from "./brand";

// ---------------------------------------------------------------------------
// In-app notifications.
//
// Visibility rules
//   • Super Admin / Manager  → every notification
//   • everyone else          → broadcasts (no target rows) plus the messages
//                              addressed to their own department
// Read state lives in notification_reads; no row = unread.
// ---------------------------------------------------------------------------

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  created_at: string;
  sender_name: string | null;
  read_at: string | null;
  /** Comma-joined target department names, or null for a broadcast. */
  departments: string | null;
}

/** Roles allowed to send notifications. */
export function canSendNotifications(role: string): boolean {
  return role === "SUPER_ADMIN" || role === "MANAGER" || role === "DEPARTMENT_ADMIN";
}

/**
 * Visibility predicate shared by every query below.
 * `departmentId` is interpolated as a value; NULL never matches a target row,
 * so department-less accounts only ever see broadcasts (global roles bypass).
 */
function visibility(user: SessionUser) {
  const global = isGlobalRole(user.role);
  return { global, departmentId: user.departmentId };
}

export async function listNotifications(
  user: SessionUser,
  limit = 50,
): Promise<NotificationItem[]> {
  const { global, departmentId } = visibility(user);
  const rows = await sql`
    SELECT n.id,
           n.title,
           n.body,
           n.created_at,
           u.name AS sender_name,
           r.read_at,
           (SELECT string_agg(d.name, ', ' ORDER BY d.name)
              FROM notification_departments nd
              JOIN departments d ON d.id = nd.department_id
             WHERE nd.notification_id = n.id) AS departments
      FROM notifications n
      LEFT JOIN users u ON u.id = n.sender_id
      LEFT JOIN notification_reads r
             ON r.notification_id = n.id AND r.user_id = ${user.id}
     WHERE ${global}::boolean
        OR EXISTS (
             SELECT 1 FROM notification_departments nd
              WHERE nd.notification_id = n.id AND nd.department_id = ${departmentId}
           )
        OR NOT EXISTS (
             SELECT 1 FROM notification_departments nd
              WHERE nd.notification_id = n.id
           )
     ORDER BY n.created_at DESC
     LIMIT ${limit}
  `;
  return rows as unknown as NotificationItem[];
}

export async function unreadCount(user: SessionUser): Promise<number> {
  const { global, departmentId } = visibility(user);
  const rows = await sql`
    SELECT count(*)::int AS c
      FROM notifications n
      LEFT JOIN notification_reads r
             ON r.notification_id = n.id AND r.user_id = ${user.id}
     WHERE r.read_at IS NULL
       AND (${global}::boolean
            OR EXISTS (
                 SELECT 1 FROM notification_departments nd
                  WHERE nd.notification_id = n.id AND nd.department_id = ${departmentId}
               )
            OR NOT EXISTS (
                 SELECT 1 FROM notification_departments nd
                  WHERE nd.notification_id = n.id
               ))
  `;
  return Number(rows[0]?.c ?? 0);
}

/** Mark one notification as read. Returns false when it isn't visible. */
export async function markRead(user: SessionUser, id: string): Promise<boolean> {
  const { global, departmentId } = visibility(user);
  const rows = await sql`
    INSERT INTO notification_reads (notification_id, user_id)
    SELECT n.id, ${user.id}
      FROM notifications n
     WHERE n.id = ${id}
       AND (${global}::boolean
            OR EXISTS (
                 SELECT 1 FROM notification_departments nd
                  WHERE nd.notification_id = n.id AND nd.department_id = ${departmentId}
               )
            OR NOT EXISTS (
                 SELECT 1 FROM notification_departments nd
                  WHERE nd.notification_id = n.id
               ))
    ON CONFLICT (notification_id, user_id) DO UPDATE SET read_at = now()
    RETURNING notification_id
  `;
  return rows.length > 0;
}

/** Mark everything the user can see as read. Returns how many changed. */
export async function markAllRead(user: SessionUser): Promise<number> {
  const { global, departmentId } = visibility(user);
  const rows = await sql`
    INSERT INTO notification_reads (notification_id, user_id)
    SELECT n.id, ${user.id}
      FROM notifications n
     WHERE (${global}::boolean
            OR EXISTS (
                 SELECT 1 FROM notification_departments nd
                  WHERE nd.notification_id = n.id AND nd.department_id = ${departmentId}
               )
            OR NOT EXISTS (
                 SELECT 1 FROM notification_departments nd
                  WHERE nd.notification_id = n.id
               ))
       AND NOT EXISTS (
             SELECT 1 FROM notification_reads r
              WHERE r.notification_id = n.id AND r.user_id = ${user.id}
           )
    ON CONFLICT (notification_id, user_id) DO NOTHING
    RETURNING notification_id
  `;
  return rows.length;
}

/**
 * Persist a new notification. Empty `departmentIds` = broadcast to everyone.
 * Returns the new id.
 */
export async function createNotification(
  sender: SessionUser,
  input: { title: string; body: string; departmentIds: string[] },
): Promise<string> {
  const rows = await sql`
    INSERT INTO notifications (sender_id, title, body)
    VALUES (${sender.id}, ${input.title}, ${input.body})
    RETURNING id
  `;
  const id = String(rows[0].id);

  for (const departmentId of input.departmentIds) {
    await sql`
      INSERT INTO notification_departments (notification_id, department_id)
      VALUES (${id}, ${departmentId})
      ON CONFLICT DO NOTHING
    `;
  }
  return id;
}
