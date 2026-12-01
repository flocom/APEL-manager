import { NextResponse } from "next/server";
import { z } from "zod";

import { handleApiError, requireApiRole } from "@/lib/auth/guards";
import { webAuditActor } from "@/lib/services/audit";
import { setAnnualReviewFrozen } from "@/lib/services/annual-review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ annee: string }> };

const corps = z.object({ figer: z.boolean() });

/**
 * Fige les chiffres du bilan (`figer: true`) ou les rend aux données de
 * l'application (`false`). Dans les deux cas, la réponse porte les chiffres à
 * afficher : l'écran n'a pas à recharger la page.
 */
export async function POST(req: Request, { params }: Params) {
  try {
    const user = await requireApiRole("admin");
    const { annee } = await params;
    const { figer } = corps.parse(await req.json());
    const resultat = await setAnnualReviewFrozen(annee, figer, webAuditActor(user.id, req));
    return NextResponse.json({ ok: true, ...resultat });
  } catch (error) {
    return handleApiError(error);
  }
}
