"use client";

import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from "lucide-react";
import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";

import { Button, Input, Label, Textarea } from "@/components/ui";
import { nombre } from "@/lib/bilan/composition";
import type { BilanContenu, BilanDonnees, BilanIdentite } from "@/lib/bilan/types";
import { cn } from "@/lib/utils";

/**
 * Ce que les rubriques de l'éditeur ont en commun : les bornes du schéma, les
 * opérations sur les listes, et les quelques gabarits (rubrique repliable,
 * ligne de liste, zone de texte comptée) qui donnent au formulaire son unité.
 */

// ---------------------------------------------------------------------------
// Bornes
// ---------------------------------------------------------------------------

/**
 * Les limites de `bilanContenuSchema`, reprises pour les `maxLength` et les
 * « n au plus ». Le serveur reste seul juge : ces bornes évitent seulement
 * qu'on écrive un texte que l'enregistrement refusera.
 */
export const BORNES = {
  manchette: 110,
  chapo: 260,
  lieuAg: 100,
  edito: 1800,
  signataire: 70,
  fonctionSignataire: 70,
  remerciements: 700,
  famillesEcole: 100_000,
  evenementsMasques: 80,
  chiffres: { max: 6, valeur: 12, libelle: 60, detail: 110 },
  tempsForts: { max: 6, titre: 80, date: 40, texte: 420 },
  actions: { max: 8, libelle: 70, detail: 120, montantCents: 100_000_000 },
  projets: { max: 6, titre: 70, texte: 200 },
  equipe: { max: 16, nom: 60, role: 60 },
} as const;

export type ChiffreSaisi = BilanContenu["chiffres"][number];
export type TempsFortSaisi = BilanContenu["tempsForts"][number];
export type ActionSaisie = BilanContenu["actions"][number];
export type ProjetSaisi = BilanContenu["projets"][number];
export type MembreSaisi = BilanContenu["equipe"][number];

/** Les rubriques du formulaire, dans l'ordre où elles se suivent. */
export type RubriqueId =
  | "une"
  | "edito"
  | "chiffres"
  | "tempsForts"
  | "fil"
  | "actions"
  | "equipe"
  | "projets"
  | "merci"
  | "pages"
  | "gel";

/** Ce que chaque rubrique reçoit pour lire et écrire le bilan. */
export interface Edition {
  /** Le texte tel qu'il est saisi, blancs compris. */
  contenu: BilanContenu;
  /** Le même, tel que le serveur l'enregistrera : c'est lui que l'aperçu compose. */
  net: BilanContenu;
  donnees: BilanDonnees;
  identite: BilanIdentite;
  changer: Dispatch<SetStateAction<BilanContenu>>;
  /** Un enregistrement vient d'être refusé : les champs obligatoires vides se signalent. */
  signaler: boolean;
}

// ---------------------------------------------------------------------------
// Petites fonctions
// ---------------------------------------------------------------------------

export function nouvelId(): string {
  return crypto.randomUUID().slice(0, 12);
}

/**
 * Le contenu débarrassé de ses blancs de début et de fin, comme le fera le
 * serveur. Sans cela, un titre fait de deux espaces passerait pour écrit :
 * l'aperçu montrerait une une sans titre, que le bilan enregistré n'aura pas.
 */
export function nettoyer(contenu: BilanContenu): BilanContenu {
  return {
    ...contenu,
    manchette: contenu.manchette.trim(),
    chapo: contenu.chapo.trim(),
    lieuAg: contenu.lieuAg.trim(),
    edito: contenu.edito.trim(),
    signataire: contenu.signataire.trim(),
    fonctionSignataire: contenu.fonctionSignataire.trim(),
    remerciements: contenu.remerciements.trim(),
    chiffres: contenu.chiffres.map((chiffre) => ({
      ...chiffre,
      valeur: chiffre.valeur.trim(),
      libelle: chiffre.libelle.trim(),
      detail: chiffre.detail.trim(),
    })),
    tempsForts: contenu.tempsForts.map((item) => ({
      ...item,
      titre: item.titre.trim(),
      date: item.date.trim(),
      texte: item.texte.trim(),
    })),
    actions: contenu.actions.map((action) => ({
      ...action,
      libelle: action.libelle.trim(),
      detail: action.detail.trim(),
    })),
    projets: contenu.projets.map((projet) => ({
      ...projet,
      titre: projet.titre.trim(),
      texte: projet.texte.trim(),
    })),
    equipe: contenu.equipe.map((membre) => ({
      ...membre,
      nom: membre.nom.trim(),
      role: membre.role.trim(),
    })),
  };
}

function deplacer<T>(liste: T[], index: number, delta: -1 | 1): T[] {
  const cible = index + delta;
  if (cible < 0 || cible >= liste.length) return liste;
  const suivante = [...liste];
  [suivante[index], suivante[cible]] = [suivante[cible], suivante[index]];
  return suivante;
}

export interface Liste<T> {
  ajouter: (...elements: T[]) => void;
  modifier: (id: string, patch: Partial<T>) => void;
  retirer: (id: string) => void;
  deplacer: (index: number, delta: -1 | 1) => void;
}

/**
 * Les gestes communs aux listes du bilan. `ecrire` reçoit une transformation,
 * et non une liste : deux gestes rapprochés partent ainsi chacun du dernier
 * état, sans s'écraser.
 */
export function operations<T extends { id: string }>(
  ecrire: (transformer: (liste: T[]) => T[]) => void,
  max: number,
): Liste<T> {
  return {
    ajouter: (...elements) => ecrire((liste) => [...liste, ...elements].slice(0, max)),
    modifier: (id, patch) =>
      ecrire((liste) =>
        liste.map((element) => (element.id === id ? { ...element, ...patch } : element)),
      ),
    retirer: (id) => ecrire((liste) => liste.filter((element) => element.id !== id)),
    deplacer: (index, delta) => ecrire((liste) => deplacer(liste, index, delta)),
  };
}

/** « Encore 4 possibles, 6 au plus. » : ce qu'il reste de place dans une liste. */
export function placeRestante(longueur: number, max: number): string {
  const reste = max - longueur;
  if (reste <= 0) return `La liste est complète\u00a0: ${max} au plus.`;
  return `Encore ${reste} ${reste > 1 ? "possibles" : "possible"}, ${max} au plus.`;
}

/** Le message d'un champ obligatoire resté vide, après un enregistrement refusé. */
export function manque(signaler: boolean, valeur: string): string | undefined {
  return signaler && valeur.trim() === "" ? "À remplir, ou retirez la ligne." : undefined;
}

// ---------------------------------------------------------------------------
// Gabarits
// ---------------------------------------------------------------------------

/**
 * Une rubrique repliable du formulaire. L'état d'ouverture est tenu par
 * l'éditeur, et non laissé au navigateur : après un enregistrement refusé, il
 * faut pouvoir ouvrir la rubrique où se trouve le champ à corriger.
 */
export function Rubrique({
  id,
  titre,
  aide,
  ouverte,
  onBascule,
  marque,
  children,
}: {
  id: RubriqueId;
  titre: string;
  aide: string;
  ouverte: boolean;
  onBascule: (id: RubriqueId, ouverte: boolean) => void;
  /** Un repère à droite du titre : « À corriger », un décompte. */
  marque?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details
      open={ouverte}
      onToggle={(event) => onBascule(id, event.currentTarget.open)}
      className="group rounded-2xl border-2 border-slate-200 bg-white"
    >
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] gap-x-3 rounded-2xl px-4 py-3.5 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-500/25 sm:px-5 [&::-webkit-details-marker]:hidden">
        <h2 className="text-base font-bold text-slate-950 [overflow-wrap:anywhere]">{titre}</h2>
        <span className="flex items-center gap-2">
          {marque}
          <ChevronDown
            className="h-5 w-5 shrink-0 text-slate-400 transition-transform duration-150 group-open:rotate-180"
            aria-hidden="true"
          />
        </span>
        <span className="col-start-1 mt-0.5 text-sm leading-6 text-slate-500">{aide}</span>
      </summary>
      <div className="space-y-4 border-t-2 border-slate-100 px-4 py-4 sm:px-5">{children}</div>
    </details>
  );
}

const boutonIcone =
  "grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-500/25 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400";

/**
 * Le cadre d'un élément de liste : son rang, de quoi le monter, le descendre
 * et le retirer, puis ses champs.
 */
export function Ligne({
  designation,
  intitule,
  index,
  total,
  liste,
  id,
  children,
}: {
  /** Ce que l'on déplace, pour les lecteurs d'écran : « le temps fort 2 ». */
  designation: string;
  /** Ce qui se lit en tête de ligne : « Temps fort 2 ». */
  intitule: string;
  index: number;
  total: number;
  liste: Pick<Liste<{ id: string }>, "retirer" | "deplacer">;
  id: string;
  children: ReactNode;
}) {
  return (
    <li className="rounded-xl border-2 border-slate-200 p-3 sm:p-4">
      <div className="mb-2 flex items-center gap-1">
        <p className="min-w-0 flex-1 truncate text-xs font-bold uppercase tracking-wide text-slate-500">
          {intitule}
        </p>
        <button
          type="button"
          className={boutonIcone}
          aria-label={`Monter ${designation}`}
          disabled={index === 0}
          onClick={() => liste.deplacer(index, -1)}
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={boutonIcone}
          aria-label={`Descendre ${designation}`}
          disabled={index === total - 1}
          onClick={() => liste.deplacer(index, 1)}
        >
          <ArrowDown className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={cn(boutonIcone, "hover:bg-coral-50 hover:text-coral-700")}
          aria-label={`Retirer ${designation}`}
          onClick={() => liste.retirer(id)}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="space-y-3">{children}</div>
    </li>
  );
}

/** Le bouton d'ajout d'une liste, et ce qu'il y reste de place. */
export function Ajout({
  libelle,
  longueur,
  max,
  onAjout,
  children,
}: {
  libelle: string;
  longueur: number;
  max: number;
  onAjout: () => void;
  /** D'autres boutons à poser sur la même ligne. */
  children?: ReactNode;
}) {
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          icon={Plus}
          disabled={longueur >= max}
          onClick={onAjout}
        >
          {libelle}
        </Button>
        {children}
      </div>
      <p className="mt-1.5 text-xs text-slate-500">{placeRestante(longueur, max)}</p>
    </div>
  );
}

/** Une zone de texte avec son compteur : « 412 sur 1 800 caractères ». */
export function ZoneComptee({
  id,
  label,
  value,
  max,
  rows,
  placeholder,
  aide,
  onChange,
  zoneRef,
}: {
  id: string;
  label: string;
  value: string;
  max: number;
  rows: number;
  placeholder?: string;
  aide?: string;
  onChange: (valeur: string) => void;
  zoneRef?: React.Ref<HTMLTextAreaElement>;
}) {
  const pleine = value.length >= max;
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        ref={zoneRef}
        id={id}
        rows={rows}
        value={value}
        maxLength={max}
        placeholder={placeholder}
        aria-describedby={`${id}-compte`}
        onChange={(event) => onChange(event.target.value)}
      />
      <div id={`${id}-compte`} className="mt-1.5 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs">
        <span className="min-w-0 text-slate-500">{aide}</span>
        <span
          className={cn(
            "ml-auto shrink-0 tabular-nums",
            pleine ? "font-semibold text-coral-700" : "text-slate-500",
          )}
        >
          {nombre(value.length)} sur {nombre(max)} caractères
        </span>
      </div>
    </div>
  );
}

/** Une case à cocher et son libellé, qui peut tenir sur plusieurs lignes. */
export function Case({
  id,
  checked,
  disabled,
  onChange,
  children,
}: {
  id: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (coche: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex items-start gap-3 text-sm leading-6",
        disabled ? "text-slate-400" : "cursor-pointer text-slate-700",
      )}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-700 disabled:cursor-not-allowed"
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Montants
// ---------------------------------------------------------------------------

/** « 1250 » ou « 1250,50 » : le montant tel qu'on le retape, sans séparateur de milliers. */
function centsEnTexte(cents: number | null): string {
  if (cents === null) return "";
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace(".", ",");
}

/** Au plus sept chiffres, puis deux décimales après une virgule ou un point. */
const MONTANT = /^\d{0,7}(?:[.,]\d{0,2})?$/;

function texteEnCents(texte: string): number | null {
  const propre = texte.replace(",", ".");
  if (propre === "" || propre === ".") return null;
  return Math.round(Number(propre) * 100);
}

/**
 * Un montant en euros, saisi comme on l'écrit : « 1250 », « 1 250,50 € ».
 *
 * Le champ garde son propre texte — « 12, » doit pouvoir rester à l'écran le
 * temps de taper les centimes — et ne rend au bilan que des centimes entiers.
 * Une frappe qui ne ferait pas un montant est ignorée : le champ ne contient
 * donc jamais rien que l'enregistrement refuserait.
 */
export function ChampMontant({
  id,
  cents,
  onChange,
}: {
  id: string;
  cents: number | null;
  onChange: (cents: number | null) => void;
}) {
  const [texte, setTexte] = useState(() => centsEnTexte(cents));
  return (
    <Input
      id={id}
      inputMode="decimal"
      autoComplete="off"
      placeholder={"Ex.\u00a0: 1250"}
      value={texte}
      maxLength={14}
      onChange={(event) => {
        // Les espaces (insécables compris) et le signe « € » d'un montant collé ne comptent pas.
        const saisi = event.target.value.replace(/[\s€]/g, "");
        if (!MONTANT.test(saisi)) return;
        const valeur = texteEnCents(saisi);
        if (valeur !== null && valeur > BORNES.actions.montantCents) return;
        setTexte(saisi);
        onChange(valeur);
      }}
    />
  );
}
