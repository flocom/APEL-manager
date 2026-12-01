"use client";

import {
  ChevronDown,
  Circle,
  CircleCheck,
  Info,
  Presentation,
  Save,
  TriangleAlert,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type MouseEvent,
} from "react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, Select, buttonClasses } from "@/components/ui";
import {
  composerBilan,
  conseils,
  matiere,
  type Conseil,
  type PageBilan,
} from "@/lib/bilan/composition";
import { sourceDesChiffres } from "@/lib/bilan/source";
import {
  BILAN_SECTION_LABELS,
  type BilanContenu,
  type BilanDonnees,
  type BilanVue,
} from "@/lib/bilan/types";
import { api, ApiError } from "@/lib/client";
import { formatLongDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

import { Rubrique, nettoyer, type Edition, type RubriqueId } from "./editeur-outils";
import {
  RubriqueChiffres,
  RubriqueEdito,
  RubriqueFil,
  RubriqueTempsForts,
  RubriqueUne,
} from "./editeur-recit";
import {
  RubriqueActions,
  RubriqueEquipe,
  RubriqueGel,
  RubriqueMerci,
  RubriquePages,
  RubriqueProjets,
} from "./editeur-suite";
import { PageDuBilan } from "./pages";

/**
 * L'éditeur du bilan de l'année : le formulaire à gauche, le journal à droite.
 *
 * L'aperçu n'attend pas l'enregistrement. Il est recomposé à chaque frappe par
 * les mêmes fonctions que la présentation (`composerBilan`) : ce que le bureau
 * voit ici est ce qui sera projeté. Rien n'est validé dans le navigateur — le
 * serveur est seul juge — mais les champs sont bornés comme le schéma, pour
 * qu'on ne puisse pas écrire un texte que l'enregistrement refuserait.
 */

/*
 * Une rubrique qui règle une page du journal porte le nom de cette page
 * (`BILAN_SECTION_LABELS`) : le formulaire et l'aperçu parlent ainsi de la
 * même chose avec les mêmes mots.
 */
const RUBRIQUES: Record<RubriqueId, { titre: string; aide: string }> = {
  une: {
    titre: BILAN_SECTION_LABELS.une,
    aide: "Le grand titre, la phrase qui l’accompagne, la date et le lieu de l’assemblée.",
  },
  edito: {
    titre: BILAN_SECTION_LABELS.edito,
    aide: "Le mot du bureau, en ouverture. C’est la page que l’on écoute.",
  },
  chiffres: {
    titre: "Les chiffres",
    aide: "Les nombres à retenir de l’année\u00a0: ceux que l’application connaît, et ceux que vous ajoutez.",
  },
  tempsForts: {
    titre: BILAN_SECTION_LABELS.tempsForts,
    aide: "Deux ou trois moments racontés avec vos mots, avec une photo si vous en avez une.",
  },
  fil: {
    titre: BILAN_SECTION_LABELS.agenda,
    aide: "Les manifestations de l’année, dans l’ordre. Décochez celles qui n’y ont pas leur place\u00a0: une sortie interne, un doublon.",
  },
  actions: {
    titre: BILAN_SECTION_LABELS.actions,
    aide: "Où est allé l’argent\u00a0: les sorties, le matériel, les projets payés pour les élèves et pour l’école.",
  },
  equipe: {
    titre: BILAN_SECTION_LABELS.equipe,
    aide: "Celles et ceux qui font vivre l’association, avec leur fonction.",
  },
  projets: {
    titre: BILAN_SECTION_LABELS.projets,
    aide: "Deux ou trois projets\u00a0: une assemblée se termine sur ce qui vient.",
  },
  merci: {
    titre: "Remerciements",
    aide: "Le mot de la dernière page, avant l’invitation à rejoindre l’association.",
  },
  pages: {
    titre: "Les pages",
    aide: "Décochez une rubrique pour la retirer du bilan. La une et la dernière page restent.",
  },
  gel: {
    titre: "Chiffres figés",
    aide: "Arrêter les chiffres à une date, pour que le bilan présenté ne change plus.",
  },
};

const ORDRE = Object.keys(RUBRIQUES) as RubriqueId[];

/** La rubrique où se corrige chaque champ que le serveur peut refuser. */
const RUBRIQUE_DU_CHAMP: Record<keyof BilanContenu, RubriqueId> = {
  manchette: "une",
  chapo: "une",
  dateAg: "une",
  lieuAg: "une",
  edito: "edito",
  signataire: "edito",
  fonctionSignataire: "edito",
  chiffres: "chiffres",
  famillesEcole: "chiffres",
  tempsForts: "tempsForts",
  photoConsent: "tempsForts",
  evenementsMasques: "fil",
  actions: "actions",
  equipe: "equipe",
  projets: "projets",
  remerciements: "merci",
  masquees: "pages",
};

/** Les rubriques que désigne un refus du serveur (`{ error, issues }`). */
function rubriquesFautives(corps: unknown): RubriqueId[] {
  if (!corps || typeof corps !== "object" || !("issues" in corps)) return [];
  const { issues } = corps;
  if (!issues || typeof issues !== "object") return [];
  const trouvees = new Set<RubriqueId>();
  for (const champ of Object.keys(issues)) {
    if (champ in RUBRIQUE_DU_CHAMP) {
      trouvees.add(RUBRIQUE_DU_CHAMP[champ as keyof BilanContenu]);
    }
  }
  return ORDRE.filter((id) => trouvees.has(id));
}

/** Une page porte-t-elle un texte que l'application a écrit à la place du bureau ? */
function textePropose(page: PageBilan): boolean {
  if (page.type === "une" || page.type === "edito") return page.propose;
  if (page.type === "tempsForts") return page.items.some((item) => item.propose);
  return false;
}

type Question =
  | { type: "annee"; cible: string }
  | { type: "figer" }
  | { type: "suivre" }
  | null;

// ---------------------------------------------------------------------------
// Blocs
// ---------------------------------------------------------------------------

function EtatEnregistrement({
  modifie,
  enregistreLe,
}: {
  modifie: boolean;
  enregistreLe: string | null;
}) {
  if (modifie) {
    return (
      <span className="inline-flex items-center gap-2 font-semibold text-sand-800">
        <span className="h-2 w-2 shrink-0 rounded-full bg-sand-500" aria-hidden="true" />
        Modifications non enregistrées
      </span>
    );
  }
  return (
    <span className="text-slate-600">
      {enregistreLe
        ? `Enregistré le ${formatLongDateTime(enregistreLe)}`
        : "Rien n’est encore enregistré pour cette année."}
    </span>
  );
}

/** Ce que l'année a laissé dans l'application, dit simplement. Rien quand elle est riche. */
function BandeauMatiere({ etat }: { etat: "riche" | "mince" | "vide" }) {
  if (etat === "riche") return null;
  return (
    <p
      role="note"
      className="flex gap-3 rounded-2xl border-2 border-sand-200 bg-sand-50 px-4 py-3 text-sm leading-6 text-sand-900"
    >
      <Info className="mt-0.5 h-5 w-5 shrink-0 text-sand-600" aria-hidden="true" />
      <span className="min-w-0">
        {etat === "mince" ? (
          <>
            L’application a peu de traces de cette année. Le bilan s’appuie davantage sur vos
            textes&nbsp;: les pages sans matière ne sont pas montrées, et aucun chiffre n’est
            inventé.
          </>
        ) : (
          <>
            L’application n’a pas de trace de cette année. Le bilan tient alors sur ce que vous
            écrivez&nbsp;: l’édito, les temps forts que vous racontez, l’équipe et la suite. Les
            pages sans matière ne sont pas montrées, et aucun chiffre n’est inventé.
          </>
        )}
      </span>
    </p>
  );
}

function LigneConseil({ conseil }: { conseil: Conseil }) {
  const urgent = conseil.important === true && !conseil.fait;
  const Icone = conseil.fait ? CircleCheck : urgent ? TriangleAlert : Circle;
  return (
    <li className="flex gap-3">
      <Icone
        className={cn(
          "mt-0.5 h-5 w-5 shrink-0",
          conseil.fait ? "text-sea-600" : urgent ? "text-coral-600" : "text-slate-300",
        )}
        aria-hidden="true"
      />
      <div className="min-w-0">
        <p className={cn("text-sm font-bold", conseil.fait ? "text-slate-600" : "text-slate-950")}>
          <span className="sr-only">
            {conseil.fait ? "Fait\u00a0: " : urgent ? "À régler avant de présenter\u00a0: " : "À faire\u00a0: "}
          </span>
          {conseil.titre}
        </p>
        <p className="text-sm leading-6 text-slate-600">{conseil.detail}</p>
      </div>
    </li>
  );
}

/** « Pour que le bilan porte » : ce qui est fait, ce qui reste, recalculé à chaque frappe. */
function BlocConseils({
  liste,
  ouvert,
  onBascule,
}: {
  liste: Conseil[];
  ouvert: boolean;
  onBascule: (ouvert: boolean) => void;
}) {
  const faits = liste.filter((conseil) => conseil.fait).length;
  return (
    <details
      open={ouvert}
      onToggle={(event) => onBascule(event.currentTarget.open)}
      className="group rounded-2xl border-2 border-brand-200 bg-white"
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3.5 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-500/25 sm:px-5 [&::-webkit-details-marker]:hidden">
        <h2 className="min-w-0 flex-1 text-base font-bold text-slate-950">
          Pour que le bilan porte
        </h2>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-brand-800">
          {faits} sur {liste.length}
        </span>
        <ChevronDown
          className="h-5 w-5 shrink-0 text-slate-400 transition-transform duration-150 group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <ul className="space-y-3 border-t-2 border-slate-100 px-4 py-4 sm:px-5">
        {liste.map((conseil) => (
          <LigneConseil key={conseil.id} conseil={conseil} />
        ))}
      </ul>
    </details>
  );
}

// ---------------------------------------------------------------------------
// L'éditeur
// ---------------------------------------------------------------------------

export function BilanEditeur({
  bilan,
  annees,
}: {
  bilan: BilanVue;
  annees: { annee: string; prepare: boolean }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const { annee, identite } = bilan;

  const [contenu, setContenu] = useState(bilan.contenu);
  // L'image du dernier contenu enregistré : toute différence est une modification.
  const [enregistre, setEnregistre] = useState(() => JSON.stringify(bilan.contenu));
  const [version, setVersion] = useState(bilan.version);
  const [enregistreLe, setEnregistreLe] = useState(bilan.enregistreLe);
  const [donnees, setDonnees] = useState<BilanDonnees>(bilan.donnees);
  const [figeLe, setFigeLe] = useState(bilan.figeLe);

  const [enCours, setEnCours] = useState(false);
  const [gelEnCours, setGelEnCours] = useState(false);
  const [signaler, setSignaler] = useState(false);
  const [fautives, setFautives] = useState<readonly RubriqueId[]>([]);
  const [ouvertes, setOuvertes] = useState<ReadonlySet<RubriqueId>>(
    () => new Set<RubriqueId>(["une", "edito"]),
  );
  const [conseilsOuverts, setConseilsOuverts] = useState(true);
  const [question, setQuestion] = useState<Question>(null);
  const [anneeChoisie, setAnneeChoisie] = useState(annee);
  const [enRoute, demarrer] = useTransition();
  /** Levé quand on recharge exprès après un conflit : l'avertissement serait de trop. */
  const sansAvertir = useRef(false);

  const modifie = useMemo(() => JSON.stringify(contenu) !== enregistre, [contenu, enregistre]);
  const net = useMemo(() => nettoyer(contenu), [contenu]);
  const pages = useMemo(() => composerBilan(donnees, net, identite), [donnees, net, identite]);
  // Deux pages d'une même rubrique (le fil, les temps forts) : leur rang les distingue.
  const cles = useMemo(() => {
    const rangs = new Map<string, number>();
    return pages.map((page) => {
      const rang = rangs.get(page.section) ?? 0;
      rangs.set(page.section, rang + 1);
      return `${page.section}-${rang}`;
    });
  }, [pages]);
  const aFaire = useMemo(() => conseils(donnees, net), [donnees, net]);
  const source = sourceDesChiffres(donnees, figeLe);
  const adresse = `/bilan/${annee}`;

  // La plus récente d'abord, et l'année affichée toujours dans la liste.
  const choix = useMemo(() => {
    const liste = annees.some((entree) => entree.annee === annee)
      ? annees
      : [...annees, { annee, prepare: false }];
    return [...liste].sort((a, b) => b.annee.localeCompare(a.annee));
  }, [annees, annee]);

  // Fermer l'onglet ou recharger perdrait ce qui n'est pas enregistré.
  useEffect(() => {
    if (!modifie) return;
    function avertir(event: BeforeUnloadEvent) {
      if (sansAvertir.current) return;
      event.preventDefault();
      // Chrome n'affiche son avertissement que si `returnValue` est renseigné.
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", avertir);
    return () => window.removeEventListener("beforeunload", avertir);
  }, [modifie]);

  // Stable : le dialogue reprend le clavier chaque fois que sa fermeture change.
  const fermerLaQuestion = useCallback(() => setQuestion(null), []);

  function basculer(id: RubriqueId, ouverte: boolean) {
    setOuvertes((actuelles) => {
      if (actuelles.has(id) === ouverte) return actuelles;
      const suivantes = new Set(actuelles);
      if (ouverte) suivantes.add(id);
      else suivantes.delete(id);
      return suivantes;
    });
  }

  /** Enregistre les textes. Rend vrai si le serveur les a pris. */
  async function enregistrer(): Promise<boolean> {
    if (enCours) return false;
    setEnCours(true);
    // On note ce qui part : une frappe pendant l'envoi reste une modification.
    const envoye = contenu;
    try {
      const reponse = await api<{ ok: true; version: number; enregistreLe: string }>(
        `/api/communication/bilan/${annee}`,
        { method: "PUT", body: { contenu: envoye, version } },
      );
      setVersion(reponse.version);
      setEnregistreLe(reponse.enregistreLe);
      setEnregistre(JSON.stringify(envoye));
      setSignaler(false);
      setFautives([]);
      toast("Bilan enregistré.");
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        toast(error.message, "error", {
          label: "Recharger",
          onClick: () => {
            sansAvertir.current = true;
            window.location.reload();
          },
        });
      } else if (error instanceof ApiError && error.status === 400) {
        const refusees = rubriquesFautives(error.body);
        setSignaler(true);
        setFautives(refusees);
        // Le champ à corriger doit être sous les yeux, pas dans une rubrique repliée.
        setOuvertes((actuelles) => new Set([...actuelles, ...refusees]));
        toast(
          refusees.length > 0
            ? `${error.message.replace(/\.$/, "")}. À vérifier\u00a0: ${refusees
                .map((id) => `«\u00a0${RUBRIQUES[id].titre}\u00a0»`)
                .join(", ")}.`
            : error.message,
          "error",
        );
      } else {
        toast(error instanceof Error ? error.message : "Une erreur est survenue.", "error");
      }
      return false;
    } finally {
      setEnCours(false);
    }
  }

  /**
   * « Présenter » est un lien ordinaire tant que tout est enregistré. Sinon on
   * enregistre d'abord : la présentation lit le bilan sur le serveur, elle
   * montrerait l'ancienne version.
   */
  async function presenter(event: MouseEvent<HTMLAnchorElement>) {
    if (!modifie) return;
    event.preventDefault();
    // L'onglet est ouvert dans le geste du clic : ouvert après l'attente du
    // serveur, le navigateur le bloquerait comme une fenêtre intempestive.
    const onglet = window.open("", "_blank");
    const pris = await enregistrer();
    if (!pris) {
      onglet?.close();
      return;
    }
    if (onglet) {
      onglet.opener = null;
      onglet.location.href = adresse;
    } else {
      toast("Cliquez de nouveau sur «\u00a0Présenter\u00a0» pour ouvrir le bilan.");
    }
  }

  function partir(cible: string) {
    setAnneeChoisie(cible);
    demarrer(() => router.push(`/dashboard/communication/bilan/${cible}`));
  }

  function choisirAnnee(cible: string) {
    if (cible === annee) return;
    if (modifie) setQuestion({ type: "annee", cible });
    else partir(cible);
  }

  /** Fige les chiffres ou les rend aux données ; la réponse porte ceux à afficher. */
  async function reglerLeGel(figer: boolean) {
    setGelEnCours(true);
    try {
      const reponse = await api<{ ok: true; figeLe: string | null; donnees: BilanDonnees }>(
        `/api/communication/bilan/${annee}/chiffres`,
        { method: "POST", body: { figer } },
      );
      setDonnees(reponse.donnees);
      setFigeLe(reponse.figeLe);
      setQuestion(null);
      toast(
        figer
          ? "Chiffres figés\u00a0: le bilan ne suivra plus les données."
          : "Le bilan suit de nouveau les données.",
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : "Une erreur est survenue.", "error");
    } finally {
      setGelEnCours(false);
    }
  }

  const edition: Edition = { contenu, net, donnees, identite, changer: setContenu, signaler };
  const merciParDefaut = pages.find((page) => page.type === "merci")?.texte ?? "";

  const corps: Record<RubriqueId, React.ReactNode> = {
    une: <RubriqueUne {...edition} />,
    edito: <RubriqueEdito {...edition} />,
    chiffres: <RubriqueChiffres {...edition} />,
    tempsForts: <RubriqueTempsForts {...edition} />,
    // Sans manifestation, il n'y a pas de fil à régler.
    fil: donnees.evenements.length > 0 ? <RubriqueFil {...edition} /> : null,
    actions: <RubriqueActions {...edition} />,
    equipe: <RubriqueEquipe {...edition} />,
    projets: <RubriqueProjets {...edition} />,
    merci: <RubriqueMerci {...edition} parDefaut={merciParDefaut} />,
    pages: <RubriquePages {...edition} />,
    gel: (
      <RubriqueGel
        mention={figeLe ? source : null}
        occupe={gelEnCours}
        onFiger={() => setQuestion({ type: "figer" })}
        onSuivre={() => setQuestion({ type: "suivre" })}
      />
    ),
  };


  return (
    <div className="space-y-6">
      {/* Barre du haut -------------------------------------------------- */}
      <Card className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <label htmlFor="bilan-annee" className="shrink-0 text-sm font-semibold text-slate-700">
            Année
          </label>
          <Select
            id="bilan-annee"
            className="sm:w-auto"
            value={anneeChoisie}
            disabled={enRoute}
            onChange={(event) => choisirAnnee(event.target.value)}
          >
            {choix.map((entree) => (
              <option key={entree.annee} value={entree.annee}>
                {entree.prepare ? `${entree.annee} · préparé` : entree.annee}
              </option>
            ))}
          </Select>
        </div>
        <p className="min-w-0 basis-full text-sm sm:flex-1 sm:basis-0" aria-live="polite">
          <EtatEnregistrement modifie={modifie} enregistreLe={enregistreLe} />
        </p>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Button
            type="button"
            icon={Save}
            className="flex-1 sm:flex-none"
            loading={enCours}
            disabled={!modifie}
            onClick={() => void enregistrer()}
          >
            Enregistrer
          </Button>
          <a
            href={adresse}
            target="_blank"
            rel="noopener"
            className={cn(buttonClasses("outline"), "flex-1 sm:flex-none")}
            onClick={(event) => void presenter(event)}
          >
            <Presentation className="h-4 w-4" aria-hidden="true" />
            Présenter
            <span className="sr-only"> (nouvel onglet)</span>
          </a>
        </div>
      </Card>

      <div className="xl:flex xl:items-start xl:gap-6">
        {/* Formulaire --------------------------------------------------- */}
        <div className="min-w-0 shrink-0 space-y-4 xl:w-[30rem]">
          <BandeauMatiere etat={matiere(donnees)} />
          <BlocConseils liste={aFaire} ouvert={conseilsOuverts} onBascule={setConseilsOuverts} />

          {ORDRE.map((id) =>
            corps[id] === null ? null : (
              <Rubrique
                key={id}
                id={id}
                titre={RUBRIQUES[id].titre}
                aide={RUBRIQUES[id].aide}
                ouverte={ouvertes.has(id)}
                onBascule={basculer}
                marque={fautives.includes(id) ? <Badge color="red">À corriger</Badge> : undefined}
              >
                {corps[id]}
              </Rubrique>
            ),
          )}

          {/* Le formulaire est long : on doit pouvoir enregistrer arrivé en bas,
              sans remonter jusqu'à la barre. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
            <Button
              type="button"
              icon={Save}
              loading={enCours}
              disabled={!modifie}
              onClick={() => void enregistrer()}
            >
              Enregistrer
            </Button>
            <p className="min-w-0 text-sm">
              <EtatEnregistrement modifie={modifie} enregistreLe={enregistreLe} />
            </p>
          </div>
        </div>

        {/* Aperçu ------------------------------------------------------- */}
        <section
          aria-labelledby="bilan-apercu"
          // Sur grand écran la colonne défile seule : elle doit pouvoir
          // recevoir le clavier pour qu'on la parcoure sans souris.
          tabIndex={0}
          className="mt-8 min-w-0 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-500/25 xl:sticky xl:top-6 xl:mt-0 xl:max-h-[calc(100vh-3rem)] xl:flex-1 xl:overflow-y-auto xl:pr-1"
        >
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="bilan-apercu" className="text-base font-bold text-slate-950">
              Aperçu
            </h2>
            <p className="text-sm text-slate-500">
              {pages.length} {pages.length > 1 ? "pages" : "page"} · {source}
            </p>
          </div>
          <ol className="space-y-5">
            {pages.map((page, index) => (
              <li key={cles[index]}>
                <p className="mb-1.5 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
                  <span>
                    Page {page.folio} · {page.rubrique}
                  </span>
                  {textePropose(page) && <Badge color="amber">Texte proposé</Badge>}
                </p>
                {/* Un filet, sans arrondi ni ombre : c'est une feuille de journal. */}
                <div className="border border-slate-300">
                  <PageDuBilan page={page} identite={identite} annee={annee} source={source} />
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <ConfirmDialog
        open={question?.type === "annee"}
        title={"Quitter sans enregistrer\u00a0?"}
        description={`Les modifications du bilan ${annee} qui ne sont pas enregistrées seront perdues.`}
        confirmLabel="Quitter sans enregistrer"
        onCancel={fermerLaQuestion}
        onConfirm={() => {
          if (question?.type !== "annee") return;
          const { cible } = question;
          setQuestion(null);
          partir(cible);
        }}
      />
      <ConfirmDialog
        open={question?.type === "figer"}
        title={"Figer les chiffres du bilan\u00a0?"}
        description="Le bilan gardera les chiffres d’aujourd’hui, même si une écriture ou une inscription est saisie plus tard. Vous pourrez de nouveau suivre les données quand vous le voudrez."
        confirmLabel="Figer les chiffres"
        loading={gelEnCours}
        onCancel={fermerLaQuestion}
        onConfirm={() => void reglerLeGel(true)}
      />
      <ConfirmDialog
        open={question?.type === "suivre"}
        title={"Suivre de nouveau les données\u00a0?"}
        description={`${figeLe ? source : "Chiffres arrêtés"}\u00a0: ils seront remplacés par ceux d’aujourd’hui, et ne pourront pas être retrouvés.`}
        confirmLabel="Suivre les données"
        loading={gelEnCours}
        onCancel={fermerLaQuestion}
        onConfirm={() => void reglerLeGel(false)}
      />
    </div>
  );
}
