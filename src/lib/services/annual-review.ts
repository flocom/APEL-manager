import "server-only";

import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";

import { accountBalance } from "@/lib/accounting/balances";
import { HttpError } from "@/lib/auth/guards";
import { configuredBaseUrl } from "@/lib/base-url";
import {
  ACCENT_PAR_DEFAUT,
  ACCENT_SECOND_PAR_DEFAUT,
  encreAccent,
  encreSeconde,
} from "@/lib/bilan/couleurs";
import {
  bilanContenuSchema,
  bilanDonneesSchema,
  parseBilanContenu,
  type BilanCategorie,
  type BilanContenu,
  type BilanDonnees,
  type BilanEvenement,
  type BilanIdentite,
  type BilanVue,
} from "@/lib/bilan/types";
import { paletteFromLogo } from "@/lib/communication/logo-palette";
import { DEFAULT_VIDEO_PALETTE } from "@/lib/communication/palette";
import {
  nextSchoolYear,
  previousSchoolYear,
  schoolYearEnd,
  schoolYearOf,
  schoolYearStart,
  toDateInput,
} from "@/lib/dates";
import { db } from "@/lib/db";
import {
  accountingCategories,
  accountingEntries,
  annualReviews,
  associationMembers,
  bankStatementLines,
  events,
  financialAccounts,
  meetingAttendance,
  tasks,
  users,
  volunteerSignups,
  volunteerSlots,
} from "@/lib/db/schema";
import { centimesDepuisSql } from "@/lib/money";

import { getAssociationSettings } from "./association-settings";
import { recordAudit, type AuditActor } from "./audit";
import { logoBytes } from "./communication";

/**
 * Le bilan de l'année pour l'assemblée générale.
 *
 * Ce service fait deux choses : il relit l'année dans les données de
 * l'application (`getAnnualReviewData`), et il garde ce que le bureau écrit
 * autour (`saveAnnualReview`). Les règles de comptage sont dites ici une fois
 * pour toutes — ce qui compte pour une manifestation « tenue », pour une
 * recette, pour un bénévole — afin que le chiffre projeté à l'assemblée soit le
 * même que celui de l'écran d'où il vient.
 */

const ANNEE = /^(\d{4})-(\d{4})$/;

/** « 2025-2026 », deux années qui se suivent, dans une plage raisonnable. */
export function anneeScolaireValide(valeur: string): boolean {
  const m = ANNEE.exec(valeur);
  if (!m) return false;
  const debut = Number(m[1]);
  return Number(m[2]) === debut + 1 && debut >= 2000 && debut <= 2100;
}

function exigerAnnee(annee: string): void {
  if (!anneeScolaireValide(annee)) {
    throw new HttpError(400, "Année scolaire attendue au format 2025-2026.");
  }
}

/**
 * Pour écrire : une année que l'on peut raisonnablement préparer, de dix ans
 * en arrière jusqu'à l'année en cours. Sans cette borne, une adresse saisie à
 * la main (« /bilan/2000-2001 ») créait une ligne que rien ne supprime, et qui
 * allongeait le menu des années pour tout le monde.
 */
function exigerAnneeModifiable(annee: string, now: Date): void {
  exigerAnnee(annee);
  const debut = Number(annee.slice(0, 4));
  const courant = Number(schoolYearOf(now).slice(0, 4));
  if (debut > courant || debut < courant - 10) {
    throw new HttpError(400, "Le bilan de cette année ne peut pas être préparé.");
  }
}

/**
 * L'année dont on fait le bilan quand rien n'est précisé.
 *
 * L'assemblée générale se tient presque toujours à la rentrée et porte sur
 * l'année écoulée : c'est donc l'année précédente. En mai et juin seulement,
 * une assemblée de fin d'année porte sur l'année qui s'achève.
 */
export function anneeParDefaut(now = new Date()): string {
  const courante = schoolYearOf(now);
  const mois = Number(toDateInput(now).slice(5, 7));
  return mois === 5 || mois === 6 ? courante : previousSchoolYear(courante);
}

// ---------------------------------------------------------------------------
// Ce que l'application sait de l'année
// ---------------------------------------------------------------------------

/**
 * Une manifestation « tenue » : publiée (ou archivée depuis), non annulée, et
 * déjà passée. Un brouillon n'a jamais été annoncé aux familles ; une réunion
 * n'est pas une manifestation.
 */
function manifestationsPubliees(debut: Date, fin: Date) {
  return and(
    eq(events.kind, "event"),
    inArray(events.status, ["published", "archived"]),
    gte(events.startAt, debut),
    lt(events.startAt, fin),
  );
}

/**
 * Les retraits et versements d'espèces importés d'un relevé créent deux
 * écritures qui s'annulent — une sortie de la banque, une entrée en caisse.
 * Elles ne changent pas le résultat, mais comptées telles quelles elles
 * gonflent d'autant les recettes et les dépenses annoncées à l'assemblée :
 * l'argent n'a fait que changer de poche.
 */
const horsMouvementsInternes = sql`not exists (
  select 1 from ${bankStatementLines}
  where ${bankStatementLines.cashEntryId} is not null
    and (${bankStatementLines.entryId} = ${accountingEntries.id}
      or ${bankStatementLines.cashEntryId} = ${accountingEntries.id})
)`;

/**
 * Qui est cette personne, d'une inscription à l'autre ? Son adresse quand elle
 * en a laissé une, son compte sinon, son nom en dernier recours. Sans cela, un
 * parent qui tient la buvette à trois fêtes compterait pour trois bénévoles.
 */
function clePersonne(ligne: {
  email: string | null;
  userId: string | null;
  name: string;
}): string {
  const email = ligne.email?.trim().toLowerCase();
  if (email) return `e:${email}`;
  if (ligne.userId) return `u:${ligne.userId}`;
  return `n:${ligne.name.trim().toLowerCase().replace(/\s+/g, " ")}`;
}

interface Benevolat {
  parEvenement: Map<
    string,
    { personnes: Set<string>; inscriptions: number; places: number; heures: number }
  >;
  personnes: Set<string>;
  inscriptions: number;
  places: number;
  creneaux: number;
  heures: number;
}

async function benevolatDe(eventIds: string[]): Promise<Benevolat> {
  const bilan: Benevolat = {
    parEvenement: new Map(),
    personnes: new Set(),
    inscriptions: 0,
    places: 0,
    creneaux: 0,
    heures: 0,
  };
  if (eventIds.length === 0) return bilan;

  const [creneaux, inscrits] = await Promise.all([
    db
      .select({
        id: volunteerSlots.id,
        eventId: volunteerSlots.eventId,
        startAt: volunteerSlots.startAt,
        endAt: volunteerSlots.endAt,
        capacity: volunteerSlots.capacity,
      })
      .from(volunteerSlots)
      .where(inArray(volunteerSlots.eventId, eventIds)),
    db
      .select({
        slotId: volunteerSignups.slotId,
        email: volunteerSignups.email,
        userId: volunteerSignups.userId,
        name: volunteerSignups.name,
      })
      .from(volunteerSignups)
      .innerJoin(volunteerSlots, eq(volunteerSignups.slotId, volunteerSlots.id))
      .where(inArray(volunteerSlots.eventId, eventIds)),
  ]);

  const parCreneau = new Map<string, typeof inscrits>();
  for (const ligne of inscrits) {
    const liste = parCreneau.get(ligne.slotId);
    if (liste) liste.push(ligne);
    else parCreneau.set(ligne.slotId, [ligne]);
  }

  for (const creneau of creneaux) {
    let evenement = bilan.parEvenement.get(creneau.eventId);
    if (!evenement) {
      evenement = { personnes: new Set(), inscriptions: 0, places: 0, heures: 0 };
      bilan.parEvenement.set(creneau.eventId, evenement);
    }
    const presents = parCreneau.get(creneau.id) ?? [];
    // Une durée n'existe que si le créneau a ses deux bornes. Au-delà d'une
    // journée, c'est une faute de saisie : on ne la transforme pas en heures.
    const duree =
      creneau.startAt && creneau.endAt
        ? (creneau.endAt.getTime() - creneau.startAt.getTime()) / 3_600_000
        : 0;
    const heures = duree > 0 && duree <= 24 ? duree * presents.length : 0;

    evenement.places += creneau.capacity;
    evenement.inscriptions += presents.length;
    evenement.heures += heures;
    bilan.places += creneau.capacity;
    bilan.inscriptions += presents.length;
    bilan.heures += heures;
    bilan.creneaux += 1;
    for (const personne of presents) {
      const cle = clePersonne(personne);
      evenement.personnes.add(cle);
      bilan.personnes.add(cle);
    }
  }
  return bilan;
}

interface Comptes {
  recettesCents: number;
  depensesCents: number;
  recettes: BilanCategorie[];
  depenses: BilanCategorie[];
  ecritures: number;
}

/** Recettes et dépenses validées d'une période, par catégorie. */
async function comptesDe(debut: Date, fin: Date): Promise<Comptes> {
  const lignes = await db
    .select({
      type: accountingEntries.type,
      nom: accountingCategories.name,
      cents: sql<string>`coalesce(sum(${accountingEntries.amountCents}::bigint), 0)::bigint`,
      n: sql<number>`count(*)::int`,
    })
    .from(accountingEntries)
    .leftJoin(
      accountingCategories,
      eq(accountingEntries.categoryId, accountingCategories.id),
    )
    .where(
      and(
        eq(accountingEntries.status, "posted"),
        gte(accountingEntries.occurredAt, debut),
        lt(accountingEntries.occurredAt, fin),
        horsMouvementsInternes,
      ),
    )
    .groupBy(accountingEntries.type, accountingCategories.name);

  const comptes: Comptes = {
    recettesCents: 0,
    depensesCents: 0,
    recettes: [],
    depenses: [],
    ecritures: 0,
  };
  for (const ligne of lignes) {
    const cents = centimesDepuisSql(ligne.cents);
    const categorie = { nom: ligne.nom ?? "Sans catégorie", cents };
    comptes.ecritures += ligne.n;
    if (ligne.type === "income") {
      comptes.recettesCents += cents;
      comptes.recettes.push(categorie);
    } else {
      comptes.depensesCents += cents;
      comptes.depenses.push(categorie);
    }
  }
  const decroissant = (a: BilanCategorie, b: BilanCategorie) =>
    b.cents - a.cents || a.nom.localeCompare(b.nom, "fr");
  comptes.recettes.sort(decroissant);
  comptes.depenses.sort(decroissant);
  return comptes;
}

/**
 * Trésorerie au dernier jour de l'année, ou `null` quand elle ne peut pas être
 * établie honnêtement.
 *
 * Le solde d'un compte est son solde de départ plus les écritures qui le
 * suivent. Deux cas ne permettent pas de conclure : aucun compte n'a de solde
 * de départ (la somme des écritures n'est alors que le résultat cumulé, pas ce
 * qu'il y a en banque), ou un solde de départ est postérieur à la fin de
 * l'année (on ne sait rien du compte avant cette date). Plutôt qu'un montant
 * faux lu devant les adhérents, la ligne disparaît.
 */
async function tresorerieAuTerme(fin: Date): Promise<number | null> {
  // `fin` : borne exclue — la fin de l'année, ou l'instant du calcul si
  // l'année est en cours.
  const comptes = await db
    .select({
      id: financialAccounts.id,
      openingBalanceCents: financialAccounts.openingBalanceCents,
      openingBalanceDate: financialAccounts.openingBalanceDate,
    })
    .from(financialAccounts);
  if (!comptes.some((compte) => compte.openingBalanceDate !== null)) return null;
  if (
    comptes.some(
      (compte) => compte.openingBalanceDate !== null && compte.openingBalanceDate >= fin,
    )
  ) {
    return null;
  }

  const ecritures = await db
    .select({
      accountId: accountingEntries.accountId,
      type: accountingEntries.type,
      status: accountingEntries.status,
      amountCents: accountingEntries.amountCents,
      occurredAt: accountingEntries.occurredAt,
    })
    .from(accountingEntries)
    .where(
      and(eq(accountingEntries.status, "posted"), lt(accountingEntries.occurredAt, fin)),
    );
  const lignes = ecritures.map((ecriture) => ({
    ...ecriture,
    occurredAt: ecriture.occurredAt.toISOString(),
  }));
  // Le dernier jour de l'année : la veille de la borne, qui est exclue.
  const dernierJour = toDateInput(new Date(fin.getTime() - 1));

  let cents = 0;
  for (const compte of comptes) {
    cents += accountBalance(
      {
        id: compte.id,
        openingBalanceCents: compte.openingBalanceCents,
        openingBalanceDate: compte.openingBalanceDate?.toISOString() ?? null,
      },
      lignes,
      dernierJour,
    ).cents;
  }
  // Écritures sans compte : saisies avant que les comptes existent, elles
  // font partie de la trésorerie comme dans l'écran Comptabilité.
  const connus = new Set(comptes.map((compte) => compte.id));
  for (const ligne of lignes) {
    if (!ligne.accountId || !connus.has(ligne.accountId)) {
      cents += ligne.type === "income" ? ligne.amountCents : -ligne.amountCents;
    }
  }
  return cents;
}

async function adherentsDe(annee: string) {
  const [ligne] = await db
    .select({
      actifs: sql<number>`count(*)::int`,
      cotisations: sql<string>`coalesce(sum(${associationMembers.membershipFeeCents}::bigint) filter (where ${associationMembers.feePaidAt} is not null), 0)::bigint`,
      dons: sql<string>`coalesce(sum(${associationMembers.donationCents}::bigint) filter (where ${associationMembers.feePaidAt} is not null), 0)::bigint`,
    })
    .from(associationMembers)
    .where(
      and(eq(associationMembers.schoolYear, annee), eq(associationMembers.status, "active")),
    );
  return {
    actifs: ligne?.actifs ?? 0,
    cotisationsCents: centimesDepuisSql(ligne?.cotisations),
    donsCents: centimesDepuisSql(ligne?.dons),
  };
}

/** Borne haute d'une année en cours : ce qui n'a pas encore eu lieu ne compte pas. */
function terme(fin: Date, now: Date): Date {
  return now < fin ? now : fin;
}

async function anneePrecedente(
  annee: string,
  now: Date,
): Promise<BilanDonnees["precedente"]> {
  const precedente = previousSchoolYear(annee);
  const debut = schoolYearStart(precedente);
  const fin = schoolYearEnd(precedente);

  const [tenues, comptes, adherents] = await Promise.all([
    db
      .select({ id: events.id })
      .from(events)
      .where(and(manifestationsPubliees(debut, terme(fin, now)), isNull(events.cancelledAt))),
    comptesDe(debut, fin),
    adherentsDe(precedente),
  ]);
  const benevolat = await benevolatDe(tenues.map((ligne) => ligne.id));

  // Une année sans aucune trace n'est pas une année « à zéro » : c'est une
  // année que l'application n'a pas connue. Comparer avec elle ferait dire
  // « +100 % » à un bilan qui n'a simplement pas de point de comparaison.
  if (
    tenues.length === 0 &&
    adherents.actifs === 0 &&
    comptes.ecritures === 0 &&
    benevolat.personnes.size === 0
  ) {
    return null;
  }
  return {
    annee: precedente,
    evenements: tenues.length,
    benevoles: benevolat.personnes.size,
    adherents: adherents.actifs,
    recettesCents: comptes.recettesCents,
    depensesCents: comptes.depensesCents,
    ecritures: comptes.ecritures,
  };
}

/**
 * Relit une année scolaire dans les données de l'application.
 *
 * Tout ce qui est renvoyé est constaté : rien n'est estimé ni extrapolé. Une
 * rubrique sans matière revient vide, et c'est la composition qui décide alors
 * de ne pas la montrer.
 */
export async function getAnnualReviewData(
  annee: string,
  now = new Date(),
): Promise<BilanDonnees> {
  exigerAnnee(annee);
  const debut = schoolYearStart(annee);
  const fin = schoolYearEnd(annee);
  const jusqua = terme(fin, now);

  const [manifestations, reunions, comptes, brouillons, adherents, equipe, aVenir, precedente, tresorerie] =
    await Promise.all([
      db
        .select({
          id: events.id,
          title: events.title,
          startAt: events.startAt,
          location: events.location,
          publicDescription: events.publicDescription,
          cancelledAt: events.cancelledAt,
        })
        .from(events)
        .where(manifestationsPubliees(debut, jusqua))
        .orderBy(asc(events.startAt)),
      db
        .select({
          id: events.id,
          oui: sql<number>`(count(${meetingAttendance.id}) filter (where ${meetingAttendance.status} = 'yes'))::int`,
        })
        .from(events)
        .leftJoin(meetingAttendance, eq(meetingAttendance.eventId, events.id))
        .where(
          and(
            eq(events.kind, "meeting"),
            inArray(events.status, ["published", "archived"]),
            isNull(events.cancelledAt),
            gte(events.startAt, debut),
            lt(events.startAt, jusqua),
          ),
        )
        .groupBy(events.id),
      comptesDe(debut, fin),
      db
        .select({ n: count() })
        .from(accountingEntries)
        .where(
          and(
            eq(accountingEntries.status, "draft"),
            gte(accountingEntries.occurredAt, debut),
            lt(accountingEntries.occurredAt, fin),
          ),
        ),
      adherentsDe(annee),
      db
        .select({ nom: users.name })
        .from(users)
        .where(and(inArray(users.role, ["admin", "manager"]), isNotNull(users.approvedAt)))
        .orderBy(asc(users.createdAt))
        .limit(16),
      // Ce qui est déjà au calendrier de l'année suivante, et pas encore passé.
      db
        .select({ title: events.title, startAt: events.startAt })
        .from(events)
        .where(
          and(
            eq(events.kind, "event"),
            eq(events.status, "published"),
            isNull(events.cancelledAt),
            gte(events.startAt, now > fin ? now : fin),
            lt(events.startAt, schoolYearEnd(nextSchoolYear(annee))),
          ),
        )
        .orderBy(asc(events.startAt))
        .limit(6),
      anneePrecedente(annee, now),
      // Année en cours : la trésorerie est celle du jour, pas celle d'une fin
      // d'année qui n'est pas arrivée.
      tresorerieAuTerme(jusqua),
    ]);

  const tenues = manifestations.filter((ligne) => ligne.cancelledAt === null);
  const ids = tenues.map((ligne) => ligne.id);

  const [benevolat, argent, travaux] = await Promise.all([
    benevolatDe(ids),
    // Le bilan d'une manifestation rassemble toutes ses écritures, comme
    // l'onglet Budget de sa fiche : la facture d'une kermesse de juin payée en
    // juillet lui appartient encore.
    ids.length === 0
      ? Promise.resolve([])
      : db
          .select({
            eventId: accountingEntries.eventId,
            type: accountingEntries.type,
            cents: sql<string>`coalesce(sum(${accountingEntries.amountCents}::bigint), 0)::bigint`,
          })
          .from(accountingEntries)
          .where(
            and(
              eq(accountingEntries.status, "posted"),
              inArray(accountingEntries.eventId, ids),
              horsMouvementsInternes,
            ),
          )
          .groupBy(accountingEntries.eventId, accountingEntries.type),
    ids.length === 0
      ? Promise.resolve([])
      : db
          .select({ status: tasks.status, n: count() })
          .from(tasks)
          .where(inArray(tasks.eventId, ids))
          .groupBy(tasks.status),
  ]);

  const argentPar = new Map<string, { recettes: number; depenses: number }>();
  for (const ligne of argent) {
    if (!ligne.eventId) continue;
    const cumul = argentPar.get(ligne.eventId) ?? { recettes: 0, depenses: 0 };
    if (ligne.type === "income") cumul.recettes += centimesDepuisSql(ligne.cents);
    else cumul.depenses += centimesDepuisSql(ligne.cents);
    argentPar.set(ligne.eventId, cumul);
  }

  const evenements: BilanEvenement[] = tenues.map((ligne) => {
    const aide = benevolat.parEvenement.get(ligne.id);
    const sous = argentPar.get(ligne.id);
    return {
      id: ligne.id,
      titre: ligne.title,
      date: ligne.startAt.toISOString(),
      lieu: ligne.location?.trim() || null,
      description: ligne.publicDescription?.trim() || null,
      benevoles: aide?.personnes.size ?? 0,
      inscriptions: aide?.inscriptions ?? 0,
      places: aide?.places ?? 0,
      heures: arrondirHeures(aide?.heures ?? 0),
      recettesCents: sous?.recettes ?? 0,
      depensesCents: sous?.depenses ?? 0,
    };
  });

  // La moyenne ne se dit que si chaque réunion a reçu des réponses : calculée
  // sur les seules réunions renseignées, puis affichée à côté du nombre total,
  // elle prêterait dix participants à des réunions dont on ne sait rien.
  const avecReponses = reunions.filter((reunion) => reunion.oui > 0);

  return {
    annee,
    calculeLe: now.toISOString(),
    enCours: now < fin,
    evenements,
    annulations: manifestations.length - tenues.length,
    reunions: {
      nombre: reunions.length,
      presencesMoyennes:
        avecReponses.length === 0 || avecReponses.length !== reunions.length
          ? null
          : Math.round(
              (avecReponses.reduce((somme, reunion) => somme + reunion.oui, 0) /
                avecReponses.length) *
                10,
            ) / 10,
    },
    benevolat: {
      personnes: benevolat.personnes.size,
      inscriptions: benevolat.inscriptions,
      places: benevolat.places,
      creneaux: benevolat.creneaux,
      heures: arrondirHeures(benevolat.heures),
    },
    adherents,
    comptes: {
      ...comptes,
      brouillons: brouillons[0]?.n ?? 0,
      tresorerieFinCents: tresorerie,
    },
    taches: {
      total: travaux.reduce((somme, ligne) => somme + ligne.n, 0),
      faites: travaux.find((ligne) => ligne.status === "done")?.n ?? 0,
    },
    equipe,
    precedente,
    aVenir: aVenir.map((ligne) => ({
      titre: ligne.title,
      date: ligne.startAt.toISOString(),
    })),
  };
}

/** Au quart d'heure : une précision à la minute serait une fausse exactitude. */
function arrondirHeures(heures: number): number {
  return Math.round(heures * 4) / 4;
}

// ---------------------------------------------------------------------------
// L'association telle que le bilan la nomme
// ---------------------------------------------------------------------------

export async function getBilanIdentite(): Promise<BilanIdentite> {
  const settings = await getAssociationSettings();
  const palette = await paletteFromLogo(await logoBytes(settings.logoUrl));
  // Un logo sans couleur exploitable rend la palette par défaut de la vidéo,
  // des tons vifs pensés pour l'écran. Le bilan prend alors les couleurs de
  // l'application, celles que l'équipe a sous les yeux toute l'année.
  const sansCouleur = palette.primary === DEFAULT_VIDEO_PALETTE.primary;
  const base = configuredBaseUrl();
  return {
    associationName: settings.associationName,
    schoolName: settings.schoolName,
    logoUrl: settings.logoUrl ?? null,
    contactEmail: settings.contactEmail ?? null,
    joinUrl: base ? `${base}/rejoindre` : "",
    joinLabel: base
      ? `${base.replace(/^https?:\/\//, "").replace(/^www\./, "")}/rejoindre`
      : "",
    accent: encreAccent(sansCouleur ? ACCENT_PAR_DEFAUT : palette.primary),
    accentSecond: encreSeconde(sansCouleur ? ACCENT_SECOND_PAR_DEFAUT : palette.secondary),
  };
}

// ---------------------------------------------------------------------------
// Ce que le bureau écrit
// ---------------------------------------------------------------------------

const CONFLIT =
  "Ce bilan a été modifié depuis que vous l’avez ouvert. Rechargez la page pour reprendre la dernière version.";

async function ligneDe(annee: string) {
  const [ligne] = await db
    .select()
    .from(annualReviews)
    .where(eq(annualReviews.schoolYear, annee))
    .limit(1);
  return ligne ?? null;
}

/** Le bilan d'une année : ce que le bureau a écrit, et les chiffres à montrer. */
export async function getAnnualReview(annee: string, now = new Date()): Promise<BilanVue> {
  exigerAnnee(annee);
  const [ligne, identite] = await Promise.all([ligneDe(annee), getBilanIdentite()]);

  // Des chiffres figés d'une forme que l'application ne sait plus lire sont
  // ignorés : mieux vaut les chiffres du jour qu'une page en erreur.
  const figes = ligne?.frozenData ? bilanDonneesSchema.safeParse(ligne.frozenData) : null;
  const fige = figes?.success ? figes.data : null;

  return {
    annee,
    contenu: parseBilanContenu(ligne?.content),
    donnees: fige ?? (await getAnnualReviewData(annee, now)),
    identite,
    version: ligne?.version ?? 0,
    figeLe: fige && ligne?.frozenAt ? ligne.frozenAt.toISOString() : null,
    // Une ligne créée par le seul gel des chiffres n'a encore aucun texte.
    enregistreLe: ligne && ligne.version > 0 ? ligne.updatedAt.toISOString() : null,
  };
}

/**
 * Enregistre ce que le bureau a écrit.
 *
 * `version` est celle que l'écran a chargée : deux personnes qui préparent le
 * bilan le même soir ne doivent pas s'effacer l'une l'autre en silence.
 */
export async function saveAnnualReview(
  annee: string,
  input: unknown,
  version: number,
  actor: AuditActor,
): Promise<{ version: number; enregistreLe: string }> {
  const now = new Date();
  exigerAnneeModifiable(annee, now);
  const contenu: BilanContenu = bilanContenuSchema.parse(input);

  return db.transaction(async (tx) => {
    let enregistree: number;
    if (version === 0) {
      // Version 0 : l'écran n'a jamais vu d'enregistrement. La ligne peut
      // pourtant exister déjà, sans texte, si les chiffres ont été figés
      // entre-temps — ce qui ne change pas la version. On écrit donc dans les
      // deux cas, tant que personne d'autre n'a enregistré de texte.
      const cree = await tx
        .insert(annualReviews)
        .values({
          schoolYear: annee,
          content: contenu,
          version: 1,
          updatedBy: actor.userId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: annualReviews.schoolYear,
          set: { content: contenu, version: 1, updatedBy: actor.userId, updatedAt: now },
          setWhere: eq(annualReviews.version, 0),
        })
        .returning({ version: annualReviews.version });
      if (cree.length === 0) throw new HttpError(409, CONFLIT);
      enregistree = cree[0].version;
    } else {
      const modifie = await tx
        .update(annualReviews)
        .set({
          content: contenu,
          version: sql`${annualReviews.version} + 1`,
          updatedBy: actor.userId,
          updatedAt: now,
        })
        .where(and(eq(annualReviews.schoolYear, annee), eq(annualReviews.version, version)))
        .returning({ version: annualReviews.version });
      if (modifie.length === 0) throw new HttpError(409, CONFLIT);
      enregistree = modifie[0].version;
    }

    await recordAudit(
      actor,
      "annual_review.update",
      "annual_review",
      annee,
      {
        tempsForts: contenu.tempsForts.length,
        chiffres: contenu.chiffres.length,
        projets: contenu.projets.length,
        pagesMasquees: contenu.masquees,
        photoConsent: contenu.photoConsent,
      },
      tx,
    );
    return { version: enregistree, enregistreLe: now.toISOString() };
  });
}

/**
 * Fige les chiffres du bilan tels qu'ils sont à cet instant, ou les rend de
 * nouveau aux données (`figer: false`).
 *
 * Le texte n'est pas touché, et la version non plus : figer n'est pas une
 * modification du contenu, et ne doit pas faire échouer l'enregistrement
 * qu'un collègue a en cours.
 */
export async function setAnnualReviewFrozen(
  annee: string,
  figer: boolean,
  actor: AuditActor,
  now = new Date(),
): Promise<{ figeLe: string | null; donnees: BilanDonnees }> {
  exigerAnneeModifiable(annee, now);
  const donnees = await getAnnualReviewData(annee, now);

  await db.transaction(async (tx) => {
    const [ligne] = await tx
      .select({ frozenAt: annualReviews.frozenAt })
      .from(annualReviews)
      .where(eq(annualReviews.schoolYear, annee))
      .for("update");
    // Figer par-dessus des chiffres figés les remplacerait par ceux du jour :
    // un onglet resté ouvert depuis avant l'assemblée suffirait à perdre les
    // chiffres qu'elle a approuvés. Il faut d'abord les rendre aux données,
    // en connaissance de cause.
    if (figer && ligne?.frozenAt) {
      throw new HttpError(
        409,
        "Les chiffres de ce bilan sont déjà figés. Rechargez la page ; pour les arrêter à une autre date, rendez-les d’abord aux données.",
      );
    }
    const gel = figer
      ? { frozenData: donnees as unknown as Record<string, unknown>, frozenAt: now }
      : { frozenData: null, frozenAt: null };
    // Ni `updatedAt` ni `updatedBy` : ils disent qui a écrit les textes, et
    // figer n'en écrit aucun. Le journal d'audit garde qui a figé, et quand.
    if (ligne) {
      await tx.update(annualReviews).set(gel).where(eq(annualReviews.schoolYear, annee));
    } else if (figer) {
      await tx.insert(annualReviews).values({ schoolYear: annee, ...gel, updatedAt: now });
    } else {
      // Rien n'était figé, et rien n'existe : il n'y a rien à écrire.
      return;
    }
    await recordAudit(
      actor,
      figer ? "annual_review.freeze" : "annual_review.unfreeze",
      "annual_review",
      annee,
      figer
        ? {
            manifestations: donnees.evenements.length,
            benevoles: donnees.benevolat.personnes,
            adherents: donnees.adherents.actifs,
            recettesCents: donnees.comptes.recettesCents,
            depensesCents: donnees.comptes.depensesCents,
            brouillons: donnees.comptes.brouillons,
          }
        : {},
      tx,
    );
  });
  return { figeLe: figer ? now.toISOString() : null, donnees };
}

/**
 * Les années dont on peut faire le bilan : de la première que l'application a
 * connue jusqu'à l'année en cours, la plus récente d'abord.
 */
export async function listAnnualReviewYears(
  now = new Date(),
): Promise<{ annee: string; prepare: boolean }[]> {
  const [evenement, ecriture, adhesions, bilans] = await Promise.all([
    db
      .select({ premier: sql<Date | null>`min(${events.startAt})`.mapWith(events.startAt) })
      .from(events),
    db
      .select({
        premier: sql<Date | null>`min(${accountingEntries.occurredAt})`.mapWith(
          accountingEntries.occurredAt,
        ),
      })
      .from(accountingEntries),
    db.selectDistinct({ annee: associationMembers.schoolYear }).from(associationMembers),
    db.select({ annee: annualReviews.schoolYear }).from(annualReviews),
  ]);

  const debutCourant = Number(schoolYearOf(now).slice(0, 4));
  const debuts = [debutCourant - 1];
  for (const instant of [evenement[0]?.premier, ecriture[0]?.premier]) {
    if (instant) debuts.push(Number(schoolYearOf(instant).slice(0, 4)));
  }
  for (const { annee } of [...adhesions, ...bilans]) {
    if (anneeScolaireValide(annee)) debuts.push(Number(annee.slice(0, 4)));
  }
  // Dix ans en arrière au plus : une date de saisie fautive (« 2002 ») ne doit
  // pas dérouler vingt-cinq années vides dans le menu.
  const premier = Math.max(Math.min(...debuts), debutCourant - 10);

  const prepares = new Set(bilans.map((bilan) => bilan.annee));
  const annees: { annee: string; prepare: boolean }[] = [];
  for (let debut = debutCourant; debut >= premier; debut -= 1) {
    const annee = `${debut}-${debut + 1}`;
    annees.push({ annee, prepare: prepares.has(annee) });
  }
  return annees;
}
