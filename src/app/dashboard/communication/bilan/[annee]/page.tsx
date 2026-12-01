import { ArrowLeft, Newspaper } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BilanEditeur } from "@/components/bilan/editeur";
import { classesPolices } from "@/components/bilan/polices";
import { PageHeader } from "@/components/ui";
import { requireRole } from "@/lib/auth/rbac";
import {
  anneeScolaireValide,
  getAnnualReview,
  listAnnualReviewYears,
} from "@/lib/services/annual-review";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Bilan de l’année" };

type Params = { params: Promise<{ annee: string }> };

export default async function BilanPage({ params }: Params) {
  await requireRole("admin");
  const { annee } = await params;
  if (!anneeScolaireValide(annee)) notFound();

  const [bilan, annees] = await Promise.all([
    getAnnualReview(annee),
    listAnnualReviewYears(),
  ]);

  return (
    <div className={cn("mx-auto max-w-7xl space-y-6", classesPolices)}>
      <Link
        href="/dashboard/communication"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-brand-700"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Supports de communication
      </Link>
      <PageHeader
        title="Bilan de l’année"
        description="Le journal de l’année à projeter en assemblée générale. Les chiffres viennent de vos événements, de vos adhésions et de votre comptabilité ; les textes sont les vôtres."
        icon={Newspaper}
      />
      {/* La clé remonte l'éditeur quand on change d'année : son état local
          (textes en cours, version) appartient à l'année affichée. */}
      <BilanEditeur key={annee} bilan={bilan} annees={annees} />
    </div>
  );
}
