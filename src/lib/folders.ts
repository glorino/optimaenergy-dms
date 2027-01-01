import "server-only";
import { sql } from "./db";
import type { SessionUser } from "./auth";
import { departmentScope, assertDepartmentAccess, AuthError } from "./rbac";
import { isAdminRole } from "./brand";

// ---------------------------------------------------------------------------
// Folder tree — every department owns its own hierarchy of folders/sub-folders.
//
//   • any signed-in user may create a folder (requirement: all levels/privileges)
//   • the creator, a Department Admin, a Manager or the Super Admin may
//     rename/move/delete one
//   • deleting a folder re-files its documents into "Unfiled" — nothing is lost
//   • document counts are aggregated per department and rolled up the tree
// ---------------------------------------------------------------------------

export type FolderRecord = {
  id: string;
  department_id: string;
  parent_id: string | null;
  name: string;
  created_by: string | null;
  created_at: string;
};

export type FolderNode = {
  id: string;
  name: string;
  parentId: string | null;
  departmentId: string;
  /** Documents filed directly in this folder. */
  count: number;
  /** Documents in this folder and every descendant. */
  total: number;
  /** Whether the current user may rename/delete it. */
  managed: boolean;
  children: FolderNode[];
};

export type FolderTree = {
  departmentId: string;
  departmentName: string;
  roots: FolderNode[];
  /** Documents in this department with no folder. */
  unfiled: number;
};

const NAME_MAX = 80;

/** Folder names cannot contain path separators or control characters. */
export function cleanFolderName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new AuthError("Give the folder a name.", 400);
  if (name.length > NAME_MAX) {
    throw new AuthError(`Folder names are limited to ${NAME_MAX} characters.`, 400);
  }
  if (/[\\/]/.test(name)) throw new AuthError("Folder names cannot contain / or \\.", 400);
  const hasControl = Array.from(name).some((ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127;
  });
  if (hasControl) throw new AuthError("Folder names cannot contain control characters.", 400);
  return name;
}

/** Department ids this user may see folders for — null means "all". */
function scopedDepartmentIds(user: SessionUser): string[] | null {
  const scope = departmentScope(user);
  return scope.all ? null : scope.ids;
}

/** May this user rename/move/delete this folder? */
export function canManageFolder(
  user: SessionUser,
  folder: { created_by: string | null; department_id: string },
): boolean {
  if (folder.created_by && folder.created_by === user.id) return true;
  if (isAdminRole(user.role)) return true;
  return user.role === "DEPARTMENT_ADMIN" && user.departmentId === folder.department_id;
}

/**
 * The full picture for the sidebar: one tree per visible department plus each
 * department's unfiled count, with document counts rolled up to the parents.
 */
export async function folderTrees(user: SessionUser): Promise<FolderTree[]> {
  const ids = scopedDepartmentIds(user);

  let depts: Array<{ id: string; name: string }>;
  if (ids === null) {
    depts = (await sql`
      SELECT id, name FROM departments WHERE is_active ORDER BY lower(name)`) as Array<{
      id: string;
      name: string;
    }>;
  } else if (!ids.length) {
    depts = [];
  } else {
    depts = (await sql`
      SELECT id, name FROM departments
      WHERE is_active AND id = ANY(${ids})
      ORDER BY lower(name)`) as Array<{ id: string; name: string }>;
  }
  if (!depts.length) return [];

  const folderRows = (await sql`
    SELECT id, department_id, parent_id, name, created_by, created_at
    FROM folders
    ORDER BY lower(name)`) as FolderRecord[];

  // One aggregate gives both the per-folder and the per-department unfiled counts.
  const countRows = (await sql`
    SELECT department_id, folder_id, count(*)::int AS c
    FROM documents
    WHERE deleted_at IS NULL AND purged_at IS NULL
    GROUP BY department_id, folder_id`) as Array<{
    department_id: string;
    folder_id: string | null;
    c: number;
  }>;

  const direct = new Map<string, number>();
  const unfiledByDept = new Map<string, number>();
  for (const r of countRows) {
    if (r.folder_id) direct.set(r.folder_id, r.c);
    else unfiledByDept.set(r.department_id, r.c);
  }

  const visible = new Set(depts.map((d) => d.id));
  const foldersByDept = new Map<string, FolderRecord[]>();
  for (const f of folderRows) {
    if (!visible.has(f.department_id)) continue;
    const list = foldersByDept.get(f.department_id) ?? [];
    list.push(f);
    foldersByDept.set(f.department_id, list);
  }

  return depts.map((d) => {
    const rows = foldersByDept.get(d.id) ?? [];
    const nodes = new Map<string, FolderNode>();
    for (const r of rows) {
      nodes.set(r.id, {
        id: r.id,
        name: r.name,
        parentId: r.parent_id,
        departmentId: r.department_id,
        count: direct.get(r.id) ?? 0,
        total: 0,
        managed: canManageFolder(user, r),
        children: [],
      });
    }

    const roots: FolderNode[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentId ? nodes.get(node.parentId) : undefined;
      // Orphaned children surface at the root rather than disappearing.
      if (parent && parent.departmentId === node.departmentId) parent.children.push(node);
      else roots.push(node);
    }

    const sortRec = (list: FolderNode[]) => {
      list.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
      );
      list.forEach((c) => sortRec(c.children));
    };
    sortRec(roots);

    const totalOf = (n: FolderNode): number => {
      n.total = n.count + n.children.reduce((sum, c) => sum + totalOf(c), 0);
      return n.total;
    };
    roots.forEach(totalOf);

    return {
      departmentId: d.id,
      departmentName: d.name,
      roots,
      unfiled: unfiledByDept.get(d.id) ?? 0,
    };
  });
}

/** Flat, indented options for a folder <select> (upload form / move dialog). */
export async function folderOptions(
  user: SessionUser,
  departmentId: string,
): Promise<Array<{ id: string; name: string; depth: number; path: string }>> {
  assertDepartmentAccess(user, departmentId);
  const rows = (await sql`
    SELECT id, parent_id, name FROM folders
    WHERE department_id = ${departmentId}
    ORDER BY lower(name)`) as Array<{ id: string; parent_id: string | null; name: string }>;

  const byParent = new Map<string | null, Array<{ id: string; name: string }>>();
  for (const r of rows) {
    const list = byParent.get(r.parent_id) ?? [];
    list.push({ id: r.id, name: r.name });
    byParent.set(r.parent_id, list);
  }

  const out: Array<{ id: string; name: string; depth: number; path: string }> = [];
  const walk = (parent: string | null, depth: number, prefix: string) => {
    const children = byParent.get(parent) ?? [];
    children.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const r of children) {
      const path = `${prefix}${r.name}`;
      out.push({ id: r.id, name: r.name, depth, path });
      walk(r.id, depth + 1, `${path} / `);
    }
  };
  walk(null, 0, "");
  return out;
}

async function loadFolder(id: string): Promise<FolderRecord> {
  const rows = (await sql`
    SELECT id, department_id, parent_id, name, created_by, created_at
    FROM folders WHERE id = ${id}`) as FolderRecord[];
  if (!rows.length) throw new AuthError("Folder not found.", 404);
  return rows[0];
}

/** Breadcrumb from the top level down to this folder. */
export async function folderChain(folderId: string): Promise<Array<{ id: string; name: string }>> {
  const chain: Array<{ id: string; name: string }> = [];
  let cursor: string | null = folderId;
  for (let depth = 0; depth < 24 && cursor; depth++) {
    const rows = (await sql`
      SELECT id, parent_id, name FROM folders WHERE id = ${cursor}`) as Array<{
      id: string;
      parent_id: string | null;
      name: string;
    }>;
    if (!rows.length) break;
    chain.unshift({ id: rows[0].id, name: rows[0].name });
    cursor = rows[0].parent_id;
  }
  return chain;
}

/** Create a folder (or sub-folder). Available to every signed-in user. */
export async function createFolder(
  user: SessionUser,
  input: { departmentId: string; parentId?: string | null; name: string },
): Promise<FolderRecord> {
  assertDepartmentAccess(user, input.departmentId);
  const name = cleanFolderName(input.name);

  let parentId: string | null = null;
  if (input.parentId) {
    const parent = await loadFolder(input.parentId);
    if (parent.department_id !== input.departmentId) {
      throw new AuthError("The parent folder belongs to another department.", 400);
    }
    parentId = parent.id;
  }

  try {
    const rows = (await sql`
      INSERT INTO folders (department_id, parent_id, name, created_by)
      VALUES (${input.departmentId}, ${parentId}, ${name}, ${user.id})
      RETURNING id, department_id, parent_id, name, created_by, created_at`) as FolderRecord[];
    return rows[0];
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw new AuthError("A folder with that name already exists at this level.", 409);
    }
    throw err;
  }
}

/** Rename a folder, or move it under a different parent in the same department. */
export async function renameFolder(
  user: SessionUser,
  folderId: string,
  input: { name?: string; parentId?: string | null },
): Promise<FolderRecord> {
  const folder = await loadFolder(folderId);
  assertDepartmentAccess(user, folder.department_id);
  if (!canManageFolder(user, folder)) {
    throw new AuthError("Only the folder's creator or an administrator can change it.", 403);
  }

  const name = input.name !== undefined ? cleanFolderName(input.name) : folder.name;
  const parentId = input.parentId !== undefined ? input.parentId : folder.parent_id;

  if (parentId) {
    if (parentId === folder.id) throw new AuthError("A folder cannot contain itself.", 400);
    const parent = await loadFolder(parentId);
    if (parent.department_id !== folder.department_id) {
      throw new AuthError("A folder cannot be moved into another department.", 400);
    }
    // Reject cycles: walk up from the proposed parent.
    let cursor: string | null = parent.parent_id;
    for (let depth = 0; depth < 24 && cursor; depth++) {
      if (cursor === folder.id) {
        throw new AuthError("A folder cannot be moved inside its own sub-folder.", 400);
      }
      const rows = (await sql`SELECT parent_id FROM folders WHERE id = ${cursor}`) as Array<{
        parent_id: string | null;
      }>;
      cursor = rows[0]?.parent_id ?? null;
    }
  }

  try {
    const rows = (await sql`
      UPDATE folders SET name = ${name}, parent_id = ${parentId}
      WHERE id = ${folder.id}
      RETURNING id, department_id, parent_id, name, created_by, created_at`) as FolderRecord[];
    return rows[0];
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw new AuthError("A folder with that name already exists at this level.", 409);
    }
    throw err;
  }
}

/**
 * Delete a folder. Sub-folders go with it and every document inside is moved
 * to "Unfiled" (folder_id → NULL) — records are never destroyed.
 */
export async function deleteFolder(
  user: SessionUser,
  folderId: string,
): Promise<{ moved: number }> {
  const folder = await loadFolder(folderId);
  assertDepartmentAccess(user, folder.department_id);
  if (!canManageFolder(user, folder)) {
    throw new AuthError("Only the folder's creator or an administrator can delete it.", 403);
  }

  const affected = (await sql`
    WITH RECURSIVE tree AS (
      SELECT id FROM folders WHERE id = ${folder.id}
      UNION ALL
      SELECT f.id FROM folders f JOIN tree t ON f.parent_id = t.id
    )
    SELECT count(*)::int AS c FROM documents
    WHERE folder_id IN (SELECT id FROM tree)
      AND deleted_at IS NULL AND purged_at IS NULL`) as Array<{ c: number }>;

  await sql`DELETE FROM folders WHERE id = ${folder.id}`;
  return { moved: affected[0]?.c ?? 0 };
}
