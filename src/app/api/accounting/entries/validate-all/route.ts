import { NextResponse } from "next/server";

import { handleApiError, requireApiRole } from "@/lib/auth/guards";
import { postAllDraftEntries } from "@/lib/services/accounting";
import { webAuditActor } from "@/lib/services/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Valide d'un coup tous les brouillons du livre de comptes. */
export async function POST(req: Request) {
  try {
    const user = await requireApiRole("admin");
    const resultat = await postAllDraftEntries(webAuditActor(user.id, req));
    return NextResponse.json({ ok: true, ...resultat });
  } catch (error) {
    return handleApiError(error);
  }
}
