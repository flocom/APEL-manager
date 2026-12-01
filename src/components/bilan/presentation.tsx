"use client";

import { ChevronLeft, ChevronRight, Maximize, Printer, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import type { PageBilan } from "@/lib/bilan/composition";
import type { BilanIdentite } from "@/lib/bilan/types";
import { cn } from "@/lib/utils";

import styles from "./bilan.module.css";
import { PageDuBilan } from "./pages";

/**
 * Le bilan projeté : une page à la fois, plein écran.
 *
 * Pensé pour la personne debout devant la salle, une télécommande ou un
 * clavier à la main : flèches, espace, clic à droite pour avancer et à gauche
 * pour reculer. Les commandes s'effacent dès qu'on ne bouge plus la souris,
 * pour ne rien laisser traîner sur l'écran pendant qu'on parle.
 *
 * Toutes les pages sont dans le document, une seule est visible : c'est ce qui
 * permet à « Imprimer » de sortir le bilan entier sans rien recharger.
 */
export function PresentationBilan({
  pages,
  identite,
  annee,
  source,
  retour,
}: {
  pages: PageBilan[];
  identite: BilanIdentite;
  annee: string;
  source: string;
  /** Où revenir en quittant : l'éditeur du bilan. */
  retour: string;
}) {
  const [index, setIndex] = useState(0);
  const [discret, setDiscret] = useState(false);
  const scene = useRef<HTMLDivElement>(null);
  const dernier = pages.length - 1;

  const aller = useCallback(
    (cible: number) => setIndex(Math.max(0, Math.min(dernier, cible))),
    [dernier],
  );

  useEffect(() => {
    function surTouche(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // Entrée et Espace activent le bouton qui a le focus (Quitter,
      // Imprimer) : les capturer ici rendait la barre inutilisable au clavier.
      const surCommande =
        event.target instanceof Element && event.target.closest("nav") !== null;
      if (surCommande && (event.key === " " || event.key === "Enter")) return;
      switch (event.key) {
        case "ArrowRight":
        case "ArrowDown":
        case "PageDown":
        case " ":
        case "Enter":
          event.preventDefault();
          setIndex((courant) => Math.min(dernier, courant + 1));
          break;
        case "ArrowLeft":
        case "ArrowUp":
        case "PageUp":
        case "Backspace":
          event.preventDefault();
          setIndex((courant) => Math.max(0, courant - 1));
          break;
        case "Home":
          setIndex(0);
          break;
        case "End":
          setIndex(dernier);
          break;
        case "f":
        case "F":
          void basculerPleinEcran(scene.current);
          break;
      }
    }
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [dernier]);

  // Les commandes disparaissent après trois secondes sans mouvement.
  useEffect(() => {
    let minuterie = window.setTimeout(() => setDiscret(true), 3000);
    function reveiller() {
      setDiscret(false);
      window.clearTimeout(minuterie);
      minuterie = window.setTimeout(() => setDiscret(true), 3000);
    }
    window.addEventListener("mousemove", reveiller);
    window.addEventListener("touchstart", reveiller);
    return () => {
      window.clearTimeout(minuterie);
      window.removeEventListener("mousemove", reveiller);
      window.removeEventListener("touchstart", reveiller);
    };
  }, []);

  return (
    <div ref={scene} className={styles.scene}>
      <div className={styles.cadre}>
        {pages.map((page, position) => (
          <PageDuBilan
            key={`${page.section}-${page.folio}`}
            page={page}
            identite={identite}
            annee={annee}
            source={source}
            className={position === index ? styles.pageActive : undefined}
          />
        ))}
      </div>

      <div className={styles.zones}>
        <button type="button" aria-label="Page précédente" onClick={() => aller(index - 1)} />
        <button type="button" aria-label="Page suivante" onClick={() => aller(index + 1)} />
      </div>

      <nav
        className={cn(styles.commandes, discret && styles.commandesDiscretes)}
        aria-label="Commandes de la présentation"
      >
        <button
          type="button"
          onClick={() => aller(index - 1)}
          disabled={index === 0}
          aria-label="Page précédente"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <span className={styles.compteur} aria-live="polite">
          {index + 1} / {pages.length}
        </span>
        <button
          type="button"
          onClick={() => aller(index + 1)}
          disabled={index === dernier}
          aria-label="Page suivante"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
        <span className={styles.separateur} aria-hidden="true" />
        <button type="button" onClick={() => void basculerPleinEcran(scene.current)}>
          <Maximize className="h-4 w-4" aria-hidden="true" />
          Plein écran
        </button>
        <button type="button" onClick={() => window.print()}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          Imprimer ou PDF
        </button>
        <span className={styles.separateur} aria-hidden="true" />
        <Link href={retour}>
          <X className="h-4 w-4" aria-hidden="true" />
          Quitter
        </Link>
      </nav>
    </div>
  );
}

async function basculerPleinEcran(element: HTMLElement | null) {
  if (!element) return;
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await element.requestFullscreen();
  } catch {
    // Refusé par le navigateur (cadre intégré, réglage) : la présentation
    // continue dans la fenêtre, il n'y a rien à signaler.
  }
}
