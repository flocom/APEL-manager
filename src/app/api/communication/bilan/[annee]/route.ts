import { NextResponse } from "next/server";

import { handleApiError, requireApiRole, requireVersion } from "@/lib/auth/guards";
import { webAuditActor } from "@/lib/services/audit";
import { getAnnualReview, saveAnnualReview } from "@/lib/services/annual-review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ annee: string }> };

/** Le bilan d'une année : ce que le bureau a écrit, et les chiffres à montrer. */
export async function GET(_req: Request, { params }: Params) {
  try {
    await requireApiRole("admin");
    const { annee } = await params;
    return NextResponse.json(await getAnnualReview(annee));
  } catch (error) {
    return handleApiError(error);
  }
}

/** Enregistre les textes du bilan. Les chiffres, eux, ne se saisissent pas. */
export async function PUT(req: Request, { params }: Params) {
  try {
    const user = await requireApiRole("admin");
    const { annee } = await params;
    const body = (await req.json()) as { contenu?: unknown };
    const saved = await saveAnnualReview(
      annee,
      body?.contenu,
      requireVersion(body),
      webAuditActor(user.id, req),
    );
    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    return handleApiError(error);
  }
}
