import "server-only";
import { sql, contains } from "./db";
import type { SessionUser } from "./auth";
import { isGlobalRole, type Capability, can } from "./brand";

// ---------------------------------------------------------------------------
// Authorization guards. Every data access path funnels through these so that
// department scoping cannot be accidentally omitted.
// ---------------------------------------------------------------------------

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 403) {
    super(message);
    this.status = status;
    this.name = "AuthError";
  }
}

/** Throws 401 when there is no valid session. */
export function requireUser(user: SessionUser | null): SessionUser {
  if (!user) throw new AuthError("Authentication required.", 401);
  return user;
}

/** Throws 403 when the role lacks the capability. */
export function requireCapability(user: SessionUser, capability: Capability): SessionUser {
  if (!can(user.role, capability)) {
    throw new AuthError(`Your role (${user.role}) cannot perform this action.`, 403);
  }
  return user;
}

/**
 * Scope a document query to what this user may see.
 * Global roles (SUPER_ADMIN, MANAGER) see every department — a hard requirement.
 */
export function departmentScope(user: SessionUser): { all: boolean; ids: string[] } {
  if (isGlobalRole(user.role)) return { all: true, ids: [] };
  if (!user.departmentId) return { all: false, ids: [] };
  return { all: false, ids: [user.departmentId] };
}

/** Assert the user may act on a specific department. */
export function assertDepartmentAccess(user: SessionUser, departmentId: string | null): void {
  if (isGlobalRole(user.role)) return;
  if (!departmentId || departmentId !== user.departmentId) {
    throw new AuthError("You do not have access to that department.", 403);
  }
}

/** Assert the user may act on a specific user record. */
export function assertUserAccess(actor: SessionUser, target: { id: string; departmentId: string | null; role: string }): void {
  if (actor.id === target.id) return; // self-service (profile/password)
  if (isGlobalRole(actor.role)) return;
  // Department admins may only manage users inside their own department,
  // and may never touch a global role.
  if (isGlobalRole(target.role)) {
    throw new AuthError("Only a Manager or Super Admin can modify this account.", 403);
  }
  if (target.departmentId !== actor.departmentId) {
    throw new AuthError("You do not have access to that user.", 403);
  }
}

// ---------------------------------------------------------------------------
// Document-level authorization. The UI and the API both call these so the
// buttons shown can never exceed what the server will actually allow.
//
//   Staff           → edit records in their own department, never delete
//   Department Admin→ edit + delete inside their own department
//   Manager         → edit + delete across every department
//   Super Admin     → edit + delete across every department
// ---------------------------------------------------------------------------

interface DocumentScope {
  department_id: string;
  uploaded_by?: string | null;
  access_level?: string | null;
  deleted_at?: string | null;
  purged_at?: string | null;
}

export function canEditDocument(user: SessionUser, doc: DocumentScope): boolean {
  if (!can(user.role, "document:update")) return false;
  if (isGlobalRole(user.role)) return true;
  return !!user.departmentId && doc.department_id === user.departmentId;
}

export function canDeleteDocument(user: SessionUser, doc: DocumentScope): boolean {
  if (!can(user.role, "document:delete")) return false;
  if (isGlobalRole(user.role)) return true;
  return !!user.departmentId && doc.department_id === user.departmentId;
}

/**
 * Download rights.
 * VIEW_ONLY documents can be downloaded by their uploader and by the roles
 * that administer records (Department Admin and above); everyone else may
 * still open them in the browser.
 */
export function canDownloadDocument(user: SessionUser, doc: DocumentScope): boolean {
  if (!can(user.role, "document:download")) return false;
  // Nothing inside the Recycle Bin or the permanent Archive is downloadable —
  // restore it first.
  if (doc.deleted_at || doc.purged_at) return false;
  if ((doc.access_level ?? "VIEW_DOWNLOAD") === "VIEW_DOWNLOAD") return true;
  if (doc.uploaded_by && doc.uploaded_by === user.id) return true;
  return can(user.role, "document:delete");
}

export { contains };
