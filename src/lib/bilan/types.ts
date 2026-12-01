import { z } from "zod";

/**
 * Le bilan de l'année présenté à l'assemblée générale.
 *
 * Deux matières, tenues à part parce qu'elles n'ont pas le même auteur :
 *
 *  - `BilanDonnees` : ce que l'application sait de l'année — manifestations,
 *    bénévoles, adhésions, comptes. Recalculé à chaque affichage, jamais saisi.
 *  - `BilanContenu` : ce que le bureau écrit — le titre, l'édito, les temps
 *    forts, les projets. Enregistré tel quel.
 *
 * Aucun chiffre n'est inventé. Quand l'année a laissé peu de traces dans
 * l'application, le bilan ne comble pas avec des nombres : il change de
 * composition (voir `composition.ts`) et s'appuie sur ce que le bureau écrit.
 *
 * Ce fichier est partagé entre le serveur et le navigateur : rien ici ne
 * touche à la base.
 */

// ---------------------------------------------------------------------------
// Ce que l'application sait
// ---------------------------------------------------------------------------

/*
 * Ces formes sont décrites par des schémas, et pas seulement par des types :
 * des chiffres figés dorment en base, et sont relus des mois plus tard par une
 * version de l'application qui a pu changer de forme entre-temps. Relus sans
 * contrôle, ils feraient planter la page le soir de l'assemblée.
 */

const nombre = z.number().int().min(0);
const centimes = z.number().int();

/** Une manifestation tenue dans l'année, avec ce qu'elle a mobilisé. */
export const bilanEvenementSchema = z.object({
  id: z.string(),
  titre: z.string(),
  /** Instant de début, ISO. */
  date: z.string(),
  lieu: z.string().nullable(),
  /** Le texte public de la fiche : jamais les notes internes de l'équipe. */
  description: z.string().nullable(),
  /** Personnes distinctes inscrites sur les créneaux. */
  benevoles: nombre,
  inscriptions: nombre,
  /** Places ouvertes, tous créneaux confondus. */
  places: nombre,
  /** Heures données, pour les seuls créneaux qui ont un début et une fin. */
  heures: z.number().min(0),
  recettesCents: centimes,
  depensesCents: centimes,
});

export type BilanEvenement = z.infer<typeof bilanEvenementSchema>;

const categorieSchema = z.object({ nom: z.string(), cents: centimes });

export type BilanCategorie = z.infer<typeof categorieSchema>;

export const bilanDonneesSchema = z.object({
  /** Année scolaire, « 2025-2026 ». */
  annee: z.string().regex(/^\d{4}-\d{4}$/),
  /** Instant du calcul, ISO : la date des chiffres quand ils sont figés. */
  calculeLe: z.string(),
  /**
   * L'année n'était pas finie au moment du calcul. Le bilan ne la compare
   * alors pas à l'année d'avant, et parle de trésorerie « à ce jour ».
   */
  enCours: z.boolean().default(false),
  /** Manifestations publiées et tenues, de la rentrée à l'été. */
  evenements: z.array(bilanEvenementSchema),
  /** Manifestations publiées puis annulées : dites, pas comptées. */
  annulations: nombre,
  reunions: z.object({
    nombre,
    /** Moyenne des « oui » par réunion ; nulle si personne n'a répondu. */
    presencesMoyennes: z.number().min(0).nullable(),
  }),
  benevolat: z.object({
    personnes: nombre,
    inscriptions: nombre,
    places: nombre,
    creneaux: nombre,
    heures: z.number().min(0),
  }),
  adherents: z.object({
    actifs: nombre,
    cotisationsCents: centimes,
    donsCents: centimes,
  }),
  comptes: z.object({
    recettesCents: centimes,
    depensesCents: centimes,
    recettes: z.array(categorieSchema),
    depenses: z.array(categorieSchema),
    /** Écritures validées de l'année, hors mouvements internes. */
    ecritures: nombre,
    /** Brouillons datés dans l'année : ils ne sont pas comptés. */
    brouillons: nombre,
    /**
     * Trésorerie au dernier jour de l'année — ou au jour du calcul si l'année
     * est en cours. Nulle quand elle ne peut pas être établie : la somme des
     * écritures n'est pas la trésorerie.
     */
    tresorerieFinCents: centimes.nullable(),
  }),
  taches: z.object({ total: nombre, faites: nombre }),
  /** Comptes administrateurs et organisateurs validés. */
  equipe: z.array(z.object({ nom: z.string() })),
  /** L'année d'avant, pour dire « +12 % » sans rien affirmer de plus. */
  precedente: z
    .object({
      annee: z.string(),
      evenements: nombre,
      benevoles: nombre,
      adherents: nombre,
      recettesCents: centimes,
      depensesCents: centimes,
      /** Écritures validées : à zéro, l'année n'était pas tenue dans l'application. */
      ecritures: nombre,
    })
    .nullable(),
  /** Manifestations publiées de l'année suivante, déjà au calendrier. */
  aVenir: z.array(z.object({ titre: z.string(), date: z.string() })),
});

export type BilanDonnees = z.infer<typeof bilanDonneesSchema>;
export type BilanAnneePrecedente = NonNullable<BilanDonnees["precedente"]>;

/** L'association telle que le bilan la nomme, et de quoi inviter à la rejoindre. */
export interface BilanIdentite {
  associationName: string;
  schoolName: string;
  logoUrl: string | null;
  contactEmail: string | null;
  /** Adresse de la page « Nous rejoindre » ; vide sans `APP_URL`. */
  joinUrl: string;
  /** La même, sans le schéma, pour être lue sur un écran. */
  joinLabel: string;
  /** La couleur principale de l'école, tirée du logo, lisible sur le papier. */
  accent: string;
  /** Sa seconde couleur, pour les pictogrammes et les filets. */
  accentSecond: string;
}

// ---------------------------------------------------------------------------
// Ce que le bureau écrit
// ---------------------------------------------------------------------------

/** Les pages du bilan, dans l'ordre où elles se suivent. */
export const BILAN_SECTIONS = [
  "une",
  "edito",
  "chiffres",
  "role",
  "agenda",
  "tempsForts",
  "benevoles",
  "adherents",
  "comptes",
  "manifestations",
  "actions",
  "equipe",
  "projets",
  "merci",
] as const;

export type BilanSectionId = (typeof BILAN_SECTIONS)[number];

export const BILAN_SECTION_LABELS: Record<BilanSectionId, string> = {
  une: "La une",
  edito: "L’édito",
  chiffres: "L’année en chiffres",
  role: "À quoi sert l’association",
  agenda: "Le fil de l’année",
  tempsForts: "Les temps forts",
  benevoles: "Les bénévoles",
  adherents: "Les adhérents",
  comptes: "Les comptes",
  manifestations: "Les comptes par manifestation",
  actions: "Ce que nous avons financé",
  equipe: "L’équipe",
  projets: "L’an prochain",
  merci: "Merci, et la suite",
};

/** La une et la dernière page tiennent le bilan : elles ne se masquent pas. */
export const BILAN_SECTIONS_FIXES: readonly BilanSectionId[] = ["une", "merci"];

const ID = z.string().trim().min(1).max(40);

/** Uniquement un fichier déposé depuis cet écran (scope privé `media`). */
const photoSchema = z
  .string()
  .regex(
    // Même alphabet que les noms de fichiers enregistrés (`lib/uploads.ts`) :
    // une barre oblique inversée, que le navigateur lit comme un « / »,
    // ferait pointer l'image ailleurs que sur un fichier déposé.
    /^\/api\/uploads\/media-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/[A-Za-z0-9._-]+$/,
    "Importez la photo depuis cet écran.",
  );

function texte(max: number) {
  return z.string().trim().max(max).default("");
}

export const bilanContenuSchema = z.object({
  /** Le grand titre de la une. Vide : l'application en propose un. */
  manchette: texte(110),
  /** La phrase sous le titre. Vide : proposée elle aussi. */
  chapo: texte(260),
  /** Date de l'assemblée, « 2026-10-15 ». */
  dateAg: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    // Un vrai jour du calendrier : « 2026-13-45 » passait la forme et faisait
    // échouer la mise en page, « 2026-02-31 » devenait le 3 mars en silence.
    .refine((jour) => {
      const instant = new Date(`${jour}T12:00:00Z`);
      return !Number.isNaN(instant.getTime()) && instant.toISOString().slice(0, 10) === jour;
    }, "Cette date n’existe pas.")
    .nullable()
    .default(null),
  lieuAg: texte(100),
  /** Le mot du bureau. Vide : un texte est proposé à partir de l'année. */
  edito: texte(1800),
  signataire: texte(70),
  fonctionSignataire: texte(70),
  /** Chiffres que l'application ne connaît pas et que le bureau ajoute. */
  chiffres: z
    .array(
      z.object({
        id: ID,
        valeur: z.string().trim().min(1).max(12),
        libelle: z.string().trim().min(1).max(60),
        detail: texte(110),
      }),
    )
    .max(6)
    .default([]),
  tempsForts: z
    .array(
      z.object({
        id: ID,
        titre: z.string().trim().min(1).max(80),
        /** Écrite comme on la dirait : « Samedi 13 juin ». */
        date: texte(40),
        texte: texte(420),
        photo: photoSchema.nullable().default(null),
      }),
    )
    .max(6)
    .default([]),
  /** Ce que l'association a payé pour les élèves et pour l'école. */
  actions: z
    .array(
      z.object({
        id: ID,
        libelle: z.string().trim().min(1).max(70),
        montantCents: z.number().int().min(0).max(100_000_000).nullable().default(null),
        detail: texte(120),
      }),
    )
    .max(8)
    .default([]),
  remerciements: texte(700),
  projets: z
    .array(
      z.object({
        id: ID,
        titre: z.string().trim().min(1).max(70),
        texte: texte(200),
      }),
    )
    .max(6)
    .default([]),
  /** Le bureau tel qu'il se présente. Vide : les comptes de l'équipe. */
  equipe: z
    .array(
      z.object({
        id: ID,
        nom: z.string().trim().min(1).max(60),
        role: texte(60),
      }),
    )
    .max(16)
    .default([]),
  /** Familles de l'établissement, pour dire quelle part adhère. */
  famillesEcole: z.number().int().min(1).max(100_000).nullable().default(null),
  /** Pages que le bureau a choisi de ne pas montrer. */
  masquees: z.array(z.enum(BILAN_SECTIONS)).max(BILAN_SECTIONS.length).default([]),
  /** Manifestations écartées du fil de l'année (une sortie interne, un doublon). */
  evenementsMasques: z.array(z.string().uuid()).max(80).default([]),
  /**
   * Le bureau atteste que les personnes photographiées, ou leurs parents, ont
   * consenti à la diffusion. Sans cela, aucune photo n'est montrée.
   */
  photoConsent: z.boolean().default(false),
});

export type BilanContenu = z.infer<typeof bilanContenuSchema>;

/**
 * Lecture tolérante : un contenu abîmé ou d'une ancienne forme ne doit pas
 * rendre le bilan inaccessible la veille de l'assemblée. On retombe sur un
 * bilan sans texte, que l'application sait composer seule.
 */
export function parseBilanContenu(raw: unknown): BilanContenu {
  const parsed = bilanContenuSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : bilanContenuSchema.parse({});
}

/** Ce que l'éditeur et la présentation reçoivent du serveur. */
export interface BilanVue {
  annee: string;
  contenu: BilanContenu;
  donnees: BilanDonnees;
  identite: BilanIdentite;
  version: number;
  /** Date à laquelle les chiffres ont été figés, ISO ; nulle s'ils suivent les données. */
  figeLe: string | null;
  enregistreLe: string | null;
}
