import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { requireUser, AuthError } from "@/lib/rbac";
import { folderOptions, folderTrees, createFolder } from "@/lib/folders";
import { audit } from "@/lib/audit";
import { rateLimit, tooMany, clientIp, clientAgent } from "@/lib/security";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  departmentId: z.string().uuid("Select a department."),
  parentId: z.string().uuid().nullish(),
  name: z.string().trim().min(1, "Give the folder a name.").max(80),
});

/**
 * GET /api/folders                 → full trees (with counts) for the panel
 * GET /api/folders?departmentId=x   → flat indented options for a picker
 *
 * Every signed-in user may read this — folder creation itself is open to all
 * roles, so the tree is part of the normal browsing surface.
 */
export async function GET(req: Request) {
  try {
    const user = requireUser(await getSession());
    const { searchParams } = new URL(req.url);
    const departmentId = searchParams.get("departmentId");

    if (departmentId) {
      const options = await folderOptions(user, departmentId);
      return NextResponse.json({ options });
    }

    const trees = await folderTrees(user);
    return NextResponse.json({ trees });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[folders:get]", err);
    return NextResponse.json({ error: "Unable to load folders." }, { status: 500 });
  }
}

/** POST /api/folders — create a folder or sub-folder (any role). */
export async function POST(req: Request) {
  try {
    const user = requireUser(await getSession());

    const limited = await rateLimit({
      bucket: `folder:${user.id}`,
      limit: 60,
      windowSeconds: 300,
    });
    if (!limited.allowed) return tooMany(limited.resetAt);

    const body = await req.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input." },
        { status: 400 },
      );
    }

    const folder = await createFolder(user, {
      departmentId: parsed.data.departmentId,
      parentId: parsed.data.parentId ?? null,
      name: parsed.data.name,
    });

    await audit(
      user,
      {
        action: "folder.created",
        entityType: "folder",
        entityId: folder.id,
        summary: `Created folder "${folder.name}"`,
        departmentId: folder.department_id,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    return NextResponse.json({ ok: true, folder }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[folders:post]", err);
    return NextResponse.json({ error: "Unable to create the folder." }, { status: 500 });
  }
}
