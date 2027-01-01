import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { requireUser, AuthError } from "@/lib/rbac";
import { renameFolder, deleteFolder } from "@/lib/folders";
import { audit } from "@/lib/audit";
import { clientIp, clientAgent } from "@/lib/security";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  parentId: z.string().uuid().nullish(),
});

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/folders/[id] — rename or move (creator or admin only). */
export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const user = requireUser(await getSession());
    const { id } = await ctx.params;

    const body = await req.json().catch(() => null);
    const parsed = updateSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input." },
        { status: 400 },
      );
    }
    if (parsed.data.name === undefined && parsed.data.parentId === undefined) {
      return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
    }

    const folder = await renameFolder(user, id, {
      name: parsed.data.name,
      parentId: parsed.data.parentId,
    });

    await audit(
      user,
      {
        action: "folder.updated",
        entityType: "folder",
        entityId: folder.id,
        summary: `Renamed/moved folder to "${folder.name}"`,
        departmentId: folder.department_id,
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    return NextResponse.json({ ok: true, folder });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[folders:patch]", err);
    return NextResponse.json({ error: "Unable to update the folder." }, { status: 500 });
  }
}

/** DELETE /api/folders/[id] — documents inside are re-filed to Unfiled. */
export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const user = requireUser(await getSession());
    const { id } = await ctx.params;

    const result = await deleteFolder(user, id);

    await audit(
      user,
      {
        action: "folder.deleted",
        entityType: "folder",
        entityId: id,
        summary:
          result.moved > 0
            ? `Deleted a folder — ${result.moved} document(s) moved to Unfiled`
            : "Deleted an empty folder",
      },
      { ip: clientIp(req.headers), userAgent: clientAgent(req.headers) },
    );

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[folders:delete]", err);
    return NextResponse.json({ error: "Unable to delete the folder." }, { status: 500 });
  }
}
