import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth/rbac";
import { anneeParDefaut } from "@/lib/services/annual-review";

export const dynamic = "force-dynamic";

/** Sans année précisée : celle sur laquelle porte la prochaine assemblée. */
export default async function BilanIndexPage() {
  await requireRole("admin");
  redirect(`/dashboard/communication/bilan/${anneeParDefaut()}`);
}
