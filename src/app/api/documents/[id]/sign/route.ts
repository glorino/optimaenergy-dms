import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { requireUser, AuthError } from "@/lib/rbac";
import { signDocument } from "@/lib/signatures";
import { audit } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import { sql } from "@/lib/db";
import { rateLimit, tooMany, clientIp, clientAgent } from "@/lib/security";

export const dynamic = "force-dynamic";

const signSchema = z.object({
  image: z.string().min(20, "Draw or upload a signature first.").max(600_000),
  source: z.enum(["DRAWN", "UPLOADED"]).optional(),
  note: z.string().trim().max(300).optional().or(z.literal("")),
  save: z.boolean().optional(),
});

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/documents/[id]/sign — stamp the caller's signature onto a record.
 *
 * Any user who can open the document may sign it: the signature is that
 * person's attestation ("I have reviewed this"), recorded with their name,
 * role, time and IP. Signatures are append-only.
 */
export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = requireUser(await getSession());

    const limited = await rateLimit({
      bucket: `sign:${user.id}`,
      limit: 40,
      windowSeconds: 300,
    });
    if (!limited.allowed) return tooMany(limited.resetAt);

    const { id } = await ctx.params;
    const body = await req.json().catch(() => null);
    const parsed = signSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input." },
        { status: 400 },
      );
    }

    const ip = clientIp(req.headers);
    const signature = await signDocument(user, id, {
      image: parsed.data.image,
      source: parsed.data.source ?? "DRAWN",
      note: parsed.data.note || undefined,
      ip,
      userAgent: clientAgent(req.headers),
    });
    // Optionally keep this signature as the reusable default.
    if (parsed.data.save) {
      const { saveSignature } = await import("@/lib/signatures");
      await saveSignature(user, {
        image: parsed.data.image,
        source: parsed.data.source ?? "DRAWN",
      }).catch(() => {});
    }

    await audit(
      user,
      {
        action: "document.signed",
        entityType: "document",
        entityId: id,
        summary: "Signed the document — attestation recorded",
      },
      { ip, userAgent: clientAgent(req.headers) },
    );

    // In-app bell for the department (best-effort).
    const docRows = await sql`
      SELECT title, reference, department_id FROM documents WHERE id = ${id}
    `;
    if (docRows.length) {
      const d = docRows[0];
      await createNotification(user, {
        title: "Document signed",
        body: `${user.name} signed “${d.title}” (${d.reference}).`,
        departmentIds: [d.department_id as string],
      }).catch(() => undefined);
    }

    return NextResponse.json({ ok: true, signature }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[documents:sign]", err);
    return NextResponse.json({ error: "Unable to sign this document." }, { status: 500 });
  }
}
