import { fr } from "date-fns/locale";
import { formatInTimeZone } from "date-fns-tz";

import { APP_TIMEZONE } from "@/lib/dates";

import { dateEnLettres } from "./source";
import {
  BILAN_SECTION_LABELS,
  BILAN_SECTIONS_FIXES,
  type BilanCategorie,
  type BilanContenu,
  type BilanDonnees,
  type BilanEvenement,
  type BilanIdentite,
  type BilanSectionId,
} from "./types";

/**
 * Compose le bilan : décide des pages, de leur ordre et de ce qu'elles disent.
 *
 * C'est ici que le bilan s'adapte à ce que l'année a laissé dans
 * l'application. La règle tient en trois points :
 *
 *  1. Une page n'existe que si elle a de quoi dire. Trois écritures validées
 *     ne font pas un rapport financier ; deux bénévoles inscrits ne font pas
 *     un graphique. En dessous d'un seuil, la page s'efface.
 *  2. Quand les chiffres manquent, le bilan ne les remplace pas par d'autres
 *     chiffres : il s'appuie sur ce qui est vrai sans eux — ce à quoi sert
 *     l'association, ce que le bureau veut dire, qui la fait vivre, comment la
 *     rejoindre. Ces pages-là existent toujours.
 *  3. Tout texte que le bureau n'a pas écrit est proposé, jamais imposé : il
 *     est marqué comme tel dans l'éditeur, et s'efface dès qu'on écrit le sien.
 *
 * Fonctions pures : le serveur compose la présentation, le navigateur recompose
 * l'aperçu à chaque frappe, et les deux donnent la même chose.
 */

// ---------------------------------------------------------------------------
// Seuils
// ---------------------------------------------------------------------------

/** En dessous, un nombre de personnes n'est pas un chiffre à projeter. */
const SEUIL_PERSONNES = 5;
/** Écritures validées à partir desquelles les comptes se présentent. */
const SEUIL_ECRITURES = 3;
/** Lignes d'un classement lisibles depuis le fond d'une salle. */
const LIGNES_CLASSEMENT = 6;

// ---------------------------------------------------------------------------
// Formats
// ---------------------------------------------------------------------------

const NOMBRE = new Intl.NumberFormat("fr-FR");
const EUROS_RONDS = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});

export function nombre(valeur: number): string {
  return NOMBRE.format(valeur);
}

/** « 11 043 € » : à l'écran d'une salle, les centimes sont du bruit. */
export function eurosRonds(cents: number): string {
  const euros = eurosEntiers(Math.abs(cents));
  const montant = EUROS_RONDS.format(euros);
  return cents < 0 && euros > 0 ? `−\u00a0${montant}` : montant;
}

function eurosEntiers(cents: number): number {
  return Math.round(cents / 100);
}

/**
 * L'écart entre deux montants, tel qu'il se lira à l'écran, en centimes.
 *
 * La soustraction se fait sur les euros déjà arrondis, pas sur les centimes :
 * « 11 043 € » moins « 8 989 € » doit donner « 2 054 € », même si le calcul au
 * centime près arrondirait à 2 055. Une salle qui refait l'opération de tête
 * et trouve un euro d'écart ne croit plus le reste de la page.
 */
function ecartAffiche(recettesCents: number, depensesCents: number): number {
  return (eurosEntiers(recettesCents) - eurosEntiers(depensesCents)) * 100;
}

/** « + 1 240 € » ou « − 85 € » : le signe se lit, il ne se devine pas à la couleur. */
export function eurosSignes(cents: number): string {
  const montant = EUROS_RONDS.format(Math.round(Math.abs(cents) / 100));
  if (Math.round(cents / 100) === 0) return montant;
  return `${cents > 0 ? "+" : "−"} ${montant}`;
}

function pluriel(n: number, singulier: string, plurielForme = `${singulier}s`): string {
  return n > 1 ? plurielForme : singulier;
}

function heuresLisibles(heures: number): string {
  const arrondi = Math.round(heures);
  return `${nombre(arrondi)} ${pluriel(arrondi, "heure")}`;
}

function mois(date: string): string {
  return formatInTimeZone(new Date(date), APP_TIMEZONE, "MMMM", { locale: fr });
}

function jourCourt(date: string): { jour: string; mois: string } {
  const instant = new Date(date);
  return {
    jour: formatInTimeZone(instant, APP_TIMEZONE, "d", { locale: fr }),
    mois: formatInTimeZone(instant, APP_TIMEZONE, "MMM", { locale: fr }).replace(".", ""),
  };
}

function couper(texte: string, max: number): string {
  const propre = texte.replace(/\s+/g, " ").trim();
  if (propre.length <= max) return propre;
  const tronque = propre.slice(0, max);
  const fin = Math.max(tronque.lastIndexOf(". "), tronque.lastIndexOf(" "));
  return `${tronque.slice(0, fin > max * 0.6 ? fin : max).replace(/[\s,;:.]+$/, "")}…`;
}

function majuscule(texte: string): string {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** Écart d'une année sur l'autre : « 11 de plus qu'en 2024-2025 ». */
function ecart(actuel: number, avant: number, annee: string): string {
  if (avant <= 0) return "";
  const delta = actuel - avant;
  if (delta === 0) return `autant qu’en ${annee}`;
  return `${nombre(Math.abs(delta))} de ${delta > 0 ? "plus" : "moins"} qu’en ${annee}`;
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

/** Les pictogrammes que les pages savent dessiner (`components/bilan/pictos.tsx`). */
export type PictoId =
  | "personne"
  | "foyer"
  | "fanion"
  | "euro"
  | "horloge"
  | "bulle"
  | "coche"
  | "portevoix"
  | "fanions"
  | "crayon"
  | "coeur"
  | "etoile";

export interface ChiffreCle {
  valeur: string;
  libelle: string;
  detail: string;
  /** Tiré des données de l'application, ou ajouté par le bureau. */
  source: "donnees" | "bureau";
  /** L'image qui l'accompagne : une étoile pour un chiffre ajouté par le bureau. */
  picto: PictoId;
}

/**
 * Une quantité montrée en silhouettes. Au-delà de soixante, une silhouette en
 * vaut plusieurs : cent quatre-vingts bonshommes ne se comptent plus, ils
 * font une tache.
 */
export interface Silhouettes {
  pleines: number;
  /** Silhouettes en clair à la suite : le reste d'un tout (les autres familles). */
  claires: number;
  /** Ce que vaut une silhouette. */
  unite: number;
}

function silhouettes(compte: number, total = compte): Silhouettes {
  const unite = [1, 2, 5, 10, 20, 50].find((pas) => total / pas <= 60) ?? 100;
  const pleines = Math.max(1, Math.round(compte / unite));
  return {
    pleines,
    claires: Math.max(0, Math.round(total / unite) - pleines),
    unite,
  };
}

export interface LigneClassement {
  nom: string;
  valeur: number;
  /** Ce qui s'écrit au bout de la barre. */
  etiquette: string;
}

export interface TempsFort {
  titre: string;
  date: string;
  texte: string;
  photo: string | null;
  /** Écrit par l'application à partir d'une fiche d'événement. */
  propose: boolean;
}

interface Base {
  section: BilanSectionId;
  /** Nom de la rubrique, en tête de page. */
  rubrique: string;
  /** Numéro de page, attribué une fois l'ordre arrêté. */
  folio: number;
}

export type PageBilan = Base &
  (
    | {
        type: "une";
        manchette: string;
        chapo: string;
        /** Titre ou chapô proposés par l'application. */
        propose: boolean;
        ligneDate: string;
        /** Les trois premiers chiffres de l'année, pour la une. */
        enBref: ChiffreCle[];
        /** Sans chiffre à montrer, la une s'illustre de ce que fait l'association. */
        emblemes: { picto: PictoId; mot: string }[];
        sommaire: { titre: string; folio: number }[];
      }
    | {
        type: "edito";
        paragraphes: string[];
        signataire: string;
        fonction: string;
        propose: boolean;
      }
    | { type: "chiffres"; chiffres: ChiffreCle[] }
    | { type: "role"; missions: { titre: string; texte: string; picto: PictoId }[] }
    | {
        type: "agenda";
        /** Les mois de l'année, de la rentrée à l'été, avec ou sans rendez-vous. */
        mois: {
          nom: string;
          evenements: { jour: string; titre: string; benevoles: number }[];
          /** Rendez-vous du mois qui ne tiennent pas dans la colonne. */
          enPlus: number;
        }[];
        total: number;
        annulations: number;
      }
    | { type: "tempsForts"; items: TempsFort[] }
    | {
        type: "benevoles";
        personnes: number;
        silhouettes: Silhouettes;
        detail: string;
        heures: string | null;
        places: { pourvues: number; ouvertes: number } | null;
        classement: LigneClassement[];
      }
    | {
        type: "adherents";
        actifs: number;
        silhouettes: Silhouettes;
        comparaison: { annee: string; actuel: number; avant: number; phrase: string } | null;
        taux: { pourcent: number; familles: number } | null;
        cotisations: string | null;
        dons: string | null;
      }
    | {
        type: "comptes";
        recettes: string;
        depenses: string;
        recettesCents: number;
        depensesCents: number;
        /** L'écart, sans signe : « 2 055 € ». */
        ecart: string;
        resultatPositif: boolean;
        /** Le résultat dit en une phrase, sans vocabulaire comptable. */
        phrase: string;
        parRecettes: LigneClassement[];
        parDepenses: LigneClassement[];
        tresorerie: string | null;
        tresorerieLibelle: string;
        comparaison: string | null;
        brouillons: number;
      }
    | {
        type: "manifestations";
        lignes: { nom: string; netCents: number; etiquette: string; detail: string }[];
        total: string;
      }
    | {
        type: "actions";
        /** `part` : la place du montant parmi les autres, de 0 à 1. */
        items: { libelle: string; montant: string | null; detail: string; part: number | null }[];
        total: string | null;
      }
    | {
        type: "equipe";
        membres: { nom: string; role: string }[];
        faits: string[];
      }
    | {
        type: "projets";
        projets: { titre: string; texte: string }[];
        aVenir: { jour: string; mois: string; titre: string }[];
      }
    | {
        type: "merci";
        texte: string;
        facons: { titre: string; texte: string; picto: PictoId }[];
        joinUrl: string;
        joinLabel: string;
        contact: string | null;
      }
  );

// ---------------------------------------------------------------------------
// Textes proposés
// ---------------------------------------------------------------------------

/**
 * Les données telles que le bilan les retient : sans les manifestations que le
 * bureau a écartées (une sortie interne, un doublon de saisie).
 *
 * Une manifestation écartée ne compte plus comme manifestation nulle part — ni
 * dans le fil, ni dans le « 8 manifestations » de la une : deux pages du même
 * journal ne peuvent pas donner deux nombres différents. Ce qu'elle a mobilisé
 * reste en revanche dans les totaux de bénévoles et dans les comptes, qui sont
 * ceux de l'association et pas ceux d'une liste.
 */
export function donneesRetenues(donnees: BilanDonnees, contenu: BilanContenu): BilanDonnees {
  if (contenu.evenementsMasques.length === 0) return donnees;
  const masques = new Set(contenu.evenementsMasques);
  return {
    ...donnees,
    evenements: donnees.evenements.filter((evenement) => !masques.has(evenement.id)),
  };
}

/**
 * Le grand titre de la une, quand le bureau n'a rien écrit. Il dit le fait le
 * plus fort que l'année ait laissé, et se rabat sur une phrase sans chiffre
 * plutôt que d'en afficher un petit.
 */
export function manchetteProposee(donnees: BilanDonnees, _identite?: BilanIdentite): string {
  const n = donnees.evenements.length;
  const b = donnees.benevolat.personnes;
  if (n >= 3 && b >= SEUIL_PERSONNES) {
    return `${nombre(n)} rendez-vous, ${nombre(b)} bénévoles : une année bien remplie`;
  }
  if (n >= 3) return `${nombre(n)} rendez-vous pour faire vivre l’école`;
  if (donnees.adherents.actifs >= SEUIL_PERSONNES) {
    return `${nombre(donnees.adherents.actifs)} familles réunies autour de l’école`;
  }
  if (n >= 1) return "Une année de rencontres autour de l’école";
  return "Une année au service des familles";
}

/*
 * Les textes proposés ne citent pas le nom de l'association dans la phrase :
 * « de APEL Sainte-Marie », « à École du Bourg », « ce que Les Parents a
 * fait » — aucun gabarit ne sait accorder un nom propre qu'il ne connaît pas.
 * Le nom est en tête de chaque page ; la phrase dit « nous ».
 */
export function chapoPropose(donnees: BilanDonnees, _identite?: BilanIdentite): string {
  const tenues = donnees.evenements;
  if (tenues.length >= 2) {
    const premier = tenues[0];
    const dernier = tenues[tenues.length - 1];
    const debut = mois(premier.date);
    const fin = mois(dernier.date);
    return debut === fin
      ? `De «\u00a0${premier.titre}\u00a0» à «\u00a0${dernier.titre}\u00a0», retour sur notre année ${donnees.annee}.`
      : `De «\u00a0${premier.titre}\u00a0» en ${debut} à «\u00a0${dernier.titre}\u00a0» en ${fin}, retour sur notre année ${donnees.annee}.`;
  }
  return `Ce que nous avons fait en ${donnees.annee}, et ce que nous voulons faire ensemble l’an prochain.`;
}

/**
 * L'année est-elle encore loin de sa fin ? En mai et juin, une assemblée de
 * fin d'année parle d'une année « qui s'achève » ; en décembre, non.
 */
function anneeBienEntamee(donnees: BilanDonnees): boolean {
  if (!donnees.enCours) return true;
  const moisDuCalcul = Number(formatInTimeZone(new Date(donnees.calculeLe), APP_TIMEZONE, "M"));
  return moisDuCalcul === 5 || moisDuCalcul === 6;
}

/**
 * L'année d'avant, pour comparer — sauf si l'année du bilan n'est pas finie :
 * quatre mois contre douze, « 42 familles de moins » serait faux et alarmant.
 */
function anneeDeComparaison(donnees: BilanDonnees): BilanDonnees["precedente"] {
  return donnees.enCours ? null : donnees.precedente;
}

/**
 * Le mot du bureau, proposé à partir de ce que l'année a laissé.
 *
 * Chaque phrase n'est écrite que si le fait qu'elle énonce existe. Une année
 * sans donnée donne un texte plus court, sans chiffre — jamais un texte qui
 * parle de manifestations qui n'ont pas eu lieu.
 */
export function editoPropose(donnees: BilanDonnees, _identite?: BilanIdentite): string[] {
  const paragraphes: string[] = [];
  const tenues = donnees.evenements;
  const benevoles = donnees.benevolat.personnes;
  const adherents = donnees.adherents.actifs;

  paragraphes.push(
    anneeBienEntamee(donnees)
      ? `L’année ${donnees.annee} s’achève. Cette assemblée est le moment de regarder ensemble ce que notre association a fait, et de décider de ce que nous voulons en faire.`
      : `L’année ${donnees.annee} est en cours. Cette assemblée est le moment de regarder ensemble ce que notre association a déjà fait, et de décider de la suite.`,
  );

  const faits: string[] = [];
  if (tenues.length >= 2) {
    faits.push(
      `Nous avons organisé ${nombre(tenues.length)} manifestations, de «\u00a0${tenues[0].titre}\u00a0» à «\u00a0${tenues[tenues.length - 1].titre}\u00a0».`,
    );
  } else if (tenues.length === 1) {
    faits.push(`Nous nous sommes retrouvés autour de «\u00a0${tenues[0].titre}\u00a0».`);
  }
  if (benevoles >= SEUIL_PERSONNES) {
    // Une phrase qui tient seule : elle ne renvoie pas à la manifestation
    // citée juste avant, qui n'a mobilisé qu'une partie de ces bénévoles.
    faits.push(
      `${nombre(benevoles)} parents ont donné de leur temps cette année : sans eux, rien n’aurait lieu.`,
    );
  }
  if (adherents >= SEUIL_PERSONNES) {
    faits.push(`${nombre(adherents)} familles nous ont fait confiance en adhérant.`);
  }
  if (donnees.comptes.ecritures >= SEUIL_ECRITURES) {
    const resultat = ecartAffiche(donnees.comptes.recettesCents, donnees.comptes.depensesCents);
    faits.push(
      `Côté comptes, nous avons collecté ${eurosRonds(donnees.comptes.recettesCents)} et dépensé ${eurosRonds(donnees.comptes.depensesCents)}${
        resultat > 0
          ? ` : il reste ${eurosRonds(resultat)}.`
          : resultat < 0
            ? ` : il manque ${eurosRonds(-resultat)}.`
            : "."
      }`,
    );
  }
  if (faits.length > 0) {
    paragraphes.push(faits.join(" "));
  } else {
    paragraphes.push(
      "Une association de parents vit de ce que chacun y apporte : une idée, une heure, un gâteau, un coup de main le jour venu. C’est peu de chose pris un à un, et c’est ce qui fait la vie d’une école.",
    );
  }

  paragraphes.push(
    "Merci à celles et ceux qui ont rendu cette année possible. La suite s’écrit avec vous.",
  );
  return paragraphes;
}

/** Vrai de toute association de parents : la page qui tient quand les chiffres manquent. */
const MISSIONS: { titre: string; texte: string; picto: PictoId }[] = [
  {
    picto: "portevoix",
    titre: "Représenter les parents",
    texte: "Porter la voix des familles auprès de l’établissement et dans ses instances.",
  },
  {
    picto: "fanions",
    titre: "Animer la vie de l’école",
    texte: "Des fêtes, des ventes et des rencontres qui rassemblent enfants, parents et enseignants.",
  },
  {
    picto: "crayon",
    titre: "Soutenir les projets",
    texte: "Ce qui est collecté sert aux élèves : sorties, matériel, projets de classe.",
  },
  {
    picto: "coeur",
    titre: "Accueillir les familles",
    texte: "Un visage, un contact, un coup de main pour celles et ceux qui arrivent.",
  },
];

const FACONS: { titre: string; texte: string; picto: PictoId }[] = [
  {
    picto: "foyer",
    titre: "Adhérer",
    texte: "L’adhésion est le premier soutien : elle donne à l’association les moyens d’agir.",
  },
  {
    picto: "horloge",
    titre: "Donner une heure",
    texte: "Tenir un stand, installer une salle, ranger en fin de fête : chaque créneau compte.",
  },
  {
    picto: "personne",
    titre: "Rejoindre l’équipe",
    texte: "Une idée, une envie d’organiser ? L’équipe s’agrandit volontiers.",
  },
];

// ---------------------------------------------------------------------------
// Chiffres clés
// ---------------------------------------------------------------------------

/**
 * Les chiffres à projeter, du plus parlant au moins parlant. Ceux du bureau
 * passent devant : s'il a pris la peine de les ajouter, c'est qu'ils disent
 * quelque chose que l'application ne sait pas.
 */
export function chiffresCles(brutes: BilanDonnees, contenu: BilanContenu): ChiffreCle[] {
  const donnees = donneesRetenues(brutes, contenu);
  const chiffres: ChiffreCle[] = contenu.chiffres.map((chiffre) => ({
    valeur: chiffre.valeur,
    libelle: chiffre.libelle,
    detail: chiffre.detail,
    source: "bureau",
    picto: "etoile",
  }));
  const avant = anneeDeComparaison(donnees);
  const ajouter = (picto: PictoId, valeur: string, libelle: string, detail = "") =>
    chiffres.push({ valeur, libelle, detail, source: "donnees", picto });

  const tenues = donnees.evenements;
  if (tenues.length >= 2) {
    ajouter(
      "fanion",
      nombre(tenues.length),
      "manifestations organisées",
      mois(tenues[0].date) === mois(tenues[tenues.length - 1].date)
        ? `en ${mois(tenues[0].date)}`
        : `de ${mois(tenues[0].date)} à ${mois(tenues[tenues.length - 1].date)}`,
    );
  }
  if (donnees.benevolat.personnes >= SEUIL_PERSONNES) {
    ajouter(
      "personne",
      nombre(donnees.benevolat.personnes),
      "bénévoles mobilisés",
      `${nombre(donnees.benevolat.inscriptions)} coups de main sur ${nombre(donnees.benevolat.creneaux)} ${pluriel(donnees.benevolat.creneaux, "créneau", "créneaux")}`,
    );
  }
  if (donnees.adherents.actifs >= SEUIL_PERSONNES) {
    ajouter(
      "foyer",
      nombre(donnees.adherents.actifs),
      "familles adhérentes",
      contenu.famillesEcole && contenu.famillesEcole >= donnees.adherents.actifs
        ? `soit ${Math.round((donnees.adherents.actifs / contenu.famillesEcole) * 100)} % des familles de l’école`
        : avant
          ? ecart(donnees.adherents.actifs, avant.adherents, avant.annee)
          : "",
    );
  }
  const financees = contenu.actions.reduce(
    (somme, action) => somme + (action.montantCents ?? 0),
    0,
  );
  if (financees > 0) {
    // Seules les actions chiffrées font ce montant : les autres ne se comptent pas ici.
    const chiffreesIci = contenu.actions.filter((action) => (action.montantCents ?? 0) > 0).length;
    ajouter(
      "euro",
      eurosRonds(financees),
      "pour les élèves et l’école",
      `${nombre(chiffreesIci)} ${pluriel(chiffreesIci, "action financée", "actions financées")}`,
    );
  } else if (donnees.comptes.ecritures >= SEUIL_ECRITURES && donnees.comptes.recettesCents > 0) {
    ajouter(
      "euro",
      eurosRonds(donnees.comptes.recettesCents),
      "collectés dans l’année",
      "recettes validées",
    );
  }
  if (donnees.benevolat.heures >= 10) {
    ajouter(
      "horloge",
      nombre(Math.round(donnees.benevolat.heures)),
      "heures de bénévolat",
      "sur les créneaux dont l’horaire est connu",
    );
  }
  if (donnees.reunions.nombre >= 2) {
    const presents = donnees.reunions.presencesMoyennes
      ? Math.round(donnees.reunions.presencesMoyennes)
      : 0;
    ajouter(
      "bulle",
      nombre(donnees.reunions.nombre),
      "réunions dans l’année",
      presents >= 1
        ? `${nombre(presents)} ${pluriel(presents, "participant annoncé", "participants annoncés")} en moyenne`
        : "",
    );
  }
  if (donnees.taches.faites >= 10) {
    ajouter(
      "coche",
      nombre(donnees.taches.faites),
      "tâches menées à bien",
      "dans la préparation des manifestations",
    );
  }
  return chiffres.slice(0, 6);
}

// ---------------------------------------------------------------------------
// Classements
// ---------------------------------------------------------------------------

/** Les premières lignes, et le reste replié dans « Autres » : jamais dix barres. */
function classer(categories: BilanCategorie[]): LigneClassement[] {
  const positives = categories.filter((categorie) => categorie.cents > 0);
  if (positives.length <= LIGNES_CLASSEMENT) {
    return positives.map((categorie) => ({
      nom: categorie.nom,
      valeur: categorie.cents,
      etiquette: eurosRonds(categorie.cents),
    }));
  }
  const tete = positives.slice(0, LIGNES_CLASSEMENT - 1);
  const reste = positives
    .slice(LIGNES_CLASSEMENT - 1)
    .reduce((somme, categorie) => somme + categorie.cents, 0);
  return [
    ...tete.map((categorie) => ({
      nom: categorie.nom,
      valeur: categorie.cents,
      etiquette: eurosRonds(categorie.cents),
    })),
    { nom: "Autres", valeur: reste, etiquette: eurosRonds(reste) },
  ];
}

// ---------------------------------------------------------------------------
// Temps forts
// ---------------------------------------------------------------------------

function faitsDe(evenement: BilanEvenement): string {
  const faits: string[] = [];
  if (evenement.benevoles >= 2) {
    faits.push(`${nombre(evenement.benevoles)} bénévoles sur le pont`);
  }
  const net = ecartAffiche(evenement.recettesCents, evenement.depensesCents);
  if (net > 0) faits.push(`${eurosRonds(net)} de bénéfice`);
  return faits.length > 0 ? `${majuscule(faits.join(", "))}.` : "";
}

/**
 * Les temps forts : ceux que le bureau a écrits, sinon les trois
 * manifestations qui ont le plus mobilisé, racontées par leur fiche publique.
 */
function tempsForts(donnees: BilanDonnees, contenu: BilanContenu): TempsFort[] {
  // `donnees` : déjà sans les manifestations écartées.
  if (contenu.tempsForts.length > 0) {
    return contenu.tempsForts.map((item) => ({
      titre: item.titre,
      date: item.date,
      texte: item.texte,
      photo: contenu.photoConsent ? item.photo : null,
      propose: false,
    }));
  }
  return donnees.evenements
    .map((evenement) => ({
      evenement,
      poids:
        evenement.benevoles * 3 +
        Math.max(0, evenement.recettesCents - evenement.depensesCents) / 5000 +
        (evenement.description ? 2 : 0),
    }))
    .filter(({ evenement, poids }) => poids > 0 || evenement.description !== null)
    .sort((a, b) => b.poids - a.poids)
    .slice(0, 3)
    .sort((a, b) => a.evenement.date.localeCompare(b.evenement.date))
    .map(({ evenement }) => {
      const recit = evenement.description ? couper(evenement.description, 230) : "";
      return {
        titre: evenement.titre,
        date: majuscule(
          formatInTimeZone(new Date(evenement.date), APP_TIMEZONE, "EEEE d MMMM", {
            locale: fr,
          }).replace(/ 1 /, " 1er "),
        ),
        texte: [recit, faitsDe(evenement)].filter(Boolean).join(" "),
        photo: null,
        propose: true,
      };
    });
}

// ---------------------------------------------------------------------------
// Typographie
// ---------------------------------------------------------------------------

/** Ce qui n'est pas du texte à lire : une adresse ne se retouche pas. */
const HORS_TEXTE = new Set(["joinUrl", "joinLabel", "photo", "contact"]);

/**
 * Lie les ponctuations hautes et les guillemets au mot qu'ils accompagnent.
 *
 * Projeté en grand, un texte dont la ligne commence par « : » ou finit par un
 * guillemet ouvrant seul se remarque tout de suite. La règle vaut aussi pour
 * ce que le bureau a écrit : personne ne tape d'espace insécable dans un champ
 * de formulaire.
 */
function typographier<T>(valeur: T, cle = ""): T {
  if (typeof valeur === "string") {
    if (HORS_TEXTE.has(cle)) return valeur;
    return valeur.replace(/ ([:;?!»])/g, "\u00a0$1").replace(/« /g, "«\u00a0") as T;
  }
  if (Array.isArray(valeur)) {
    return valeur.map((element) => typographier(element, cle)) as T;
  }
  if (valeur && typeof valeur === "object") {
    return Object.fromEntries(
      Object.entries(valeur).map(([nom, contenu]) => [nom, typographier(contenu, nom)]),
    ) as T;
  }
  return valeur;
}

// ---------------------------------------------------------------------------
// La frise de l'année
// ---------------------------------------------------------------------------

const NOMS_MOIS = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
];

/** Rendez-vous lisibles dans une colonne de la frise. */
const PAR_MOIS = 3;

/**
 * Les mois de l'année scolaire, chacun avec ses rendez-vous.
 *
 * La frise va de septembre à juin, et s'étire jusqu'à juillet ou août
 * seulement s'il s'y est passé quelque chose. Les mois vides restent : c'est
 * le rythme de l'année qu'on montre, ses temps pleins et ses creux.
 */
function frise(
  evenements: BilanEvenement[],
  annee: string,
): Extract<PageBilan, { type: "agenda" }>["mois"] {
  const debut = Number(annee.slice(0, 4));
  // Rang dans l'année scolaire : juillet = 0 … juin = 11.
  const rang = (date: string) => {
    const [an, mois] = formatInTimeZone(new Date(date), APP_TIMEZONE, "yyyy-M")
      .split("-")
      .map(Number);
    return (an - debut) * 12 + mois - 7;
  };
  const rangs = evenements.map((evenement) => rang(evenement.date));
  const premier = Math.max(0, Math.min(2, ...rangs));
  const dernier = Math.min(11, Math.max(11, ...rangs));

  const colonnes = [];
  for (let position = premier; position <= dernier; position += 1) {
    const duMois = evenements.filter((_, index) => rangs[index] === position);
    colonnes.push({
      nom: NOMS_MOIS[(position + 6) % 12],
      evenements: duMois.slice(0, PAR_MOIS).map((evenement) => ({
        jour: jourCourt(evenement.date).jour,
        titre: evenement.titre,
        benevoles: evenement.benevoles,
      })),
      enPlus: Math.max(0, duMois.length - PAR_MOIS),
    });
  }
  return colonnes;
}

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

type Brouillon = PageBilan extends infer P ? (P extends PageBilan ? Omit<P, "folio" | "rubrique"> : never) : never;

/** Les pages du bilan, dans l'ordre où elles seront projetées. */
export function composerBilan(
  brutes: BilanDonnees,
  contenu: BilanContenu,
  identite: BilanIdentite,
): PageBilan[] {
  const donnees = donneesRetenues(brutes, contenu);
  const brouillons: Brouillon[] = [];
  const chiffres = chiffresCles(donnees, contenu);
  const listees = donnees.evenements;
  const avant = anneeDeComparaison(donnees);

  // — La une
  const manchette = contenu.manchette || manchetteProposee(donnees, identite);
  const chapo = contenu.chapo || chapoPropose(donnees, identite);
  brouillons.push({
    type: "une",
    section: "une",
    manchette,
    chapo,
    propose: !contenu.manchette || !contenu.chapo,
    ligneDate: [
      `Année scolaire ${donnees.annee}`,
      contenu.dateAg
        ? `Assemblée générale du ${dateEnLettres(`${contenu.dateAg}T12:00:00Z`)}`
        : "Assemblée générale",
      contenu.lieuAg,
    ]
      .filter(Boolean)
      .join(" · "),
    enBref: chiffres.slice(0, 3),
    emblemes:
      chiffres.length === 0
        ? MISSIONS.map((mission) => ({
            picto: mission.picto,
            mot: mission.titre.split(" ")[0],
          }))
        : [],
    sommaire: [],
  });

  // — L'édito
  const paragraphes = contenu.edito
    ? contenu.edito
        .split(/\n{2,}/)
        .map((paragraphe) => paragraphe.replace(/\s*\n\s*/g, " ").trim())
        .filter(Boolean)
    : editoPropose(donnees, identite);
  brouillons.push({
    type: "edito",
    section: "edito",
    paragraphes,
    signataire: contenu.signataire,
    fonction: contenu.fonctionSignataire,
    propose: !contenu.edito,
  });

  // — Les chiffres, ou à défaut ce à quoi sert l'association
  const pageChiffres = chiffres.length >= 2;
  if (pageChiffres) {
    brouillons.push({ type: "chiffres", section: "chiffres", chiffres });
  }

  // — Le fil de l'année : une colonne par mois, de la rentrée à l'été
  if (listees.length >= 2) {
    brouillons.push({
      type: "agenda",
      section: "agenda",
      mois: frise(listees, donnees.annee),
      total: listees.length,
      annulations: donnees.annulations,
    });
  }

  // — Les temps forts, trois par page
  const forts = tempsForts(donnees, contenu);
  for (let debut = 0; debut < forts.length; debut += 3) {
    brouillons.push({
      type: "tempsForts",
      section: "tempsForts",
      items: forts.slice(debut, debut + 3),
    });
  }

  // — Les bénévoles
  const aide = donnees.benevolat;
  if (aide.personnes >= SEUIL_PERSONNES) {
    brouillons.push({
      type: "benevoles",
      section: "benevoles",
      personnes: aide.personnes,
      silhouettes: silhouettes(aide.personnes),
      detail: `${nombre(aide.inscriptions)} ${pluriel(aide.inscriptions, "coup de main", "coups de main")} sur ${nombre(aide.creneaux)} ${pluriel(aide.creneaux, "créneau", "créneaux")}${
        avant && avant.benevoles > 0
          ? ` — ${ecart(aide.personnes, avant.benevoles, avant.annee)}`
          : ""
      }`,
      heures: aide.heures >= 1 ? heuresLisibles(aide.heures) : null,
      places:
        aide.places > 0 ? { pourvues: Math.min(aide.inscriptions, aide.places), ouvertes: aide.places } : null,
      classement: [...listees]
        .filter((evenement) => evenement.benevoles > 0)
        .sort((a, b) => b.benevoles - a.benevoles)
        .slice(0, LIGNES_CLASSEMENT)
        .map((evenement) => ({
          nom: evenement.titre,
          valeur: evenement.benevoles,
          etiquette: nombre(evenement.benevoles),
        })),
    });
  }

  // — Les adhérents
  const adherents = donnees.adherents;
  if (adherents.actifs >= SEUIL_PERSONNES) {
    brouillons.push({
      type: "adherents",
      section: "adherents",
      actifs: adherents.actifs,
      silhouettes:
        contenu.famillesEcole && contenu.famillesEcole >= adherents.actifs
          ? silhouettes(adherents.actifs, contenu.famillesEcole)
          : silhouettes(adherents.actifs),
      comparaison:
        avant && avant.adherents > 0
          ? {
              annee: avant.annee,
              actuel: adherents.actifs,
              avant: avant.adherents,
              phrase: majuscule(ecart(adherents.actifs, avant.adherents, avant.annee)),
            }
          : null,
      taux:
        contenu.famillesEcole && contenu.famillesEcole >= adherents.actifs
          ? {
              pourcent: Math.round((adherents.actifs / contenu.famillesEcole) * 100),
              familles: contenu.famillesEcole,
            }
          : null,
      cotisations: adherents.cotisationsCents > 0 ? eurosRonds(adherents.cotisationsCents) : null,
      dons: adherents.donsCents > 0 ? eurosRonds(adherents.donsCents) : null,
    });
  }

  // — Les comptes
  const comptes = donnees.comptes;
  if (comptes.ecritures >= SEUIL_ECRITURES) {
    const resultat = ecartAffiche(comptes.recettesCents, comptes.depensesCents);
    brouillons.push({
      type: "comptes",
      section: "comptes",
      recettes: eurosRonds(comptes.recettesCents),
      depenses: eurosRonds(comptes.depensesCents),
      recettesCents: comptes.recettesCents,
      depensesCents: comptes.depensesCents,
      ecart: eurosRonds(Math.abs(resultat)),
      resultatPositif: resultat >= 0,
      phrase:
        resultat === 0
          ? "Nous avons dépensé ce que nous avons collecté : les comptes sont à l’équilibre."
          : resultat > 0
            ? `Nous avons collecté ${eurosRonds(resultat)} de plus que nous n’avons dépensé.`
            : `Nous avons dépensé ${eurosRonds(-resultat)} de plus que nous n’avons collecté.`,
      parRecettes: classer(comptes.recettes),
      parDepenses: classer(comptes.depenses),
      tresorerie:
        comptes.tresorerieFinCents === null ? null : eurosRonds(comptes.tresorerieFinCents),
      tresorerieLibelle: donnees.enCours
        ? "En banque et en caisse à ce jour"
        : "En banque et en caisse en fin d’année",
      comparaison:
        avant && avant.ecritures >= SEUIL_ECRITURES
          ? `En ${avant.annee} : ${eurosRonds(avant.recettesCents)} de recettes, ${eurosRonds(avant.depensesCents)} de dépenses.`
          : null,
      brouillons: comptes.brouillons,
    });
  }

  // — Ce que rapportent les manifestations
  const chiffrees = listees.filter(
    (evenement) => evenement.recettesCents > 0 || evenement.depensesCents > 0,
  );
  if (comptes.ecritures >= SEUIL_ECRITURES && chiffrees.length >= 2) {
    const toutes = chiffrees
      .map((evenement) => {
        const net = ecartAffiche(evenement.recettesCents, evenement.depensesCents);
        return {
          nom: evenement.titre,
          netCents: net,
          etiquette: eurosSignes(net),
          detail: `${eurosRonds(evenement.recettesCents)} de recettes, ${eurosRonds(evenement.depensesCents)} de dépenses`,
        };
      })
      .sort((a, b) => b.netCents - a.netCents);
    // Au-delà de huit lignes, les plus petits montants se regroupent — mais
    // rien ne disparaît : couper la liste par le bas ferait sortir les
    // déficits de la page, et les lignes ne feraient plus le total annoncé.
    const LIGNES = 8;
    let lignes = toutes;
    if (toutes.length > LIGNES) {
      const parPoids = [...toutes].sort((a, b) => Math.abs(b.netCents) - Math.abs(a.netCents));
      const gardees = new Set(parPoids.slice(0, LIGNES - 1));
      const reste = toutes.filter((ligne) => !gardees.has(ligne));
      const net = reste.reduce((somme, ligne) => somme + ligne.netCents, 0);
      lignes = [
        ...toutes.filter((ligne) => gardees.has(ligne)),
        {
          nom: `${nombre(reste.length)} autres manifestations`,
          netCents: net,
          etiquette: eurosSignes(net),
          detail: "regroupées",
        },
      ].sort((a, b) => b.netCents - a.netCents);
    }
    brouillons.push({
      type: "manifestations",
      section: "manifestations",
      lignes,
      // Le total est la somme des lignes telles qu'elles sont écrites.
      total: eurosSignes(toutes.reduce((somme, ligne) => somme + ligne.netCents, 0)),
    });
  }

  // — Ce que l'association a financé
  if (contenu.actions.length > 0) {
    const total = contenu.actions.reduce(
      (somme, action) => somme + (action.montantCents ?? 0),
      0,
    );
    const plusGrosse = Math.max(0, ...contenu.actions.map((action) => action.montantCents ?? 0));
    brouillons.push({
      type: "actions",
      section: "actions",
      items: contenu.actions.map((action) => ({
        libelle: action.libelle,
        montant: action.montantCents === null ? null : eurosRonds(action.montantCents),
        detail: action.detail,
        part: action.montantCents && plusGrosse > 0 ? action.montantCents / plusGrosse : null,
      })),
      total: total > 0 ? eurosRonds(total) : null,
    });
  }

  // — À quoi sert l'association : la page qui tient quand les chiffres manquent.
  // Avec une année bien documentée, elle redirait ce que les pages précédentes
  // montrent ; elle ne vient donc qu'en l'absence de la page des chiffres.
  if (!pageChiffres) {
    brouillons.splice(2, 0, { type: "role", section: "role", missions: MISSIONS });
  }

  // — L'équipe
  const membres =
    contenu.equipe.length > 0
      ? contenu.equipe.map((membre) => ({ nom: membre.nom, role: membre.role }))
      : donnees.equipe.map((membre) => ({ nom: membre.nom, role: "" }));
  if (membres.length > 0) {
    const faits: string[] = [];
    if (donnees.reunions.nombre >= 1) {
      faits.push(
        `${nombre(donnees.reunions.nombre)} ${pluriel(donnees.reunions.nombre, "réunion")} dans l’année`,
      );
    }
    if (donnees.taches.faites >= 5) {
      faits.push(`${nombre(donnees.taches.faites)} tâches de préparation menées à bien`);
    }
    brouillons.push({ type: "equipe", section: "equipe", membres, faits });
  }

  // — L'an prochain
  if (contenu.projets.length > 0 || donnees.aVenir.length > 0) {
    brouillons.push({
      type: "projets",
      section: "projets",
      projets: contenu.projets.map((projet) => ({ titre: projet.titre, texte: projet.texte })),
      aVenir: donnees.aVenir.slice(0, 5).map((evenement) => ({
        ...jourCourt(evenement.date),
        titre: evenement.titre,
      })),
    });
  }

  // — Merci, et la suite
  brouillons.push({
    type: "merci",
    section: "merci",
    texte:
      contenu.remerciements ||
      "Aux bénévoles d’un jour et à ceux de toute l’année, aux enseignants et à l’équipe de l’établissement, aux familles qui ont répondu présent : merci.",
    facons: FACONS,
    joinUrl: identite.joinUrl,
    joinLabel: identite.joinLabel,
    contact: identite.contactEmail,
  });

  // Le bureau écarte ce qu'il veut, sauf la une et la dernière page.
  const masquees = new Set(
    contenu.masquees.filter((section) => !BILAN_SECTIONS_FIXES.includes(section)),
  );
  const pages = brouillons
    .filter((page) => !masquees.has(page.section))
    .map(
      (page, index) =>
        ({
          ...typographier(page),
          rubrique: BILAN_SECTION_LABELS[page.section],
          folio: index + 1,
        }) as PageBilan,
    );

  // Le sommaire de la une : une ligne par rubrique, à sa première page.
  const une = pages[0];
  if (une?.type === "une") {
    const vues = new Set<BilanSectionId>(["une"]);
    for (const page of pages) {
      if (vues.has(page.section)) continue;
      vues.add(page.section);
      une.sommaire.push({ titre: page.rubrique, folio: page.folio });
    }
  }
  return pages;
}

/** Les rubriques qui auraient une page si le bureau ne les avait pas masquées. */
export function sectionsDisponibles(
  donnees: BilanDonnees,
  contenu: BilanContenu,
  identite: BilanIdentite,
): BilanSectionId[] {
  const pages = composerBilan(donnees, { ...contenu, masquees: [] }, identite);
  return [...new Set(pages.map((page) => page.section))];
}

// ---------------------------------------------------------------------------
// Ce qui manque pour que le bilan porte
// ---------------------------------------------------------------------------

export interface Conseil {
  id: string;
  fait: boolean;
  titre: string;
  /** Ce que cela change à l'écran, ou ce qu'il reste à faire. */
  detail: string;
  /** Un point à régler avant de présenter, et non une simple amélioration. */
  important?: boolean;
}

/**
 * Ce que l'année a laissé dans l'application : beaucoup, peu, ou rien. Sert à
 * dire au bureau, sans détour, sur quoi son bilan repose.
 */
export function matiere(donnees: BilanDonnees): "riche" | "mince" | "vide" {
  const points =
    (donnees.evenements.length >= 2 ? 1 : 0) +
    (donnees.benevolat.personnes >= SEUIL_PERSONNES ? 1 : 0) +
    (donnees.adherents.actifs >= SEUIL_PERSONNES ? 1 : 0) +
    (donnees.comptes.ecritures >= SEUIL_ECRITURES ? 1 : 0);
  if (points >= 3) return "riche";
  if (points >= 1 || donnees.evenements.length >= 1) return "mince";
  return "vide";
}

export function conseils(brutes: BilanDonnees, contenu: BilanContenu): Conseil[] {
  const donnees = donneesRetenues(brutes, contenu);
  const liste: Conseil[] = [];
  const chiffres = chiffresCles(donnees, contenu);
  const photos = contenu.tempsForts.filter((item) => item.photo).length;

  if (donnees.comptes.brouillons > 0) {
    liste.push({
      id: "brouillons",
      fait: false,
      important: true,
      titre: `${nombre(donnees.comptes.brouillons)} ${pluriel(donnees.comptes.brouillons, "écriture")} en brouillon sur l’année`,
      detail:
        "Les brouillons ne sont pas comptés dans les recettes et les dépenses présentées. Validez-les en Comptabilité, ou la page des comptes le signalera.",
    });
  }
  liste.push({
    id: "date",
    fait: contenu.dateAg !== null,
    titre: "La date de l’assemblée",
    detail: "Elle figure en tête de la une, comme la date d’un journal.",
  });
  liste.push({
    id: "edito",
    fait: contenu.edito !== "",
    titre: "Le mot du bureau",
    detail: contenu.edito
      ? "Votre texte ouvre le bilan."
      : "Un texte est proposé à partir de l’année. Reprenez-le et faites-en le vôtre : c’est la page que l’on écoute.",
  });
  liste.push({
    id: "signature",
    fait: contenu.signataire !== "",
    titre: "La signature de l’édito",
    detail: "Un nom et une fonction : un texte signé porte plus qu’un texte anonyme.",
  });
  liste.push({
    id: "tempsForts",
    fait: contenu.tempsForts.length >= 2,
    titre: "Deux ou trois temps forts racontés",
    detail:
      contenu.tempsForts.length > 0
        ? "Ce sont les pages dont on se souvient. Trois suffisent."
        : donnees.evenements.length > 0
          ? "L’application en propose à partir des fiches d’événements. Racontez-les avec vos mots : une anecdote vaut mieux qu’un chiffre."
          : "Même sans événement dans l’application : la kermesse, une vente, une sortie financée. Deux lignes chacun.",
  });
  liste.push({
    id: "photos",
    fait: photos > 0 && contenu.photoConsent,
    titre: "Au moins une photo",
    detail:
      photos > 0 && !contenu.photoConsent
        ? "Les photos ne s’afficheront qu’une fois le droit à l’image attesté."
        : "Une image de la fête vaut dix lignes. Elle s’ajoute à un temps fort.",
  });
  liste.push({
    id: "chiffres",
    fait: chiffres.length >= 3,
    titre: "Trois chiffres à retenir",
    detail:
      chiffres.length >= 3
        ? `${nombre(chiffres.length)} chiffres composent la page « L’année en chiffres ».`
        : "L’application en connaît peu pour cette année. Ajoutez ceux que vous connaissez : élèves partis en sortie, parts de gâteau vendues, classes équipées.",
  });
  liste.push({
    id: "actions",
    fait: contenu.actions.length > 0,
    titre: "Ce que l’association a financé",
    detail: "La question que tout adhérent se pose : où est allé l’argent ? Listez les sorties, le matériel, les projets payés.",
  });
  liste.push({
    id: "projets",
    fait: contenu.projets.length > 0 || donnees.aVenir.length > 0,
    titre: "Un regard vers l’an prochain",
    detail:
      contenu.projets.length === 0 && donnees.aVenir.length > 0
        ? "Les manifestations déjà au calendrier sont reprises. Ajoutez un ou deux projets."
        : "Deux ou trois projets : une assemblée se termine sur ce qui vient.",
  });
  liste.push({
    id: "equipe",
    fait: contenu.equipe.some((membre) => membre.role !== ""),
    titre: "L’équipe, avec les fonctions",
    detail: "Présidence, trésorerie, secrétariat : les adhérents votent pour des personnes.",
  });
  return liste;
}
