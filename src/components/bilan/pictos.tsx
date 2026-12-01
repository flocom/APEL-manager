import type { ReactNode } from "react";

import type { PictoId } from "@/lib/bilan/composition";

/**
 * Les pictogrammes du bilan.
 *
 * Des silhouettes pleines, d'une seule couleur, dessinées sur la même grille :
 * la statistique en images des journaux et des atlas, où l'on compte des
 * bonshommes plutôt que de lire un nombre. Une salle entière comprend
 * « quarante-quatre silhouettes » avant d'avoir lu la légende.
 *
 * Dessinés ici plutôt que tirés d'une bibliothèque d'icônes au trait : un
 * trait fin disparaît sur un vidéoprojecteur, un aplat se voit du dernier rang.
 */

const TRACES: Record<PictoId, ReactNode> = {
  personne: (
    <>
      <circle cx="12" cy="4.9" r="3.3" />
      <path d="M5.2 22v-5.3a6.8 6.8 0 0 1 13.6 0V22Z" />
    </>
  ),
  foyer: <path d="M12 2.2 22.4 11H19.6v10.6h-5.2V15H9.6v6.6H4.4V11H1.6Z" />,
  fanion: <path d="M4.6 2.2h2.3v19.6H4.6ZM8.6 3.6 21 8.6 8.6 13.6Z" />,
  euro: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path
        d="M16.2 8.3a5 5 0 1 0 0 7.4M6.6 10.7h6.2M6.6 13.3h6.2"
        fill="none"
        stroke="var(--papier)"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </>
  ),
  horloge: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path
        d="M12 6.4V12l3.8 2.4"
        fill="none"
        stroke="var(--papier)"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  bulle: <path d="M2.6 3.4h18.8v12.8H11.8l-5.6 4.6v-4.6H2.6Z" />,
  coche: (
    <>
      <path d="M2.6 2.6h18.8v18.8H2.6Z" />
      <path
        d="m6.9 12.4 3.5 3.5 6.9-7.6"
        fill="none"
        stroke="var(--papier)"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  portevoix: <path d="M2.4 9.2h4.8L17.6 3.6v16.8L7.2 14.8H2.4ZM19.4 8.8h2.2v6.4h-2.2Z" />,
  fanions: (
    <path d="M1.6 4.2h20.8v1.7H1.6ZM3 7.2h5.4L5.7 14.8ZM9.3 7.2h5.4L12 14.8ZM15.6 7.2H21l-2.7 7.6Z" />
  ),
  crayon: <path d="M15.4 2.6 21.4 8.6 9 21 2.4 21.6 3 15Z" />,
  etoile: <path d="M12 1.8 14.9 8.6 22.3 9.2 16.7 14.1 18.4 21.4 12 17.5 5.6 21.4 7.3 14.1 1.7 9.2 9.1 8.6Z" />,
  coeur: (
    <path d="M12 21.2C5 15.6 2.4 12.1 2.4 8.4a5.1 5.1 0 0 1 9.6-2.3 5.1 5.1 0 0 1 9.6 2.3c0 3.7-2.6 7.2-9.6 12.8Z" />
  ),
};

export function Picto({ id, className }: { id: PictoId; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {TRACES[id]}
    </svg>
  );
}
