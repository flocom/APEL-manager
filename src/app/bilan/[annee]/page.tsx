import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { classesPolices } from "@/components/bilan/polices";
import { PresentationBilan } from "@/components/bilan/presentation";
import { requireRole } from "@/lib/auth/rbac";
import { composerBilan } from "@/lib/bilan/composition";
import { sourceDesChiffres } from "@/lib/bilan/source";
import { anneeScolaireValide, getAnnualReview } from "@/lib/services/annual-review";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ annee: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { annee } = await params;
  return {
    title: anneeScolaireValide(annee) ? `Bilan ${annee}` : "Bilan",
    robots: { index: false, follow: false },
  };
}

/**
 * Le format de la feuille imprimée : 16/9, celui d'un diaporama (33,87 cm sur
 * 19,05). « Enregistrer en PDF » donne alors un document que tout logiciel de
 * projection affiche plein écran, et qu'une imprimante ajuste à sa feuille.
 * La règle `@page` vaut pour tout le document : elle ne peut pas vivre dans la
 * feuille de style du composant, d'où ce bloc.
 */
const IMPRESSION = `
@page { size: 338.67mm 190.5mm; margin: 0; }
@media print {
  html, body { background: #fff !important; }
  body > *:not(main) { display: none !important; }
}`;

/**
 * Le bilan projeté. Hors du tableau de bord, pour n'avoir ni menu ni en-tête
 * autour des pages — mais derrière la même garde : il montre la comptabilité.
 */
export default async function PresentationBilanPage({ params }: Params) {
  await requireRole("admin");
  const { annee } = await params;
  if (!anneeScolaireValide(annee)) notFound();

  const bilan = await getAnnualReview(annee);
  const pages = composerBilan(bilan.donnees, bilan.contenu, bilan.identite);

  return (
    <main className={classesPolices}>
      <style dangerouslySetInnerHTML={{ __html: IMPRESSION }} />
      <PresentationBilan
        pages={pages}
        identite={bilan.identite}
        annee={annee}
        source={sourceDesChiffres(bilan.donnees, bilan.figeLe)}
        retour={`/dashboard/communication/bilan/${annee}`}
      />
    </main>
  );
}
