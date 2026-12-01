"use client";

import { ImagePlus, PenLine, Sparkles, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { uploadMedia } from "@/components/communication/media-upload";
import { useToast } from "@/components/toast";
import { Button, Field, Input, Textarea } from "@/components/ui";
import {
  chapoPropose,
  chiffresCles,
  donneesRetenues,
  composerBilan,
  editoPropose,
  manchetteProposee,
} from "@/lib/bilan/composition";
import { formatShortDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

import {
  Ajout,
  BORNES,
  Case,
  Ligne,
  ZoneComptee,
  manque,
  nouvelId,
  operations,
  type ChiffreSaisi,
  type Edition,
  type Liste,
  type TempsFortSaisi,
} from "./editeur-outils";

/**
 * Les rubriques qui racontent l'année : la une, l'édito, les chiffres, les
 * temps forts et le fil des manifestations.
 */

const DATE_AG = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------------------
// La une
// ---------------------------------------------------------------------------

export function RubriqueUne({ contenu, net, donnees, identite, changer }: Edition) {
  // Les titres proposés portent sur les mêmes données que les pages : sans
  // les manifestations écartées du fil.
  const retenues = useMemo(() => donneesRetenues(donnees, net), [donnees, net]);
  return (
    <>
      <Field
        label="Grand titre"
        htmlFor="bilan-manchette"
        hint={"Vide\u00a0: l’application propose ce titre."}
      >
        <Textarea
          id="bilan-manchette"
          rows={2}
          value={contenu.manchette}
          maxLength={BORNES.manchette}
          placeholder={manchetteProposee(retenues, identite)}
          onChange={(event) => changer((c) => ({ ...c, manchette: event.target.value }))}
        />
      </Field>
      <Field
        label="Phrase sous le titre"
        htmlFor="bilan-chapo"
        hint={"Vide\u00a0: l’application propose cette phrase."}
      >
        <Textarea
          id="bilan-chapo"
          rows={3}
          value={contenu.chapo}
          maxLength={BORNES.chapo}
          placeholder={chapoPropose(retenues, identite)}
          onChange={(event) => changer((c) => ({ ...c, chapo: event.target.value }))}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date de l’assemblée" htmlFor="bilan-date-ag">
          <Input
            id="bilan-date-ag"
            type="date"
            value={contenu.dateAg ?? ""}
            onChange={(event) =>
              changer((c) => ({
                ...c,
                dateAg: DATE_AG.test(event.target.value) ? event.target.value : null,
              }))
            }
          />
        </Field>
        <Field label="Lieu" htmlFor="bilan-lieu-ag">
          <Input
            id="bilan-lieu-ag"
            value={contenu.lieuAg}
            maxLength={BORNES.lieuAg}
            placeholder={"Ex.\u00a0: salle polyvalente"}
            onChange={(event) => changer((c) => ({ ...c, lieuAg: event.target.value }))}
          />
        </Field>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// L'édito
// ---------------------------------------------------------------------------

export function RubriqueEdito({ contenu, net, donnees, identite, changer }: Edition) {
  const zone = useRef<HTMLTextAreaElement>(null);
  const propose = useMemo(
    () => editoPropose(donneesRetenues(donnees, net), identite),
    [donnees, net, identite],
  );

  function reprendre() {
    changer((c) => ({ ...c, edito: propose.join("\n\n").slice(0, BORNES.edito) }));
    // Le texte est repris pour être retouché : autant y poser le curseur.
    zone.current?.focus();
  }

  return (
    <>
      <ZoneComptee
        zoneRef={zone}
        id="bilan-edito"
        label="Le mot du bureau"
        rows={12}
        value={contenu.edito}
        max={BORNES.edito}
        aide="Sautez une ligne entre deux paragraphes."
        onChange={(valeur) => changer((c) => ({ ...c, edito: valeur }))}
      />
      {net.edito === "" && (
        <div className="rounded-xl border-2 border-dashed border-brand-200 bg-brand-50/50 p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-brand-800">Texte proposé</p>
          <div className="mt-2 space-y-2 text-sm leading-6 text-slate-700">
            {propose.map((paragraphe) => (
              <p key={paragraphe}>{paragraphe}</p>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-500">
            Tant que le champ est vide, c’est ce texte que le bilan montre. Reprenez-le pour le
            retoucher, ou écrivez le vôtre.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={PenLine}
            className="mt-3"
            onClick={reprendre}
          >
            Reprendre ce texte
          </Button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Signataire" htmlFor="bilan-signataire">
          <Input
            id="bilan-signataire"
            value={contenu.signataire}
            maxLength={BORNES.signataire}
            placeholder={"Ex.\u00a0: Claire Martin"}
            onChange={(event) => changer((c) => ({ ...c, signataire: event.target.value }))}
          />
        </Field>
        <Field label="Fonction" htmlFor="bilan-fonction">
          <Input
            id="bilan-fonction"
            value={contenu.fonctionSignataire}
            maxLength={BORNES.fonctionSignataire}
            placeholder={"Ex.\u00a0: présidente"}
            onChange={(event) =>
              changer((c) => ({ ...c, fonctionSignataire: event.target.value }))
            }
          />
        </Field>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Les chiffres
// ---------------------------------------------------------------------------

/** La page « L'année en chiffres » n'en montre jamais davantage. */
const CHIFFRES_MONTRES = 6;

export function RubriqueChiffres({ contenu, net, donnees, changer, signaler }: Edition) {
  // Les chiffres de l'application seuls : ceux du bureau sont dans la liste en dessous.
  const tires = useMemo(() => chiffresCles(donnees, { ...net, chiffres: [] }), [donnees, net]);
  const ecartes = Math.max(0, contenu.chiffres.length + tires.length - CHIFFRES_MONTRES);
  const liste = operations<ChiffreSaisi>(
    (transformer) => changer((c) => ({ ...c, chiffres: transformer(c.chiffres) })),
    BORNES.chiffres.max,
  );

  return (
    <>
      <div>
        <h3 className="text-sm font-bold text-slate-900">Tirés de vos données</h3>
        <p className="mt-0.5 text-xs leading-5 text-slate-500">
          Ils viennent de vos événements, de vos adhésions et de votre comptabilité&nbsp;: ils ne se
          modifient pas ici.
        </p>
        {tires.length > 0 ? (
          <dl className="mt-3 divide-y-2 divide-slate-100 rounded-xl border-2 border-slate-200 bg-slate-50">
            {tires.map((chiffre) => (
              <div key={chiffre.libelle} className="flex items-baseline gap-3 px-3 py-2.5">
                <dt className="w-24 shrink-0 text-base font-bold tabular-nums text-slate-950 [overflow-wrap:anywhere]">
                  {chiffre.valeur}
                </dt>
                <dd className="min-w-0 text-sm leading-5 text-slate-700">
                  {chiffre.libelle}
                  {chiffre.detail && (
                    <span className="block text-xs text-slate-500">{chiffre.detail}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-3 rounded-xl border-2 border-dashed border-slate-200 px-3 py-3 text-sm leading-6 text-slate-600">
            L’application ne tire aucun chiffre de cette année&nbsp;: en dessous de quelques
            personnes ou de quelques écritures, un nombre n’est pas montré.
          </p>
        )}
      </div>

      <div>
        <h3 className="text-sm font-bold text-slate-900">Vos chiffres</h3>
        <p className="mt-0.5 text-xs leading-5 text-slate-500">
          Ce que l’application ne sait pas&nbsp;: élèves partis en sortie, parts de gâteau vendues,
          classes équipées. La page montre {CHIFFRES_MONTRES} chiffres en tout, les vôtres d’abord.
        </p>
        {contenu.chiffres.length > 0 && (
          <ul className="mt-3 space-y-3">
            {contenu.chiffres.map((chiffre, index) => (
              <Ligne
                key={chiffre.id}
                id={chiffre.id}
                index={index}
                total={contenu.chiffres.length}
                liste={liste}
                intitule={`Chiffre ${index + 1}`}
                designation={`le chiffre ${index + 1}`}
              >
                <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
                  <Field
                    label="Valeur"
                    htmlFor={`chiffre-${chiffre.id}-valeur`}
                    error={manque(signaler, chiffre.valeur)}
                  >
                    <Input
                      id={`chiffre-${chiffre.id}-valeur`}
                      value={chiffre.valeur}
                      maxLength={BORNES.chiffres.valeur}
                      placeholder={"Ex.\u00a0: 240"}
                      onChange={(event) => liste.modifier(chiffre.id, { valeur: event.target.value })}
                    />
                  </Field>
                  <Field
                    label="Ce qu’il compte"
                    htmlFor={`chiffre-${chiffre.id}-libelle`}
                    error={manque(signaler, chiffre.libelle)}
                  >
                    <Input
                      id={`chiffre-${chiffre.id}-libelle`}
                      value={chiffre.libelle}
                      maxLength={BORNES.chiffres.libelle}
                      placeholder={"Ex.\u00a0: élèves partis en classe verte"}
                      onChange={(event) =>
                        liste.modifier(chiffre.id, { libelle: event.target.value })
                      }
                    />
                  </Field>
                </div>
                <Field label="Précision (facultative)" htmlFor={`chiffre-${chiffre.id}-detail`}>
                  <Input
                    id={`chiffre-${chiffre.id}-detail`}
                    value={chiffre.detail}
                    maxLength={BORNES.chiffres.detail}
                    placeholder={"Ex.\u00a0: toutes les classes de CM1 et CM2"}
                    onChange={(event) => liste.modifier(chiffre.id, { detail: event.target.value })}
                  />
                </Field>
              </Ligne>
            ))}
          </ul>
        )}
        <div className="mt-3">
          <Ajout
            libelle="Ajouter un chiffre"
            longueur={contenu.chiffres.length}
            max={BORNES.chiffres.max}
            onAjout={() => liste.ajouter({ id: nouvelId(), valeur: "", libelle: "", detail: "" })}
          />
          {ecartes > 0 && (
            <p className="mt-1 text-xs text-slate-500">
              {ecartes > 1
                ? `Avec les vôtres, les ${ecartes} derniers chiffres tirés des données ne sont pas montrés.`
                : "Avec les vôtres, le dernier chiffre tiré des données n’est pas montré."}
            </p>
          )}
        </div>
      </div>

      <Field
        label="Nombre de familles dans l’établissement"
        htmlFor="bilan-familles"
        hint="Pour dire quelle part des familles adhère."
      >
        <Input
          id="bilan-familles"
          inputMode="numeric"
          autoComplete="off"
          className="sm:max-w-[12rem]"
          value={contenu.famillesEcole ?? ""}
          onChange={(event) => {
            // Des chiffres seulement, sans zéro en tête : le champ ne contient
            // alors jamais qu'un nombre de familles, ou rien.
            const saisi = event.target.value.replace(/\D/g, "").replace(/^0+/, "");
            const familles = saisi === "" ? null : Number(saisi);
            if (familles !== null && familles > BORNES.famillesEcole) return;
            changer((c) => ({ ...c, famillesEcole: familles }));
          }}
        />
      </Field>
    </>
  );
}

// ---------------------------------------------------------------------------
// Les temps forts
// ---------------------------------------------------------------------------

function LigneTempsFort({
  item,
  index,
  total,
  liste,
  signaler,
}: {
  item: TempsFortSaisi;
  index: number;
  total: number;
  liste: Liste<TempsFortSaisi>;
  signaler: boolean;
}) {
  const toast = useToast();
  const fichier = useRef<HTMLInputElement>(null);
  const [envoi, setEnvoi] = useState(false);
  const prefixe = `temps-fort-${item.id}`;

  async function deposer(photo: File) {
    setEnvoi(true);
    try {
      liste.modifier(item.id, { photo: await uploadMedia(photo) });
    } catch (error) {
      toast((error as Error).message, "error");
    } finally {
      setEnvoi(false);
      if (fichier.current) fichier.current.value = "";
    }
  }

  return (
    <Ligne
      id={item.id}
      index={index}
      total={total}
      liste={liste}
      intitule={`Temps fort ${index + 1}`}
      designation={`le temps fort ${index + 1}`}
    >
      {/* Le titre sur toute la largeur : à côté de la date, il serait coupé. */}
      <Field label="Titre" htmlFor={`${prefixe}-titre`} error={manque(signaler, item.titre)}>
        <Input
          id={`${prefixe}-titre`}
          value={item.titre}
          maxLength={BORNES.tempsForts.titre}
          placeholder={"Ex.\u00a0: La kermesse"}
          onChange={(event) => liste.modifier(item.id, { titre: event.target.value })}
        />
      </Field>
      <Field
        label="Date"
        htmlFor={`${prefixe}-date`}
        hint="Écrite comme on la dirait."
        className="sm:max-w-[16rem]"
      >
        <Input
          id={`${prefixe}-date`}
          value={item.date}
          maxLength={BORNES.tempsForts.date}
          placeholder="Samedi 13 juin"
          onChange={(event) => liste.modifier(item.id, { date: event.target.value })}
        />
      </Field>
      <ZoneComptee
        id={`${prefixe}-texte`}
        label="Ce qui s’est passé"
        rows={4}
        value={item.texte}
        max={BORNES.tempsForts.texte}
        placeholder="Deux ou trois phrases, comme on le raconterait à un parent qui n’y était pas."
        onChange={(valeur) => liste.modifier(item.id, { texte: valeur })}
      />
      <div className="flex flex-wrap items-center gap-2">
        {item.photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.photo}
            alt=""
            className="h-16 w-24 shrink-0 rounded-lg border-2 border-slate-200 object-cover"
          />
        )}
        {/* Hors du parcours au clavier : c'est le bouton voisin qui l'ouvre. */}
        <input
          ref={fichier}
          type="file"
          accept=".jpg,.jpeg,.png,.webp"
          className="hidden"
          tabIndex={-1}
          aria-label={`Photo du temps fort ${index + 1}`}
          onChange={(event) => {
            const photo = event.target.files?.[0];
            if (photo) void deposer(photo);
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          icon={ImagePlus}
          loading={envoi}
          onClick={() => fichier.current?.click()}
        >
          {item.photo ? "Remplacer la photo" : "Ajouter une photo"}
        </Button>
        {item.photo && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            icon={X}
            aria-label={`Retirer la photo du temps fort ${index + 1}`}
            onClick={() => liste.modifier(item.id, { photo: null })}
          >
            Retirer la photo
          </Button>
        )}
      </div>
    </Ligne>
  );
}

export function RubriqueTempsForts({ contenu, net, donnees, identite, changer, signaler }: Edition) {
  const liste = operations<TempsFortSaisi>(
    (transformer) => changer((c) => ({ ...c, tempsForts: transformer(c.tempsForts) })),
    BORNES.tempsForts.max,
  );
  const vide = contenu.tempsForts.length === 0;
  // Ce que l'application raconterait seule, que la rubrique soit montrée ou non.
  const propositions = useMemo(
    () =>
      vide
        ? composerBilan(donnees, { ...net, masquees: [] }, identite).flatMap((page) =>
            page.type === "tempsForts" ? page.items.filter((item) => item.propose) : [],
          )
        : [],
    [vide, donnees, net, identite],
  );
  const photos = contenu.tempsForts.filter((item) => item.photo).length;

  function partirDesPropositions() {
    liste.ajouter(
      ...propositions.map((item) => ({
        id: nouvelId(),
        titre: item.titre.slice(0, BORNES.tempsForts.titre),
        date: item.date.slice(0, BORNES.tempsForts.date),
        texte: item.texte.slice(0, BORNES.tempsForts.texte),
        photo: null,
      })),
    );
  }

  return (
    <>
      {propositions.length > 0 && (
        <div className="rounded-xl border-2 border-dashed border-brand-200 bg-brand-50/50 p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-brand-800">
            {propositions.length > 1
              ? `${propositions.length} temps forts proposés`
              : "Un temps fort proposé"}
          </p>
          <ul className="mt-2 space-y-1 text-sm leading-6 text-slate-700">
            {propositions.map((item) => (
              <li key={`${item.titre}-${item.date}`} className="[overflow-wrap:anywhere]">
                <span className="font-semibold text-slate-900">{item.titre}</span>
                {item.date && <span className="text-slate-500"> · {item.date}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-5 text-slate-500">
            Tirés de vos fiches d’événements, ils sont montrés tant que la liste est vide.
            Recopiez-les pour les raconter avec vos mots.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={Sparkles}
            className="mt-3"
            onClick={partirDesPropositions}
          >
            Partir des propositions
          </Button>
        </div>
      )}

      {!vide && (
        <ul className="space-y-3">
          {contenu.tempsForts.map((item, index) => (
            <LigneTempsFort
              key={item.id}
              item={item}
              index={index}
              total={contenu.tempsForts.length}
              liste={liste}
              signaler={signaler}
            />
          ))}
        </ul>
      )}

      <Ajout
        libelle="Ajouter un temps fort"
        longueur={contenu.tempsForts.length}
        max={BORNES.tempsForts.max}
        onAjout={() =>
          liste.ajouter({ id: nouvelId(), titre: "", date: "", texte: "", photo: null })
        }
      />

      <div
        className={cn(
          "rounded-xl border-2 p-3 sm:p-4",
          photos > 0 && !contenu.photoConsent
            ? "border-sand-300 bg-sand-50"
            : "border-slate-200 bg-white",
        )}
      >
        <Case
          id="bilan-photo-consent"
          checked={contenu.photoConsent}
          onChange={(coche) => changer((c) => ({ ...c, photoConsent: coche }))}
        >
          <strong className="font-bold text-slate-950">
            Les personnes photographiées ont donné leur accord à la diffusion.
          </strong>{" "}
          Pour les enfants, celui de leurs parents (droit à l’image). Tant que cette case n’est pas
          cochée, le bilan n’affiche aucune photo.
        </Case>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Le fil de l'année
// ---------------------------------------------------------------------------

export function RubriqueFil({ contenu, donnees, changer }: Edition) {
  const ecartees = new Set(contenu.evenementsMasques);
  // Seules comptent celles de la liste : un identifiant resté d'une manifestation
  // supprimée depuis n'écarte plus rien.
  const nombreEcartees = donnees.evenements.filter((evenement) => ecartees.has(evenement.id)).length;
  // Le schéma borne la liste des manifestations écartées.
  const complet = contenu.evenementsMasques.length >= BORNES.evenementsMasques;

  function montrer(id: string, montree: boolean) {
    changer((c) => {
      const sansElle = c.evenementsMasques.filter((autre) => autre !== id);
      return { ...c, evenementsMasques: montree ? sansElle : [...sansElle, id] };
    });
  }

  return (
    <>
      <p className="text-sm leading-6 text-slate-600">
        Cochée, la manifestation figure au bilan. Décochée, elle n’y compte plus comme
        manifestation&nbsp;: ni dans le fil, ni dans le nombre de manifestations, ni dans les
        classements. Ce qu’elle a mobilisé reste dans le total des bénévoles et dans les
        comptes de l’année.
      </p>
      <ul className="divide-y-2 divide-slate-100 rounded-xl border-2 border-slate-200">
        {donnees.evenements.map((evenement) => {
          const montree = !ecartees.has(evenement.id);
          return (
            <li key={evenement.id} className="px-3 py-2.5">
              <Case
                id={`fil-${evenement.id}`}
                checked={montree}
                disabled={montree && complet}
                onChange={(coche) => montrer(evenement.id, coche)}
              >
                <span className="mr-2 tabular-nums text-slate-500">
                  {formatShortDate(evenement.date)}
                </span>
                <span className={cn("font-semibold", montree ? "text-slate-900" : "text-slate-400 line-through")}>
                  {evenement.titre}
                </span>
              </Case>
            </li>
          );
        })}
      </ul>
      {nombreEcartees > 0 && (
        <p className="text-xs text-slate-500">
          {nombreEcartees > 1
            ? `${nombreEcartees} manifestations écartées du fil.`
            : "Une manifestation écartée du fil."}
        </p>
      )}
    </>
  );
}
