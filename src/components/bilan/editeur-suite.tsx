"use client";

import { Lock, LockOpen, Users } from "lucide-react";
import { useMemo } from "react";

import { Button, Field, Input, Textarea } from "@/components/ui";
import { eurosRonds, sectionsDisponibles } from "@/lib/bilan/composition";
import {
  BILAN_SECTION_LABELS,
  BILAN_SECTIONS_FIXES,
  type BilanSectionId,
} from "@/lib/bilan/types";
import { formatShortDate } from "@/lib/dates";

import {
  Ajout,
  BORNES,
  Case,
  ChampMontant,
  Ligne,
  ZoneComptee,
  manque,
  nouvelId,
  operations,
  type ActionSaisie,
  type Edition,
  type MembreSaisi,
  type ProjetSaisi,
} from "./editeur-outils";

/**
 * Les rubriques qui ferment le bilan — ce que l'association a financé,
 * l'équipe, l'an prochain, les remerciements — et ses deux réglages : les
 * pages montrées, et les chiffres figés.
 */

/** La page « L'an prochain » ne liste pas davantage de manifestations à venir. */
const A_VENIR_MONTREES = 5;

// ---------------------------------------------------------------------------
// Ce que l'association a financé
// ---------------------------------------------------------------------------

export function RubriqueActions({ contenu, donnees, changer, signaler }: Edition) {
  const liste = operations<ActionSaisie>(
    (transformer) => changer((c) => ({ ...c, actions: transformer(c.actions) })),
    BORNES.actions.max,
  );
  const complete = contenu.actions.length >= BORNES.actions.max;
  const depenses = donnees.comptes.depenses.filter((categorie) => categorie.cents > 0);
  const dejaReprises = new Set(contenu.actions.map((action) => action.libelle.trim()));

  return (
    <>
      {contenu.actions.length > 0 && (
        <ul className="space-y-3">
          {contenu.actions.map((action, index) => (
            <Ligne
              key={action.id}
              id={action.id}
              index={index}
              total={contenu.actions.length}
              liste={liste}
              intitule={`Action ${index + 1}`}
              designation={`l’action ${index + 1}`}
            >
              <Field
                label="Ce qui a été financé"
                htmlFor={`action-${action.id}-libelle`}
                error={manque(signaler, action.libelle)}
              >
                <Input
                  id={`action-${action.id}-libelle`}
                  value={action.libelle}
                  maxLength={BORNES.actions.libelle}
                  placeholder={"Ex.\u00a0: Sortie au musée des CE2"}
                  onChange={(event) => liste.modifier(action.id, { libelle: event.target.value })}
                />
              </Field>
              <Field
                label="Montant, en euros"
                htmlFor={`action-${action.id}-montant`}
                hint="Facultatif. La virgule est acceptée."
                className="sm:max-w-[12rem]"
              >
                <ChampMontant
                  id={`action-${action.id}-montant`}
                  cents={action.montantCents}
                  onChange={(cents) => liste.modifier(action.id, { montantCents: cents })}
                />
              </Field>
              <Field label="Précision (facultative)" htmlFor={`action-${action.id}-detail`}>
                <Input
                  id={`action-${action.id}-detail`}
                  value={action.detail}
                  maxLength={BORNES.actions.detail}
                  placeholder={"Ex.\u00a0: le car et les entrées, pour deux classes"}
                  onChange={(event) => liste.modifier(action.id, { detail: event.target.value })}
                />
              </Field>
            </Ligne>
          ))}
        </ul>
      )}

      <Ajout
        libelle="Ajouter une action"
        longueur={contenu.actions.length}
        max={BORNES.actions.max}
        onAjout={() =>
          liste.ajouter({ id: nouvelId(), libelle: "", montantCents: null, detail: "" })
        }
      />

      {depenses.length > 0 && (
        <div>
          <p id="bilan-depenses" className="text-sm font-semibold text-slate-700">
            Reprendre depuis la comptabilité&nbsp;:
          </p>
          <ul aria-labelledby="bilan-depenses" className="mt-2 flex flex-wrap gap-2">
            {depenses.map((categorie) => {
              const libelle = categorie.nom.slice(0, BORNES.actions.libelle);
              return (
                <li key={categorie.nom} className="min-w-0 max-w-full">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="max-w-full text-left"
                    disabled={complete || dejaReprises.has(libelle.trim())}
                    onClick={() =>
                      liste.ajouter({
                        id: nouvelId(),
                        libelle,
                        montantCents: Math.min(categorie.cents, BORNES.actions.montantCents),
                        detail: "",
                      })
                    }
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {categorie.nom} · {eurosRonds(categorie.cents)}
                    </span>
                  </Button>
                </li>
              );
            })}
          </ul>
          <p className="mt-1.5 text-xs leading-5 text-slate-500">
            Chaque bouton ajoute une action au nom de la catégorie de dépenses, avec son montant.
            Renommez-la ensuite pour dire ce qu’elle a permis.
          </p>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// L'équipe
// ---------------------------------------------------------------------------

export function RubriqueEquipe({ contenu, donnees, changer, signaler }: Edition) {
  const liste = operations<MembreSaisi>(
    (transformer) => changer((c) => ({ ...c, equipe: transformer(c.equipe) })),
    BORNES.equipe.max,
  );
  const vide = contenu.equipe.length === 0;

  function reprendreLesComptes() {
    liste.ajouter(
      ...donnees.equipe.map((membre) => ({
        id: nouvelId(),
        nom: membre.nom.slice(0, BORNES.equipe.nom),
        role: "",
      })),
    );
  }

  return (
    <>
      {vide && (
        <p className="text-sm leading-6 text-slate-600">
          {donnees.equipe.length > 0
            ? "Tant que la liste est vide, le bilan montre les comptes de l’équipe, sans leur fonction."
            : "Tant que la liste est vide, le bilan n’a pas de page pour l’équipe."}
        </p>
      )}
      {!vide && (
        <ul className="space-y-3">
          {contenu.equipe.map((membre, index) => (
            <Ligne
              key={membre.id}
              id={membre.id}
              index={index}
              total={contenu.equipe.length}
              liste={liste}
              intitule={`Membre ${index + 1}`}
              designation={membre.nom.trim() || `le membre ${index + 1}`}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Nom"
                  htmlFor={`equipe-${membre.id}-nom`}
                  error={manque(signaler, membre.nom)}
                >
                  <Input
                    id={`equipe-${membre.id}-nom`}
                    value={membre.nom}
                    maxLength={BORNES.equipe.nom}
                    placeholder="Prénom et nom"
                    onChange={(event) => liste.modifier(membre.id, { nom: event.target.value })}
                  />
                </Field>
                <Field label="Fonction" htmlFor={`equipe-${membre.id}-role`}>
                  <Input
                    id={`equipe-${membre.id}-role`}
                    value={membre.role}
                    maxLength={BORNES.equipe.role}
                    placeholder={"Ex.\u00a0: trésorière"}
                    onChange={(event) => liste.modifier(membre.id, { role: event.target.value })}
                  />
                </Field>
              </div>
            </Ligne>
          ))}
        </ul>
      )}
      <Ajout
        libelle="Ajouter une personne"
        longueur={contenu.equipe.length}
        max={BORNES.equipe.max}
        onAjout={() => liste.ajouter({ id: nouvelId(), nom: "", role: "" })}
      >
        {vide && donnees.equipe.length > 0 && (
          <Button type="button" variant="ghost" size="sm" icon={Users} onClick={reprendreLesComptes}>
            Reprendre les comptes de l’équipe
          </Button>
        )}
      </Ajout>
    </>
  );
}

// ---------------------------------------------------------------------------
// L'an prochain
// ---------------------------------------------------------------------------

export function RubriqueProjets({ contenu, donnees, changer, signaler }: Edition) {
  const liste = operations<ProjetSaisi>(
    (transformer) => changer((c) => ({ ...c, projets: transformer(c.projets) })),
    BORNES.projets.max,
  );

  return (
    <>
      {contenu.projets.length > 0 && (
        <ul className="space-y-3">
          {contenu.projets.map((projet, index) => (
            <Ligne
              key={projet.id}
              id={projet.id}
              index={index}
              total={contenu.projets.length}
              liste={liste}
              intitule={`Projet ${index + 1}`}
              designation={`le projet ${index + 1}`}
            >
              <Field
                label="Titre"
                htmlFor={`projet-${projet.id}-titre`}
                error={manque(signaler, projet.titre)}
              >
                <Input
                  id={`projet-${projet.id}-titre`}
                  value={projet.titre}
                  maxLength={BORNES.projets.titre}
                  placeholder={"Ex.\u00a0: Un coin lecture dans la cour"}
                  onChange={(event) => liste.modifier(projet.id, { titre: event.target.value })}
                />
              </Field>
              <Field label="En une phrase" htmlFor={`projet-${projet.id}-texte`}>
                <Textarea
                  id={`projet-${projet.id}-texte`}
                  rows={2}
                  value={projet.texte}
                  maxLength={BORNES.projets.texte}
                  onChange={(event) => liste.modifier(projet.id, { texte: event.target.value })}
                />
              </Field>
            </Ligne>
          ))}
        </ul>
      )}
      <Ajout
        libelle="Ajouter un projet"
        longueur={contenu.projets.length}
        max={BORNES.projets.max}
        onAjout={() => liste.ajouter({ id: nouvelId(), titre: "", texte: "" })}
      />

      <div className="rounded-xl border-2 border-slate-200 bg-slate-50 p-3 sm:p-4">
        <h3 className="text-sm font-bold text-slate-900">Déjà au calendrier</h3>
        {donnees.aVenir.length > 0 ? (
          <>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              Ces manifestations publiées sont reprises d’office sur la page, sans rien saisir
              {donnees.aVenir.length > A_VENIR_MONTREES
                ? `\u00a0: les ${A_VENIR_MONTREES} premières y figurent.`
                : "."}
            </p>
            <ul className="mt-2 space-y-1 text-sm leading-6 text-slate-700">
              {donnees.aVenir.map((evenement, index) => (
                <li key={`${evenement.date}-${evenement.titre}`} className="[overflow-wrap:anywhere]">
                  <span className="mr-2 tabular-nums text-slate-500">
                    {formatShortDate(evenement.date)}
                  </span>
                  <span className={index < A_VENIR_MONTREES ? "font-semibold" : "text-slate-500"}>
                    {evenement.titre}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-0.5 text-xs leading-5 text-slate-500">
            Aucune manifestation de l’année suivante n’est encore publiée. Dès qu’il y en aura,
            elles seront reprises d’office sur la page.
          </p>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Remerciements
// ---------------------------------------------------------------------------

export function RubriqueMerci({
  contenu,
  changer,
  parDefaut,
}: Edition & {
  /** Le texte que la dernière page montre quand le champ est vide. */
  parDefaut: string;
}) {
  return (
    <ZoneComptee
      id="bilan-remerciements"
      label="Vos remerciements"
      rows={5}
      value={contenu.remerciements}
      max={BORNES.remerciements}
      placeholder={parDefaut}
      aide={"Vide\u00a0: le bilan affiche le texte par défaut, montré ici en gris."}
      onChange={(valeur) => changer((c) => ({ ...c, remerciements: valeur }))}
    />
  );
}

// ---------------------------------------------------------------------------
// Les pages
// ---------------------------------------------------------------------------

export function RubriquePages({ contenu, net, donnees, identite, changer }: Edition) {
  const disponibles = useMemo(
    () => sectionsDisponibles(donnees, net, identite),
    [donnees, net, identite],
  );
  const masquees = new Set<BilanSectionId>(contenu.masquees);

  function montrer(section: BilanSectionId, montree: boolean) {
    changer((c) => {
      const sansElle = c.masquees.filter((autre) => autre !== section);
      return { ...c, masquees: montree ? sansElle : [...sansElle, section] };
    });
  }

  return (
    <>
      <ul className="divide-y-2 divide-slate-100 rounded-xl border-2 border-slate-200">
        {disponibles.map((section) => {
          const fixe = BILAN_SECTIONS_FIXES.includes(section);
          return (
            <li key={section} className="px-3 py-2.5">
              <Case
                id={`page-${section}`}
                checked={fixe || !masquees.has(section)}
                disabled={fixe}
                onChange={(coche) => montrer(section, coche)}
              >
                <span className={fixe ? undefined : "font-semibold text-slate-900"}>
                  {BILAN_SECTION_LABELS[section]}
                </span>
                {fixe && <span> · toujours montrée</span>}
              </Case>
            </li>
          );
        })}
      </ul>
      <p className="text-xs leading-5 text-slate-500">
        Seules les rubriques qui ont de quoi faire une page figurent ici. Les autres reviendront
        d’elles-mêmes dès qu’il y aura matière.
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------
// Chiffres figés
// ---------------------------------------------------------------------------

export function RubriqueGel({
  mention,
  occupe,
  onFiger,
  onSuivre,
}: {
  /** « Chiffres arrêtés le 12 octobre 2026 », comme au pied des pages ; nulle s'ils suivent les données. */
  mention: string | null;
  occupe: boolean;
  onFiger: () => void;
  onSuivre: () => void;
}) {
  return (
    <>
      <p className="text-sm leading-6 text-slate-600">
        Tant que les chiffres suivent les données, le bilan change dès qu’une écriture ou une
        inscription est saisie. Figez-les après l’assemblée&nbsp;: le bilan présenté ne bougera
        plus, même si une écriture arrive en retard.
      </p>
      {mention ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-900">
            <Lock className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
            {mention}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={LockOpen}
            disabled={occupe}
            onClick={onSuivre}
          >
            Suivre de nouveau les données
          </Button>
        </div>
      ) : (
        <Button type="button" variant="outline" icon={Lock} disabled={occupe} onClick={onFiger}>
          Figer les chiffres
        </Button>
      )}
      <p className="text-xs leading-5 text-slate-500">
        Ce réglage s’applique aussitôt, sans passer par «&nbsp;Enregistrer&nbsp;». Vos textes ne
        sont pas concernés&nbsp;: ils restent modifiables.
      </p>
    </>
  );
}
