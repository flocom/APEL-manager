import { formatLongDate } from "@/lib/dates";

import type { BilanDonnees } from "./types";

/** « 1er décembre 2026 » : le premier du mois s'écrit en ordinal. */
export function dateEnLettres(date: Date | string): string {
  return formatLongDate(date).replace(/^1 /, "1er ");
}

/**
 * La mention de bas de page : de quand datent les chiffres.
 *
 * Un nombre projeté devant une assemblée doit dire d'où il vient. Figés, les
 * chiffres portent la date à laquelle le bureau les a arrêtés ; sinon, celle
 * du jour où ils ont été relus dans l'application.
 */
export function sourceDesChiffres(donnees: BilanDonnees, figeLe: string | null): string {
  return figeLe
    ? `Chiffres arrêtés le ${dateEnLettres(figeLe)}`
    : `Chiffres au ${dateEnLettres(donnees.calculeLe)}`;
}
