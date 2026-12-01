import { relations, sql } from "drizzle-orm";

import type {
  AgMinutesPayload,
  ReglesStatutaires,
} from "@/lib/documents/ag-types";
import type { HelloAssoSyncSummary } from "@/lib/helloasso/types";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Chemin relatif et non « @/ » : drizzle-kit lit ce fichier sans les alias du
// tsconfig, et cet import-ci, contrairement aux précédents, survit à la
// compilation.
import { TICKETING_KINDS } from "../ticketing";

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

/** Niveaux de droits : admin > manager (organisateur) > member (membre). */
export const roleEnum = pgEnum("role", ["admin", "manager", "member"]);

/**
 * Une réunion est un événement de l'association, pas une manifestation : une
 * fois publiée elle paraît sur le site comme les autres rendez-vous, mais on y
 * répond par une présence annoncée et non par un créneau de bénévolat.
 */
export const eventKindEnum = pgEnum("event_kind", ["event", "meeting"]);

/**
 * Ce que couvre une cotisation : une famille entière, ou chaque enfant
 * scolarisé. Cela relève des statuts et varie d'une association à l'autre —
 * `non_precise` est la valeur de départ, et tant qu'elle tient, les pages
 * publiques n'affirment rien sur ce point.
 */
/**
 * Quand l'adresse de contact est prévenue d'une inscription venue du site.
 *
 * `quotidien` est la valeur par défaut : tout est regroupé dans un seul message
 * envoyé avec les autres tâches planifiées. Ce n'est pas qu'une question de
 * confort. Le palier gratuit de Resend plafonne à 100 e-mails par jour, et
 * chaque inscription en consomme déjà un pour la confirmation au bénévole : un
 * avis à l'unité double la note, et une grosse opération peut épuiser le quota
 * en une soirée. Ce sont alors les confirmations qui sautent. Un défaut qui
 * peut casser l'envoi des confirmations n'est pas un bon défaut.
 *
 * `immediat` reste offert à qui veut savoir tout de suite, en connaissance du
 * coût.
 */
export const signupNoticeModeEnum = pgEnum("signup_notice_mode", [
  "immediat",
  "quotidien",
  "aucun",
]);

export const membershipFeeBasisEnum = pgEnum("membership_fee_basis", [
  "famille",
  "enfant",
  "non_precise",
]);

/**
 * Ce que les familles font sur le lien en ligne d'un événement. La liste vit
 * dans src/lib/ticketing.ts, avec la détection et les phrases de chaque usage.
 */
export const ticketingKindEnum = pgEnum("ticketing_kind", TICKETING_KINDS);

export const eventStatusEnum = pgEnum("event_status", [
  "draft",
  "published",
  "archived",
]);

export const taskStatusEnum = pgEnum("task_status", [
  "todo",
  "in_progress",
  "done",
]);

export const taskLeadTimeUnitEnum = pgEnum("task_lead_time_unit", [
  "days",
  "weeks",
  "months",
]);

/**
 * Comment la cotisation a été réglée.
 *
 * Ce n'est pas une information d'archive : elle décide si le règlement peut
 * être porté aux comptes tout de suite. Encaissé par une plateforme, l'argent
 * n'est pas encore sur le compte de l'association — il arrivera plus tard, en
 * un versement groupé qui peut mêler cotisations, billetterie et dons. L'écrire
 * en recette au moment de l'adhésion créerait une ligne qui ne correspond à
 * aucun mouvement bancaire, puis un doublon le jour du versement.
 */
export const paymentMethodEnum = pgEnum("payment_method", [
  "especes",
  "cheque",
  "virement",
  "helloasso",
  "autre",
]);

export const associationMemberStatusEnum = pgEnum(
  "association_member_status",
  ["active", "pending", "inactive"],
);

export const financialAccountTypeEnum = pgEnum("financial_account_type", [
  "bank",
  "cash",
]);

export const accountingCategoryTypeEnum = pgEnum(
  "accounting_category_type",
  ["income", "expense"],
);

export const accountingEntryTypeEnum = pgEnum("accounting_entry_type", [
  "income",
  "expense",
]);

export const accountingEntryStatusEnum = pgEnum("accounting_entry_status", [
  "draft",
  "posted",
]);

export const associationDocumentTypeEnum = pgEnum(
  "association_document_type",
  [
    "ag_minutes",
    "attestation",
    // Documents de la vie de l'association : ceux qu'on ressort à la demande
    // d'une mairie, d'une banque ou de l'école.
    "statutes",
    "internal_rules",
    "insurance",
    "agreement",
    "other",
  ],
);

export const associationDocumentStatusEnum = pgEnum(
  "association_document_status",
  ["draft", "final", "archived"],
);

export const outboundMailProviderEnum = pgEnum("outbound_mail_provider", [
  "resend",
  "smtp",
]);

export const outboundMailTestStatusEnum = pgEnum(
  "outbound_mail_test_status",
  ["untested", "success", "failed"],
);

export const oauthTokenTypeEnum = pgEnum("oauth_token_type", [
  "access",
  "refresh",
]);

/**
 * Cycle de vie d'un envoi vers un appareil. `sent` signifie « accepté par le
 * service de notification », ce qui ne prouve rien de l'appareil : seul
 * `received`, renvoyé par le service worker à la réception, l'atteste.
 */
export const pushDeliveryStatusEnum = pgEnum("push_delivery_status", [
  "queued",
  "sent",
  "failed",
  "received",
  "opened",
]);

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull().default("member"),
  /** Identifiant de chat Telegram, pour recevoir les notifications. */
  telegramChatId: text("telegram_chat_id"),
  /** Incrémenté à chaque changement de mot de passe pour invalider les sessions émises avant. */
  sessionEpoch: integer("session_epoch").notNull().default(0),
  /** Date à laquelle le guide de première connexion a été suivi ou passé. */
  onboardingSeenAt: timestamp("onboarding_seen_at", { withTimezone: true }),
  /** Interrupteur des notifications sur appareil, à la main du membre. */
  pushEnabled: boolean("push_enabled").notNull().default(true),
  /**
   * Validation du compte par un administrateur. `null` : compte en attente.
   *
   * L'inscription reste ouverte à tous — c'est ainsi qu'un nouveau bénévole
   * rejoint l'équipe sans qu'on lui crée son compte — mais un compte que
   * personne n'a validé ne voit rien : le rôle « membre » ouvre les notes
   * internes, les brouillons et l'annuaire de l'équipe, et n'importe qui sur
   * Internet pouvait se l'attribuer. Seul le tout premier compte, qui devient
   * administrateur, est validé d'office : il n'y a encore personne pour le faire.
   */
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  /**
   * L'administrateur qui a validé le compte. Nul pour le premier compte et pour
   * ceux qui existaient avant la validation, tenus pour validés à leur création.
   */
  approvedBy: uuid("approved_by").references((): AnyPgColumn => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const events = pgTable("events", {
  id: uuid("id").defaultRandom().primaryKey(),
  /** « event » : manifestation ouverte aux familles. « meeting » : réunion interne. */
  kind: eventKindEnum("kind").notNull().default("event"),
  title: text("title").notNull(),
  /**
   * Consignes réservées à l'équipe : jamais rendues hors du tableau de bord.
   * Tout ce qui doit être lu par les visiteurs va dans `publicDescription`.
   */
  description: text("description"),
  /** Texte affiché sur l'accueil public et sur la page d'inscription. */
  publicDescription: text("public_description"),
  /**
   * Lien de paiement en ligne de l'événement (HelloAsso le plus souvent) :
   * billetterie, boutique, collecte, adhésion… Présenté aux familles comme une
   * action distincte du bénévolat : « je réserve ma place » ou « je passe
   * commande » n'est pas « je donne un coup de main ».
   * `null` quand l'événement n'a rien à régler en ligne — rien n'est alors
   * affiché.
   */
  ticketingUrl: text("ticketing_url"),
  /**
   * Usage du lien choisi par l'organisateur. `null` : automatique — deviné
   * d'après l'adresse HelloAsso, et à défaut « billetterie », le seul sens
   * qu'avait le champ jusqu'ici. Stocker le choix plutôt que le résultat de la
   * détection laisse une adresse corrigée plus tard être relue d'elle-même.
   */
  ticketingKind: ticketingKindEnum("ticketing_kind"),
  location: text("location"),
  startAt: timestamp("start_at", { withTimezone: true }).notNull(),
  endAt: timestamp("end_at", { withTimezone: true }),
  status: eventStatusEnum("status").notNull().default("draft"),
  /**
   * Date d'annulation, ou `null` si l'événement tient toujours.
   *
   * Une date plutôt qu'un statut : « annulé » n'est pas l'opposé de « publié »,
   * c'est une chose qui arrive à un événement publié. Garder les deux permet de
   * dire « publié, puis annulé », et de savoir quand — ce que le message envoyé
   * aux inscrits et le journal d'audit ont besoin de rappeler.
   *
   * Un événement annulé reste visible et gardé : les inscrits doivent pouvoir
   * le retrouver, et l'équipe savoir ce qui a été décommandé. Ce sont ses
   * tâches qui cessent — inutile de relancer qui que ce soit sur la
   * préparation d'une fête qui n'aura pas lieu.
   */
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  /** Compteur d'édition (verrou optimiste : rejette les écritures concurrentes périmées). */
  version: integer("version").notNull().default(0),
  /** Jeton public pour le lien d'inscription des bénévoles. */
  shareToken: text("share_token").notNull().unique(),
  createdBy: uuid("created_by").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (t) => ({
  statusStartIdx: index("events_status_start_idx").on(t.status, t.startAt),
}));

/** Réponse d'un membre à une réunion. « maybe » existe parce que c'est la vérité. */
export const meetingAttendanceStatusEnum = pgEnum("meeting_attendance_status", [
  "yes",
  "maybe",
  "no",
]);

/**
 * Présence annoncée à une réunion.
 *
 * Deux populations dans la même table : les membres connectés (`userId`
 * renseigné, le nom vient du compte) et les parents venus par le lien public
 * (`userId` nul, coordonnées saisies dans le formulaire). Les réunions étant
 * ouvertes aux familles, séparer les deux en deux tables aurait obligé chaque
 * comptage à faire une union — et un oubli quelque part aurait fait disparaître
 * des présents de la liste.
 *
 * La liste reste réservée aux membres : la table n'est lue que derrière une
 * session, jamais par une page publique.
 */
export const meetingAttendance = pgTable(
  "meeting_attendance",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** Renseigné pour un membre connecté, nul pour une réponse publique. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    status: meetingAttendanceStatusEnum("status").notNull(),
    /** Coordonnées d'un parent non connecté ; nulles pour un membre. */
    name: text("name"),
    email: text("email"),
    phone: text("phone"),
    /** Jeton de retrait autonome (lien public dans l'e-mail de confirmation). */
    cancelToken: text("cancel_token"),
    /** Mot laissé à l'équipe : « j'arriverai en retard », « je peux visio ». */
    note: text("note"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    // Une seule réponse par membre : changer d'avis met à jour la ligne. Les
    // réponses publiques ont un user_id nul, que Postgres tient pour distinct
    // les uns des autres : elles ne se marchent pas dessus ici.
    uniqueParPersonne: uniqueIndex("meeting_attendance_event_user_unique").on(
      t.eventId,
      t.userId,
    ),
    // Anti-doublon des réponses publiques : un même e-mail ne répond qu'une
    // fois par réunion — s'il revient, sa réponse est mise à jour.
    eventEmailIdx: uniqueIndex("meeting_attendance_event_email_unique")
      .on(t.eventId, sql`lower(${t.email})`)
      .where(sql`${t.userId} is null and ${t.email} is not null`),
    cancelTokenIdx: uniqueIndex("meeting_attendance_cancel_token_idx").on(
      t.cancelToken,
    ),
    eventIdx: index("meeting_attendance_event_idx").on(t.eventId),
    // Une ligne dit toujours qui vient : soit un compte, soit un nom saisi.
    // Sans cette garantie, la liste des présents afficherait des lignes vides.
    identifiable: check(
      "meeting_attendance_identite",
      sql`${t.userId} is not null or ${t.name} is not null`,
    ),
  }),
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    /** Durée canonique en jours, utilisée par les tris, rappels et recalculs. */
    leadTimeDays: integer("lead_time_days").notNull().default(7),
    /** Valeur et unité choisies par l'utilisateur, conservées pour l'affichage. */
    leadTimeValue: integer("lead_time_value").notNull().default(7),
    leadTimeUnit: taskLeadTimeUnitEnum("lead_time_unit")
      .notNull()
      .default("days"),
    /** Date de début de traitement calculée = événement - durée d'anticipation. */
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    status: taskStatusEnum("status").notNull().default("todo"),
    /** Ordre d'affichage dans la check-list (réordonnable). */
    position: integer("position").notNull().default(0),
    /** Compteur d'édition (verrou optimiste). */
    version: integer("version").notNull().default(0),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    eventIdx: index("tasks_event_idx").on(t.eventId),
    statusDueIdx: index("tasks_status_due_idx").on(t.status, t.dueAt),
    leadTimeValueCheck: check(
      "tasks_lead_time_value_check",
      sql`${t.leadTimeValue} >= 0`,
    ),
    leadTimeConsistencyCheck: check(
      "tasks_lead_time_consistency_check",
      sql`${t.leadTimeDays} = ${t.leadTimeValue} * case ${t.leadTimeUnit} when 'days' then 1 when 'weeks' then 7 when 'months' then 30 end`,
    ),
  }),
);

export const taskAssignees = pgTable(
  "task_assignees",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.taskId, t.userId] }),
    userIdx: index("task_assignees_user_idx").on(t.userId),
  }),
);

export const volunteerSlots = pgTable(
  "volunteer_slots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    startAt: timestamp("start_at", { withTimezone: true }),
    endAt: timestamp("end_at", { withTimezone: true }),
    /** Nombre de bénévoles recherchés pour ce créneau. */
    capacity: integer("capacity").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    eventIdx: index("volunteer_slots_event_idx").on(t.eventId),
  }),
);

export const volunteerSignups = pgTable(
  "volunteer_signups",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slotId: uuid("slot_id")
      .notNull()
      .references(() => volunteerSlots.id, { onDelete: "cascade" }),
    /** Renseigné si le bénévole est un membre connecté, sinon null (inscription publique). */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    /** Jeton de désinscription autonome (lien public dans l'e-mail de confirmation). */
    cancelToken: text("cancel_token"),
    /** Horodatage du rappel J-1 envoyé au bénévole (anti-doublon). */
    remindedAt: timestamp("reminded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    slotIdx: index("volunteer_signups_slot_idx").on(t.slotId),
    userIdx: index("volunteer_signups_user_idx").on(t.userId),
    cancelTokenIdx: uniqueIndex("volunteer_signups_cancel_token_idx").on(
      t.cancelToken,
    ),
    // Anti-doublon : un même e-mail ne peut s'inscrire qu'une fois par créneau.
    slotEmailIdx: uniqueIndex("volunteer_signups_slot_email_idx")
      .on(t.slotId, sql`lower(${t.email})`)
      .where(sql`${t.email} is not null`),
  }),
);

/** Jetons de réinitialisation de mot de passe (à usage unique, expirables). */
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Demandes de compte dont l'adresse n'est pas encore confirmée.
 *
 * Une demande n'est pas un compte : elle n'entre dans `users` qu'une fois le
 * lien reçu par e-mail ouvert, et c'est à ce moment-là que la personne choisit
 * son mot de passe. Sans cette étape, n'importe qui pouvait déposer une
 * demande au nom et à l'adresse d'un parent connu du bureau, et se la voir
 * valider. Tant qu'elle n'est pas confirmée, une demande n'apparaît nulle
 * part — ni dans l'écran Utilisateurs, ni dans les avis au bureau — et elle
 * s'efface d'elle-même à son expiration.
 *
 * Chaque envoi du formulaire admis sous les plafonds laisse une ligne, que
 * l'adresse ait déjà un compte ou non : ce sont elles qui comptent les
 * demandes, au total et par connexion sur l'heure, par adresse sur la journée,
 * pour que le formulaire ne serve pas à inonder une boîte au nom de
 * l'association. La ligne est écrite avant la réponse, sans jeton ; le jeton
 * ne s'y ajoute qu'ensuite, si un lien part. Pour une adresse déjà inscrite,
 * ou une demande restée sans suite, elle n'en a donc jamais.
 */
export const accountRequests = pgTable(
  "account_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** Toujours en minuscules : c'est ainsi que `users.email` est comparé. */
    email: text("email").notNull(),
    /** Le nom saisi, repris dans le formulaire de confirmation, où il se corrige. */
    name: text("name").notNull(),
    /** Empreinte du jeton envoyé ; nulle quand aucun lien n'est parti. */
    tokenHash: text("token_hash"),
    /**
     * Connexion d'où vient la demande, lue comme le journal d'audit la lit.
     * Elle ne sert qu'au plafond par connexion, et s'efface avec la ligne.
     */
    ipAddress: text("ip_address"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    tokenIdx: uniqueIndex("account_requests_token_idx").on(t.tokenHash),
    emailIdx: index("account_requests_email_idx").on(t.email, t.createdAt),
    ipIdx: index("account_requests_ip_idx").on(t.ipAddress, t.createdAt),
    createdIdx: index("account_requests_created_idx").on(t.createdAt),
  }),
);

/** Pourquoi une demande de compte n'a pas eu de suite. */
export type AccountRequestDropReason =
  /** Trop de demandes dans l'heure, toutes connexions confondues. */
  | "plafond_general"
  /** Trop de demandes dans l'heure depuis la même connexion. */
  | "plafond_connexion"
  /** Trop de messages partis vers la même adresse dans la journée. */
  | "plafond_adresse"
  /** Trop de comptes attendent déjà une décision du bureau. */
  | "comptes_en_attente";

/**
 * Demandes de compte écartées par un plafond, comptées par heure et par motif.
 *
 * Un compteur plutôt qu'une ligne par refus : un robot qui insiste ferait
 * grossir la table d'autant, et la ligne garderait l'adresse d'une personne
 * qui n'a rien demandé. Il ne reste que des nombres, que le récapitulatif
 * quotidien et l'écran Utilisateurs montrent au bureau — sans eux, un
 * formulaire fermé par un abus ne se remarquait pas.
 */
export const accountRequestDrops = pgTable(
  "account_request_drops",
  {
    /** Début de l'heure, tronqué par Postgres. */
    hour: timestamp("hour", { withTimezone: true }).notNull(),
    reason: text("reason").$type<AccountRequestDropReason>().notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.hour, t.reason] }),
  }),
);

/**
 * Compteurs du limiteur de débit partagé (lib/services/rate-limit.ts), un par
 * seau, clé et fenêtre.
 *
 * La clé n'est jamais une adresse ou une IP en clair, mais leur empreinte
 * HMAC : la table dit qu'une même source a insisté, pas qui elle est, et une
 * copie de la base n'apprend rien de plus. Les lignes d'une fenêtre close ne
 * servent plus à rien ; le cron quotidien les efface.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    /** L'usage limité : « connexion:adresse », « contact:ip »… */
    bucket: text("bucket").notNull(),
    /** Empreinte de ce qui est compté (adresse, IP, compte, événement). */
    key: text("key").notNull(),
    /** Début de la fenêtre, aligné sur sa durée. */
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    /** Fin de la fenêtre : c'est elle qui dit quand la ligne peut partir. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.bucket, t.key, t.windowStart] }),
    expiresIdx: index("rate_limits_expires_idx").on(t.expiresAt),
  }),
);

/**
 * Sessions fermées avant leur échéance : une déconnexion, un « se déconnecter
 * de tous les appareils » qui passe par ici pour la session courante.
 *
 * La session vit dans un cookie signé, valable sept jours : effacer le cookie
 * ne suffit pas, une copie volée resterait valable jusqu'au bout. Seules les
 * sessions fermées ont une ligne, gardée jusqu'à l'échéance du jeton — au-delà
 * il est refusé de lui-même — et la lecture se fait dans la même requête que
 * celle du compte, que la session relit déjà à chaque page.
 */
export const revokedSessions = pgTable(
  "revoked_sessions",
  {
    /** Identifiant `sid` porté par le jeton, ou empreinte d'un jeton ancien. */
    sessionId: text("session_id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Échéance du jeton révoqué : la ligne peut partir ensuite. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    expiresIdx: index("revoked_sessions_expires_idx").on(t.expiresAt),
  }),
);

/** Journal des notifications envoyées : évite les doublons (un rappel par tâche/membre/type). */
export const notificationsLog = pgTable(
  "notifications_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** "reminder" (bientôt dû) ou "overdue" (en retard). */
    kind: text("kind").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    uniqueNotif: uniqueIndex("notifications_log_task_user_kind_idx").on(
      t.taskId,
      t.userId,
      t.kind,
    ),
  }),
);

/** Modèle de check-list réutilisable, éditable depuis le tableau de bord. */
export const checklistTemplates = pgTable("checklist_templates", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  /** Liste de tâches avec durée canonique et unité d'affichage. */
  tasks: jsonb("tasks")
    .$type<
      {
        title: string;
        leadTimeDays: number;
        leadTimeValue?: number;
        leadTimeUnit?: "days" | "weeks" | "months";
        description?: string;
      }[]
    >()
    .notNull()
    .default(sql`'[]'::jsonb`),
  /** Compteur d'édition (verrou optimiste). */
  version: integer("version").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Adhérent de l'association, distinct d'un compte applicatif. */
export const associationMembers = pgTable(
  "association_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** Liaison facultative vers le compte utilisé pour se connecter. */
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email"),
    phone: text("phone"),
    /**
     * Civilité, comme l'Apel départementale l'attend dans son tableau des
     * familles adhérentes : `M`, `Mme` ou `Mrme` (un couple).
     */
    civility: text("civility"),
    /** Numéro dans la voie, avec son indice (« 6 », « 12 bis »). */
    streetNumber: text("street_number"),
    /** La voie : « route de Mouilleron-le-Captif », « rue des Lilas ». */
    addressLine1: text("address_line_1"),
    /** Complément : résidence, bâtiment, lotissement. */
    addressLine2: text("address_line_2"),
    /** Lieu-dit, ou commune déléguée d'une commune nouvelle. */
    locality: text("locality"),
    postalCode: text("postal_code"),
    city: text("city"),
    country: text("country").notNull().default("France"),
    /**
     * La part nationale de la cotisation (versée au mouvement des Apel) est
     * réglée par la famille dans un autre établissement — un aîné scolarisé
     * ailleurs. La famille figure alors dans le second onglet du tableau de
     * l'Apel départementale, avec le nom de cet établissement.
     */
    nationalFeeElsewhere: boolean("national_fee_elsewhere")
      .notNull()
      .default(false),
    otherSchoolName: text("other_school_name"),
    status: associationMemberStatusEnum("status")
      .notNull()
      .default("pending"),
    /** Année scolaire au format 2026-2027. */
    schoolYear: text("school_year").notNull(),
    membershipFeeCents: integer("membership_fee_cents").notNull().default(0),
    /**
     * Don facultatif versé en plus de la cotisation (comme le proposent les
     * formulaires d'adhésion HelloAsso). Tenu à part de la cotisation : c'est
     * une autre recette, qui se comptabilise dans une catégorie de dons.
     */
    donationCents: integer("donation_cents").notNull().default(0),
    feePaidAt: timestamp("fee_paid_at", { withTimezone: true }),
    /** Null tant que le mode n'a pas été précisé : on ne devine pas. */
    feePaymentMethod: paymentMethodEnum("fee_payment_method"),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    notes: text("notes"),
    /**
     * Adhésion HelloAsso d'où vient le paiement (`item.id` de l'API v5) :
     * la synchronisation ne l'importe qu'une fois, même si l'adhérent est
     * renommé ou change d'adresse entre-temps.
     */
    helloassoItemId: text("helloasso_item_id"),
    /** Commande HelloAsso (`order.id`), pour retrouver le reçu côté HelloAsso. */
    helloassoOrderId: text("helloasso_order_id"),
    version: integer("version").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    helloassoItemIdx: uniqueIndex("association_members_helloasso_item_idx")
      .on(t.helloassoItemId)
      .where(sql`${t.helloassoItemId} is not null`),
    userIdx: uniqueIndex("association_members_user_idx")
      .on(t.userId)
      .where(sql`${t.userId} is not null`),
    statusSchoolYearIdx: index(
      "association_members_status_school_year_idx",
    ).on(t.status, t.schoolYear),
    nameIdx: index("association_members_name_idx").on(t.lastName, t.firstName),
    feeCheck: check(
      "association_members_membership_fee_cents_check",
      sql`${t.membershipFeeCents} >= 0`,
    ),
    donationCheck: check(
      "association_members_donation_cents_check",
      sql`${t.donationCents} >= 0`,
    ),
    civilityCheck: check(
      "association_members_civility_check",
      sql`${t.civility} is null or ${t.civility} in ('M', 'Mme', 'Mrme')`,
    ),
  }),
);

/**
 * Lien envoyé à un adhérent pour qu'il complète lui-même sa fiche (adresse
 * postale, civilité, téléphone…), sans compte ni mot de passe.
 *
 * Seule l'empreinte du jeton est gardée. Un nouveau lien remplace le
 * précédent (`revokedAt`) ; un lien sert jusqu'à son expiration, pour qu'une
 * famille puisse corriger une faute de frappe. `completedAt` note le premier
 * enregistrement.
 */
export const memberUpdateRequests = pgTable(
  "member_update_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => associationMembers.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    /** Adresse à laquelle le lien est parti (l'adhérent peut la changer). */
    sentTo: text("sent_to").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    tokenIdx: uniqueIndex("member_update_requests_token_idx").on(t.tokenHash),
    memberIdx: index("member_update_requests_member_idx").on(
      t.memberId,
      t.createdAt,
    ),
  }),
);

/** Compte de trésorerie réel : compte bancaire ou caisse. */
export const financialAccounts = pgTable(
  "financial_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    type: financialAccountTypeEnum("type").notNull(),
    description: text("description"),
    /**
     * Numéro du compte tel qu'il figure sur les relevés de la banque (onze
     * chiffres au Crédit Mutuel, « N° 00020911101 »). Renseigné au premier
     * relevé importé, il permet ensuite de refuser un relevé qui concerne un
     * autre compte, et de choisir le bon compte sans rien demander. Ce n'est
     * pas un secret : il figure aussi sur un RIB.
     */
    bankAccountNumber: text("bank_account_number"),
    /**
     * Solde de départ du compte, et le jour dont il est le solde (en fin de
     * journée) : la trésorerie réelle ne part pas de zéro. Le solde du compte
     * est ce solde plus les écritures validées postérieures. Rempli au
     * premier relevé importé (le solde d'ouverture du plus ancien relevé), ou
     * saisi à la main.
     */
    openingBalanceCents: integer("opening_balance_cents"),
    openingBalanceDate: timestamp("opening_balance_date", { withTimezone: true }),
    /**
     * Compte du plan comptable pour l'export (FEC) : « 512000 » pour une
     * banque, « 530000 » pour une caisse. Vide, l'export en attribue un.
     */
    ledgerCode: text("ledger_code"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    typeActiveIdx: index("financial_accounts_type_active_idx").on(
      t.type,
      t.isActive,
    ),
    /** Solde de départ et sa date vont ensemble. */
    openingBalanceCheck: check(
      "financial_accounts_opening_balance_check",
      sql`(${t.openingBalanceCents} is null) = (${t.openingBalanceDate} is null)`,
    ),
    /** Un numéro de compte bancaire ne désigne qu'un compte de trésorerie. */
    bankAccountNumberIdx: uniqueIndex("financial_accounts_bank_account_number_idx")
      .on(t.bankAccountNumber)
      .where(sql`${t.bankAccountNumber} is not null`),
  }),
);

/** Catégorie analytique de recette ou de dépense. */
export const accountingCategories = pgTable(
  "accounting_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    type: accountingCategoryTypeEnum("type").notNull(),
    description: text("description"),
    /**
     * Compte du plan comptable associatif pour l'export (FEC) : « 756000 »
     * pour les cotisations, « 627000 » pour les frais bancaires… Vide,
     * l'export le déduit du nom de la catégorie.
     */
    ledgerCode: text("ledger_code"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    typeActiveIdx: index("accounting_categories_type_active_idx").on(
      t.type,
      t.isActive,
    ),
  }),
);

/** Mouvement de trésorerie. Les montants sont toujours stockés en centimes. */
export const accountingEntries = pgTable(
  "accounting_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: accountingEntryTypeEnum("type").notNull(),
    status: accountingEntryStatusEnum("status").notNull().default("draft"),
    accountId: uuid("account_id").references(() => financialAccounts.id, {
      onDelete: "set null",
    }),
    categoryId: uuid("category_id").references(() => accountingCategories.id, {
      onDelete: "set null",
    }),
    /**
     * Événement financé par l'écriture, pour établir le bilan d'une kermesse ou
     * d'une vente. Facultatif : les frais courants n'en dépendent pas. La
     * suppression d'un événement ne supprime jamais l'écriture comptable.
     */
    eventId: uuid("event_id").references(() => events.id, {
      onDelete: "set null",
    }),
    label: text("label").notNull(),
    amountCents: integer("amount_cents").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    counterparty: text("counterparty"),
    paymentMethod: text("payment_method"),
    reference: text("reference"),
    notes: text("notes"),
    attachmentUrl: text("attachment_url"),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    version: integer("version").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    occurredAtIdx: index("accounting_entries_occurred_at_idx").on(
      t.occurredAt,
    ),
    statusOccurredAtIdx: index(
      "accounting_entries_status_occurred_at_idx",
    ).on(t.status, t.occurredAt),
    accountIdx: index("accounting_entries_account_idx").on(t.accountId),
    categoryIdx: index("accounting_entries_category_idx").on(t.categoryId),
    eventIdx: index("accounting_entries_event_idx").on(t.eventId),
    amountCheck: check(
      "accounting_entries_amount_cents_check",
      sql`${t.amountCents} > 0`,
    ),
  }),
);

/**
 * Relevé bancaire importé, pour un compte : un PDF peut en décrire plusieurs
 * (compte courant et livret), chacun devient une ligne ici.
 *
 * Le fichier reste dans les pièces de la comptabilité : c'est la preuve de ce
 * qui a été importé. Les soldes lus sont gardés tels qu'imprimés : l'import
 * n'a été accepté que parce qu'ils concordaient avec les opérations.
 */
export const bankStatementImports = pgTable(
  "bank_statement_imports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** Banque émettrice (format du relevé). Texte plutôt qu'énumération : la liste grandira. */
    bank: text("bank").notNull(),
    accountId: uuid("account_id").references(() => financialAccounts.id, {
      onDelete: "set null",
    }),
    /** Numéro du compte imprimé sur le relevé, voir `financialAccounts.bankAccountNumber`. */
    accountNumber: text("account_number").notNull(),
    accountLabel: text("account_label"),
    iban: text("iban"),
    statementDate: timestamp("statement_date", { withTimezone: true }),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    openingBalanceCents: integer("opening_balance_cents").notNull(),
    closingBalanceCents: integer("closing_balance_cents").notNull(),
    totalDebitCents: integer("total_debit_cents").notNull(),
    totalCreditCents: integer("total_credit_cents").notNull(),
    fileUrl: text("file_url").notNull(),
    fileName: text("file_name"),
    /** Empreinte SHA-256 du PDF : le même fichier ne s'importe qu'une fois par compte. */
    fileSha256: text("file_sha256").notNull(),
    importedCount: integer("imported_count").notNull().default(0),
    linkedCount: integer("linked_count").notNull().default(0),
    skippedCount: integer("skipped_count").notNull().default(0),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    fileAccountIdx: uniqueIndex("bank_statement_imports_file_account_idx").on(
      t.fileSha256,
      t.accountNumber,
    ),
    accountIdx: index("bank_statement_imports_account_idx").on(
      t.accountId,
      t.periodEnd,
    ),
    bankCheck: check(
      "bank_statement_imports_bank_check",
      sql`${t.bank} in ('credit_mutuel')`,
    ),
  }),
);

/**
 * Opération lue sur un relevé, et ce qu'on en a fait : une écriture créée
 * (`imported`), rattachée à une écriture qui existait déjà (`linked`), ou
 * écartée (`skipped`).
 *
 * L'empreinte (banque, compte, dates, sens, montant, libellé complet, rang
 * parmi les opérations identiques du relevé) est unique : une opération déjà
 * traitée n'est jamais importée deux fois, même si le relevé est redéposé.
 * Garder aussi les lignes écartées, c'est ne pas reposer la question.
 *
 * L'écriture n'est jamais modifiée par ce rattachement : le mouvement d'une
 * écriture validée (montant, date, sens, compte) ne change plus. La
 * suppression d'un brouillon importé laisse la ligne, sans écriture.
 */
export const bankStatementLines = pgTable(
  "bank_statement_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    importId: uuid("import_id")
      .notNull()
      .references(() => bankStatementImports.id, { onDelete: "cascade" }),
    fingerprint: text("fingerprint").notNull(),
    operationDate: timestamp("operation_date", { withTimezone: true }).notNull(),
    valueDate: timestamp("value_date", { withTimezone: true }),
    label: text("label").notNull(),
    details: text("details"),
    amountCents: integer("amount_cents").notNull(),
    direction: text("direction").notNull(),
    decision: text("decision").notNull(),
    entryId: uuid("entry_id").references(() => accountingEntries.id, {
      onDelete: "set null",
    }),
    /**
     * Retrait ou versement d'espèces : l'écriture miroir passée en caisse, pour
     * que le mouvement interne s'annule dans le résultat, et qu'annuler l'import
     * la retire aussi.
     */
    cashEntryId: uuid("cash_entry_id").references(() => accountingEntries.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    fingerprintIdx: uniqueIndex("bank_statement_lines_fingerprint_idx").on(
      t.fingerprint,
    ),
    importIdx: index("bank_statement_lines_import_idx").on(t.importId),
    /**
     * Une écriture n'appartient qu'à une opération de relevé, qu'elle y soit
     * rattachée, importée ou miroir en caisse. Le service le vérifie sous
     * verrou ; l'index tranche si deux imports simultanés (sur deux comptes,
     * donc sans verrou commun) visaient la même écriture sans compte.
     */
    entryIdx: uniqueIndex("bank_statement_lines_entry_idx")
      .on(t.entryId)
      .where(sql`${t.entryId} is not null`),
    cashEntryIdx: uniqueIndex("bank_statement_lines_cash_entry_idx")
      .on(t.cashEntryId)
      .where(sql`${t.cashEntryId} is not null`),
    amountCheck: check(
      "bank_statement_lines_amount_cents_check",
      sql`${t.amountCents} > 0`,
    ),
    directionCheck: check(
      "bank_statement_lines_direction_check",
      sql`${t.direction} in ('debit', 'credit')`,
    ),
    decisionCheck: check(
      "bank_statement_lines_decision_check",
      sql`${t.decision} in ('imported', 'linked', 'skipped')`,
    ),
  }),
);

/**
 * Boîte à justificatifs : un reçu déposé avant que son écriture existe (voir
 * `src/lib/accounting/receipts.ts`).
 *
 * La ligne ne vit que le temps de l'attente. Associé à son écriture, le
 * fichier devient l'`attachmentUrl` de celle-ci et la ligne est supprimée :
 * l'historique (dépôt, association, suppression) reste au journal d'audit.
 * Le libellé, le montant et la date sont facultatifs : ils ne servent qu'à
 * retrouver l'écriture, rien ne les recopie dans la comptabilité.
 */
export const accountingReceipts = pgTable(
  "accounting_receipts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** `/api/uploads/accounting-<uuid>/<nom>` : un fichier n'attend qu'une fois. */
    fileUrl: text("file_url").notNull().unique(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    /** Ce que c'est, en quelques mots (« Courses kermesse »). */
    label: text("label"),
    /** Montant lu sur le reçu, en centimes : il aide à trouver l'écriture. */
    amountCents: integer("amount_cents"),
    /** Jour du reçu, enregistré à minuit, heure de Paris. */
    receiptDate: timestamp("receipt_date", { withTimezone: true }),
    uploadedBy: uuid("uploaded_by").references(() => users.id, {
      onDelete: "set null",
    }),
    version: integer("version").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    createdAtIdx: index("accounting_receipts_created_at_idx").on(t.createdAt),
    amountCheck: check(
      "accounting_receipts_amount_cents_check",
      sql`${t.amountCents} is null or ${t.amountCents} > 0`,
    ),
  }),
);

/** PV d'AG, attestation nominative, ou document officiel de l'association. */
export const associationDocuments = pgTable(
  "association_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: associationDocumentTypeEnum("type").notNull(),
    status: associationDocumentStatusEnum("status")
      .notNull()
      .default("draft"),
    title: text("title").notNull(),
    documentDate: timestamp("document_date", { withTimezone: true }).notNull(),
    content: text("content").notNull().default(""),
    /**
     * Procès-verbal d'assemblée générale rédigé section par section. Nul pour
     * tous les autres documents, et pour les PV saisis en texte libre avant
     * l'éditeur guidé — qui continuent de fonctionner tels quels.
     */
    payload: jsonb("payload").$type<AgMinutesPayload>(),
    /**
     * Qui fait foi de `content` : la saisie directe, ou la composition à partir
     * du payload. Sans ce témoin, un `update_association_document` passé par le
     * serveur MCP écrivait `content`, et l'enregistrement suivant de l'éditeur
     * l'écrasait en silence.
     */
    contentSource: text("content_source").notNull().default("manual"),
    /** Finalisé n'est pas signé : le classeur mentirait sans cette date. */
    signedAt: timestamp("signed_at", { withTimezone: true }),
    memberId: uuid("member_id").references(() => associationMembers.id, {
      onDelete: "set null",
    }),
    fileUrl: text("file_url"),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    version: integer("version").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    typeStatusDateIdx: index(
      "association_documents_type_status_date_idx",
    ).on(t.type, t.status, t.documentDate),
    memberIdx: index("association_documents_member_idx").on(t.memberId),
    contentSourceCheck: check(
      "association_documents_content_source_check",
      sql`${t.contentSource} in ('manual','payload')`,
    ),
  }),
);

/** Pièces jointes d'un événement : devis, affiche, attestation, plan de salle. */
export const eventAttachments = pgTable(
  "event_attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    fileUrl: text("file_url").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    eventIdx: index("event_attachments_event_idx").on(t.eventId),
  }),
);

/** Réglages métier modifiables sans reconstruire ni redémarrer l'application. */
export const associationSettings = pgTable(
  "association_settings",
  {
    id: text("id").primaryKey().default("default"),
    associationName: text("association_name")
      .notNull()
      .default("APEL Manager"),
    schoolName: text("school_name")
      .notNull()
      .default("Votre établissement"),
    contactEmail: text("contact_email"),
    rna: text("rna").notNull().default(""),
    /**
     * Siège social déclaré en préfecture. Un procès-verbal d'assemblée
     * générale, une attestation ou un courrier à la banque identifient
     * l'association par son nom, son RNA et son siège : sans cette adresse,
     * aucun des trois n'est complet. Vide tant qu'elle n'a pas été renseignée
     * — les documents le signalent plutôt que d'inventer.
     */
    headquarters: text("headquarters").notNull().default(""),
    /**
     * Le montant de la cotisation annuelle, en centimes, tel que l'association
     * choisit de le publier.
     *
     * `null` n'est pas zéro : c'est « non publié ». La distinction compte, car
     * une association peut très bien afficher une cotisation libre à 0 €, et la
     * page publique ne doit pas confondre les deux — elle renvoie au bureau
     * dans le premier cas, elle annonce un montant dans le second.
     *
     * Sans rapport avec `associationMembers.membershipFeeCents`, qui enregistre
     * ce qu'une famille a réellement réglé cette année-là : celui-ci est un
     * tarif affiché, celui-là une recette constatée.
     */
    membershipFeeCents: integer("membership_fee_cents"),
    membershipFeeBasis: membershipFeeBasisEnum("membership_fee_basis")
      .notNull()
      .default("non_precise"),
    /**
     * La marche à suivre pour régler, en une phrase écrite par le bureau :
     * c'est la seule façon honnête de couvrir des circuits qui vont du chèque
     * remis en classe au prélèvement sur la facture de scolarité.
     */
    membershipFeeNote: text("membership_fee_note").notNull().default(""),
    signupNoticeMode: signupNoticeModeEnum("signup_notice_mode")
      .notNull()
      .default("quotidien"),
    /**
     * Fin de la dernière fenêtre récapitulée. Elle n'avance qu'une fois le
     * récapitulatif réellement parti : si l'envoi échoue, la fenêtre reste
     * ouverte et rien n'est perdu au passage suivant.
     */
    signupDigestSentAt: timestamp("signup_digest_sent_at", {
      withTimezone: true,
    }),
    /**
     * Ce que prévoient les statuts : quorum, majorités, délai de convocation,
     * règle de voix. Lu une fois, réutilisé par toutes les assemblées. Vide,
     * l'application s'abstient de tout verdict plutôt que d'en inventer un.
     */
    statutoryRules: jsonb("statutory_rules")
      .$type<ReglesStatutaires>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    /**
     * Logo affiché sur le site et dans l'espace de travail. Chemin d'un fichier
     * du scope `branding` ; vide, l'application utilise le logo neutre livré
     * avec l'image.
     */
    logoUrl: text("logo_url"),
    taskReminderWindowDays: integer("task_reminder_window_days")
      .notNull()
      .default(3),
    volunteerReminderWindowDays: integer("volunteer_reminder_window_days")
      .notNull()
      .default(2),
    telegramEnabled: boolean("telegram_enabled").notNull().default(false),
    /** Token du bot chiffré ; jamais exposé par une API de lecture. */
    encryptedTelegramBotToken: text("encrypted_telegram_bot_token"),
    telegramTokenLastFour: text("telegram_token_last_four"),
    /**
     * Identité renvoyée par Telegram lors de la vérification du token. Sa
     * présence atteste que le token a été accepté ; le nom sert à indiquer
     * aux membres quel bot contacter.
     */
    telegramBotUsername: text("telegram_bot_username"),
    telegramTokenVerifiedAt: timestamp("telegram_token_verified_at", {
      withTimezone: true,
    }),
    /**
     * reCAPTCHA v3 sur les formulaires publics. La clé de site est publique par
     * nature — elle part dans la page — la clé secrète ne quitte jamais le
     * serveur et reste chiffrée. Le score minimal est retenu en pourcentage
     * pour rester un entier : Google renvoie une note de 0,0 à 1,0.
     */
    recaptchaEnabled: boolean("recaptcha_enabled").notNull().default(false),
    recaptchaSiteKey: text("recaptcha_site_key"),
    encryptedRecaptchaSecret: text("encrypted_recaptcha_secret"),
    recaptchaMinScore: integer("recaptcha_min_score").notNull().default(50),
  /**
   * Lien d'invitation au groupe WhatsApp, affiché sur les pages publiques.
   * Vide : aucun encart n'est rendu. Ce n'est pas un secret — il est fait pour
   * être publié — mais il n'a rien à faire dans un journal d'audit.
   */
  whatsappGroupUrl: text("whatsapp_group_url"),
    /**
     * Paire de clés VAPID des notifications sur appareil, engendrée au premier
     * abonnement : rien à créer ni à recopier pour l'exploitant. La clé
     * publique part dans le navigateur, la privée reste chiffrée ici.
     */
    pushVapidPublicKey: text("push_vapid_public_key"),
    encryptedPushVapidPrivateKey: text("encrypted_push_vapid_private_key"),
    updatedBy: uuid("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    singletonCheck: check(
      "association_settings_singleton_check",
      sql`${t.id} = 'default'`,
    ),
    taskReminderWindowCheck: check(
      "association_settings_task_reminder_window_check",
      sql`${t.taskReminderWindowDays} >= 0 and ${t.taskReminderWindowDays} <= 30`,
    ),
    membershipFeeCheck: check(
      "association_settings_membership_fee_check",
      sql`${t.membershipFeeCents} is null or ${t.membershipFeeCents} >= 0`,
    ),
    recaptchaMinScoreCheck: check(
      "association_settings_recaptcha_min_score_check",
      sql`${t.recaptchaMinScore} >= 0 and ${t.recaptchaMinScore} <= 100`,
    ),
    volunteerReminderWindowCheck: check(
      "association_settings_volunteer_reminder_window_check",
      sql`${t.volunteerReminderWindowDays} >= 0 and ${t.volunteerReminderWindowDays} <= 30`,
    ),
  }),
);

/**
 * Réglages des supports de communication, à part des réglages de
 * l'association : la clé du service de voix de synthèse ne sert qu'ici, et
 * l'écran qui la saisit aussi.
 */
export const communicationSettings = pgTable(
  "communication_settings",
  {
    id: text("id").primaryKey().default("default"),
    /**
     * Service de voix de synthèse : `piper` (voix intégrée, open source,
     * calculée sur le serveur), `openai` (gpt-4o-mini-tts, qu'on guide sur le
     * ton) ou `elevenlabs` (eleven_multilingual_v2). `null` : jamais réglé,
     * la voix intégrée s'applique.
     */
    ttsProvider: text("tts_provider"),
    /** Clé d'API chiffrée ; jamais exposée par une API de lecture. */
    encryptedTtsApiKey: text("encrypted_tts_api_key"),
    ttsApiKeyLastFour: text("tts_api_key_last_four"),
    /** Identifiant de voix propre au service (« coral », un id ElevenLabs…). */
    ttsVoice: text("tts_voice"),
    updatedBy: uuid("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    singletonCheck: check(
      "communication_settings_singleton_check",
      sql`${t.id} = 'default'`,
    ),
    providerCheck: check(
      "communication_settings_tts_provider_check",
      sql`${t.ttsProvider} is null or ${t.ttsProvider} in ('piper', 'openai', 'elevenlabs')`,
    ),
  }),
);

/**
 * Connexion à l'API HelloAsso, pour importer les cotisations payées en ligne.
 *
 * Le formulaire synchronisé n'est pas réglé ici : c'est le lien HelloAsso de
 * « Comment régler » (`association_settings.membership_fee_note`). Une seule
 * vérité pour les parents et pour la synchronisation.
 */
export const helloassoSettings = pgTable(
  "helloasso_settings",
  {
    id: text("id").primaryKey().default("default"),
    /** Identifiant client (« Mon compte › Intégrations et API »), non secret. */
    clientId: text("client_id"),
    /** Secret client chiffré ; jamais exposé par une API de lecture. */
    encryptedClientSecret: text("encrypted_client_secret"),
    clientSecretLastFour: text("client_secret_last_four"),
    /** Dernière fois que HelloAsso a accepté ces clés. */
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    /** `success` ou `failed` ; null tant qu'aucune synchronisation n'a tourné. */
    lastSyncStatus: text("last_sync_status"),
    /** Message d'erreur lisible (jamais de secret), si la dernière a échoué. */
    lastSyncError: text("last_sync_error"),
    /** Bilan de la dernière synchronisation réussie (`HelloAssoSyncSummary`). */
    lastSyncSummary: jsonb("last_sync_summary").$type<HelloAssoSyncSummary>(),
    updatedBy: uuid("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    singletonCheck: check(
      "helloasso_settings_singleton_check",
      sql`${t.id} = 'default'`,
    ),
    statusCheck: check(
      "helloasso_settings_last_sync_status_check",
      sql`${t.lastSyncStatus} is null or ${t.lastSyncStatus} in ('success', 'failed')`,
    ),
  }),
);

/**
 * Un support de communication préparé dans l'application — pour commencer,
 * la vidéo présentée aux classes. Le contenu (textes, photos, musique, voix
 * off) est un document JSON validé par l'application : il change de forme
 * d'un support à l'autre, et aucune requête ne le fouille.
 *
 * Les fichiers qu'il cite (`/api/uploads/media-…`) sont retrouvés par le
 * balayage général des références : le nettoyage des orphelins ne les
 * supprime pas.
 */
export const communicationSupports = pgTable("communication_supports", {
  /** Nature du support : `video_classes`. Un seul de chaque, pour l'instant. */
  kind: text("kind").primaryKey(),
  content: jsonb("content")
    .$type<Record<string, unknown>>()
    .notNull()
    .default(sql`'{}'::jsonb`),
  updatedBy: uuid("updated_by").references(() => users.id, {
    onDelete: "set null",
  }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Le bilan d'une année scolaire, tel qu'il est présenté à l'assemblée
 * générale : un par année.
 *
 * `content` ne porte que ce que le bureau écrit — titre, édito, temps forts,
 * projets. Les chiffres, eux, ne sont pas recopiés : ils sont relus dans les
 * événements, les adhésions et la comptabilité à chaque affichage, pour qu'une
 * écriture validée la veille de l'assemblée y figure.
 *
 * `frozenData` est l'exception voulue : une fois l'assemblée tenue, le bureau
 * fige les chiffres présentés. Sans cela, une écriture saisie en retard
 * changerait après coup le document que les adhérents ont vu et approuvé.
 *
 * Les deux documents JSON sont validés par l'application. Les photos qu'ils
 * citent (`/api/uploads/media-…`) sont retrouvées par le balayage général des
 * références : le nettoyage des orphelins ne les supprime pas.
 */
export const annualReviews = pgTable(
  "annual_reviews",
  {
    /** Année scolaire au format 2025-2026. */
    schoolYear: text("school_year").primaryKey(),
    content: jsonb("content")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    /** Chiffres arrêtés par le bureau ; nul tant qu'ils suivent les données. */
    frozenData: jsonb("frozen_data").$type<Record<string, unknown>>(),
    frozenAt: timestamp("frozen_at", { withTimezone: true }),
    /** Compteur d'édition (verrou optimiste). */
    version: integer("version").notNull().default(0),
    updatedBy: uuid("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    schoolYearCheck: check(
      "annual_reviews_school_year_check",
      sql`${t.schoolYear} ~ '^[0-9]{4}-[0-9]{4}$'`,
    ),
    /** Des chiffres figés ont une date, et inversement. */
    frozenCheck: check(
      "annual_reviews_frozen_check",
      sql`(${t.frozenData} is null) = (${t.frozenAt} is null)`,
    ),
  }),
);

/**
 * Ce qu'une écriture comptable couvre en cotisations, adhérent par adhérent.
 *
 * Une table de liaison, et non une colonne `member_id` sur l'écriture, parce
 * qu'un encaissement groupé est le cas courant, pas l'exception : HelloAsso
 * reverse en un seul virement les adhésions de plusieurs familles, et une
 * remise de chèques en banque fait de même. Une écriture couvre donc N
 * adhérents, chacun pour sa part.
 *
 * L'affectation reste modifiable sur une écriture validée, alors que son
 * mouvement ne change plus — et ce n'est pas une entorse : rattacher
 * une adhésion ne change ni le montant, ni la date, ni le compte. C'est la
 * marque de rapprochement qu'on porte en face d'une ligne de relevé, une fois
 * qu'on a compris à quoi elle correspond.
 *
 * La somme des parts ne dépasse jamais le montant de l'écriture ; l'application
 * le vérifie. Elle peut en revanche rester en deçà : un virement HelloAsso
 * peut porter des cotisations, des billets de kermesse et un don dans la même
 * ligne, et seule la part « cotisations » se rattache ici.
 */
export const membershipPayments = pgTable(
  "membership_payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => accountingEntries.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => associationMembers.id, { onDelete: "cascade" }),
    amountCents: integer("amount_cents").notNull(),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    /** Un adhérent n'apparaît qu'une fois par écriture : sa part y est unique. */
    uniqueParEcriture: uniqueIndex("membership_payments_entry_member_unique").on(
      t.entryId,
      t.memberId,
    ),
    entryIdx: index("membership_payments_entry_idx").on(t.entryId),
    memberIdx: index("membership_payments_member_idx").on(t.memberId),
    amountCheck: check(
      "membership_payments_amount_cents_check",
      sql`${t.amountCents} > 0`,
    ),
  }),
);

/** Configuration unique du fournisseur de courrier sortant. */
export const outboundMailSettings = pgTable(
  "outbound_mail_settings",
  {
    id: text("id").primaryKey().default("default"),
    provider: outboundMailProviderEnum("provider").notNull().default("resend"),
    enabled: boolean("enabled").notNull().default(false),
    fromName: text("from_name"),
    fromEmail: text("from_email"),
    replyTo: text("reply_to"),
    domain: text("domain"),
    /** Secret chiffré côté application ; jamais exposé par une API de lecture. */
    encryptedApiKey: text("encrypted_api_key"),
    keyLastFour: text("key_last_four"),
    smtpHost: text("smtp_host"),
    smtpPort: integer("smtp_port"),
    smtpSecure: boolean("smtp_secure").notNull().default(false),
    smtpUsername: text("smtp_username"),
    /** Mot de passe SMTP chiffré ; jamais exposé par une API de lecture. */
    encryptedSmtpPassword: text("encrypted_smtp_password"),
    lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
    lastTestStatus: outboundMailTestStatusEnum("last_test_status")
      .notNull()
      .default("untested"),
    updatedBy: uuid("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    singletonCheck: check(
      "outbound_mail_settings_singleton_check",
      sql`${t.id} = 'default'`,
    ),
    smtpPortCheck: check(
      "outbound_mail_settings_smtp_port_check",
      sql`${t.smtpPort} is null or (${t.smtpPort} >= 1 and ${t.smtpPort} <= 65535)`,
    ),
  }),
);

/** Client OAuth autorisé à utiliser le serveur MCP. */
export const oauthClients = pgTable(
  "oauth_clients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** Identifiant public retourné au client OAuth. */
    clientId: text("client_id").notNull(),
    name: text("name").notNull(),
    clientSecretHash: text("client_secret_hash"),
    redirectUris: jsonb("redirect_uris")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method")
      .notNull()
      .default("none"),
    grantTypes: jsonb("grant_types")
      .$type<string[]>()
      .notNull()
      .default(sql`'["authorization_code","refresh_token"]'::jsonb`),
    scopes: jsonb("scopes")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    enabled: boolean("enabled").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    /**
     * Dernier code d'autorisation délivré à ce client. L'enregistrement est
     * ouvert à tous (RFC 7591) : un client resté sans aucun usage un jour
     * après sa création n'est qu'une ligne de plus, et le cron l'efface.
     */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    clientIdIdx: uniqueIndex("oauth_clients_client_id_idx").on(t.clientId),
    enabledIdx: index("oauth_clients_enabled_idx").on(t.enabled),
  }),
);

/** Code OAuth à usage unique, stocké uniquement sous forme de hash. */
export const oauthAuthorizationCodes = pgTable(
  "oauth_authorization_codes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    codeHash: text("code_hash").notNull(),
    oauthClientId: uuid("oauth_client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    scopes: jsonb("scopes")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    codeChallenge: text("code_challenge").notNull(),
    codeChallengeMethod: text("code_challenge_method")
      .notNull()
      .default("S256"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    codeHashIdx: uniqueIndex("oauth_authorization_codes_code_hash_idx").on(
      t.codeHash,
    ),
    clientExpiresIdx: index(
      "oauth_authorization_codes_client_expires_idx",
    ).on(t.oauthClientId, t.expiresAt),
    userIdx: index("oauth_authorization_codes_user_idx").on(t.userId),
  }),
);

/** Jeton OAuth d'accès ou de rafraîchissement, stocké sous forme de hash. */
export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tokenHash: text("token_hash").notNull(),
    type: oauthTokenTypeEnum("type").notNull(),
    oauthClientId: uuid("oauth_client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorizationCodeId: uuid("authorization_code_id").references(
      () => oauthAuthorizationCodes.id,
      { onDelete: "set null" },
    ),
    scopes: jsonb("scopes")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    tokenHashIdx: uniqueIndex("oauth_tokens_token_hash_idx").on(t.tokenHash),
    clientTypeExpiresIdx: index("oauth_tokens_client_type_expires_idx").on(
      t.oauthClientId,
      t.type,
      t.expiresAt,
    ),
    userIdx: index("oauth_tokens_user_idx").on(t.userId),
    authorizationCodeIdx: index("oauth_tokens_authorization_code_idx").on(
      t.authorizationCodeId,
    ),
  }),
);

/** Journal transversal des actions sensibles, y compris celles du MCP. */
/**
 * Un abonnement par appareil et par navigateur : le même membre en a un sur
 * son téléphone, un autre sur son ordinateur. L'endpoint fourni par le service
 * de notification identifie l'abonnement de façon unique.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    /** Clés de chiffrement du navigateur : sans elles, aucun envoi possible. */
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    /** Sert seulement à aider le membre à reconnaître son appareil. */
    deviceLabel: text("device_label"),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    endpointIdx: uniqueIndex("push_subscriptions_endpoint_idx").on(t.endpoint),
    userIdx: index("push_subscriptions_user_idx").on(t.userId),
  }),
);

/** Message envoyé par un administrateur à un ou plusieurs membres. */
export const pushNotifications = pgTable(
  "push_notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    senderId: uuid("sender_id").references(() => users.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** Page ouverte au clic sur la notification. */
    url: text("url"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    createdAtIdx: index("push_notifications_created_at_idx").on(t.createdAt),
  }),
);

/** Une ligne par appareil visé : c'est elle qui dit qui a reçu, et quand. */
export const pushDeliveries = pgTable(
  "push_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    notificationId: uuid("notification_id")
      .notNull()
      .references(() => pushNotifications.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subscriptionId: uuid("subscription_id").references(
      () => pushSubscriptions.id,
      { onDelete: "set null" },
    ),
    status: pushDeliveryStatusEnum("status").notNull().default("queued"),
    /**
     * Jeton à usage unique glissé dans la charge utile : il permet au service
     * worker d'accuser réception sans dépendre d'une session ouverte, la
     * notification pouvant arriver longtemps après une déconnexion.
     */
    ackToken: text("ack_token").notNull(),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
  },
  (t) => ({
    notificationIdx: index("push_deliveries_notification_idx").on(
      t.notificationId,
    ),
    ackTokenIdx: uniqueIndex("push_deliveries_ack_token_idx").on(t.ackToken),
    userIdx: index("push_deliveries_user_idx").on(t.userId),
  }),
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    oauthClientId: uuid("oauth_client_id").references(() => oauthClients.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    source: text("source").notNull().default("web"),
    ipAddress: text("ip_address"),
    details: jsonb("details")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    entityIdx: index("audit_logs_entity_idx").on(t.entityType, t.entityId),
    actorCreatedIdx: index("audit_logs_actor_created_idx").on(
      t.actorUserId,
      t.createdAt,
    ),
    clientCreatedIdx: index("audit_logs_client_created_idx").on(
      t.oauthClientId,
      t.createdAt,
    ),
    createdAtIdx: index("audit_logs_created_at_idx").on(t.createdAt),
  }),
);

// ---------------------------------------------------------------------------
// Relations (pour les requêtes db.query.*)
// ---------------------------------------------------------------------------

export const usersRelations = relations(users, ({ many, one }) => ({
  taskAssignees: many(taskAssignees),
  createdEvents: many(events),
  associationMember: one(associationMembers),
  accountingEntries: many(accountingEntries),
  associationDocuments: many(associationDocuments),
  updatedAssociationSettings: many(associationSettings),
  updatedMailSettings: many(outboundMailSettings),
  oauthClients: many(oauthClients),
  oauthAuthorizationCodes: many(oauthAuthorizationCodes),
  oauthTokens: many(oauthTokens),
  auditLogs: many(auditLogs),
}));

export const eventsRelations = relations(events, ({ many, one }) => ({
  tasks: many(tasks),
  volunteerSlots: many(volunteerSlots),
  attendance: many(meetingAttendance),
  attachments: many(eventAttachments),
  accountingEntries: many(accountingEntries),
  creator: one(users, {
    fields: [events.createdBy],
    references: [users.id],
  }),
}));

export const meetingAttendanceRelations = relations(
  meetingAttendance,
  ({ one }) => ({
    event: one(events, {
      fields: [meetingAttendance.eventId],
      references: [events.id],
    }),
    user: one(users, {
      fields: [meetingAttendance.userId],
      references: [users.id],
    }),
  }),
);

export const eventAttachmentsRelations = relations(
  eventAttachments,
  ({ one }) => ({
    event: one(events, {
      fields: [eventAttachments.eventId],
      references: [events.id],
    }),
    uploader: one(users, {
      fields: [eventAttachments.uploadedBy],
      references: [users.id],
    }),
  }),
);

export const tasksRelations = relations(tasks, ({ one, many }) => ({
  event: one(events, {
    fields: [tasks.eventId],
    references: [events.id],
  }),
  assignees: many(taskAssignees),
}));

export const taskAssigneesRelations = relations(taskAssignees, ({ one }) => ({
  task: one(tasks, {
    fields: [taskAssignees.taskId],
    references: [tasks.id],
  }),
  user: one(users, {
    fields: [taskAssignees.userId],
    references: [users.id],
  }),
}));

export const volunteerSlotsRelations = relations(
  volunteerSlots,
  ({ one, many }) => ({
    event: one(events, {
      fields: [volunteerSlots.eventId],
      references: [events.id],
    }),
    signups: many(volunteerSignups),
  }),
);

export const volunteerSignupsRelations = relations(
  volunteerSignups,
  ({ one }) => ({
    slot: one(volunteerSlots, {
      fields: [volunteerSignups.slotId],
      references: [volunteerSlots.id],
    }),
    user: one(users, {
      fields: [volunteerSignups.userId],
      references: [users.id],
    }),
  }),
);

export const associationMembersRelations = relations(
  associationMembers,
  ({ one, many }) => ({
    user: one(users, {
      fields: [associationMembers.userId],
      references: [users.id],
    }),
    documents: many(associationDocuments),
  }),
);

export const financialAccountsRelations = relations(
  financialAccounts,
  ({ many }) => ({
    entries: many(accountingEntries),
    statementImports: many(bankStatementImports),
  }),
);

export const bankStatementImportsRelations = relations(
  bankStatementImports,
  ({ one, many }) => ({
    account: one(financialAccounts, {
      fields: [bankStatementImports.accountId],
      references: [financialAccounts.id],
    }),
    creator: one(users, {
      fields: [bankStatementImports.createdBy],
      references: [users.id],
    }),
    lines: many(bankStatementLines),
  }),
);

export const bankStatementLinesRelations = relations(
  bankStatementLines,
  ({ one }) => ({
    import: one(bankStatementImports, {
      fields: [bankStatementLines.importId],
      references: [bankStatementImports.id],
    }),
    entry: one(accountingEntries, {
      fields: [bankStatementLines.entryId],
      references: [accountingEntries.id],
    }),
  }),
);

export const accountingCategoriesRelations = relations(
  accountingCategories,
  ({ many }) => ({
    entries: many(accountingEntries),
  }),
);

export const accountingEntriesRelations = relations(
  accountingEntries,
  ({ one }) => ({
    account: one(financialAccounts, {
      fields: [accountingEntries.accountId],
      references: [financialAccounts.id],
    }),
    category: one(accountingCategories, {
      fields: [accountingEntries.categoryId],
      references: [accountingCategories.id],
    }),
    creator: one(users, {
      fields: [accountingEntries.createdBy],
      references: [users.id],
    }),
    event: one(events, {
      fields: [accountingEntries.eventId],
      references: [events.id],
    }),
  }),
);

export const accountingReceiptsRelations = relations(
  accountingReceipts,
  ({ one }) => ({
    uploader: one(users, {
      fields: [accountingReceipts.uploadedBy],
      references: [users.id],
    }),
  }),
);

export const associationDocumentsRelations = relations(
  associationDocuments,
  ({ one }) => ({
    member: one(associationMembers, {
      fields: [associationDocuments.memberId],
      references: [associationMembers.id],
    }),
    creator: one(users, {
      fields: [associationDocuments.createdBy],
      references: [users.id],
    }),
  }),
);

export const outboundMailSettingsRelations = relations(
  outboundMailSettings,
  ({ one }) => ({
    updater: one(users, {
      fields: [outboundMailSettings.updatedBy],
      references: [users.id],
    }),
  }),
);

export const associationSettingsRelations = relations(
  associationSettings,
  ({ one }) => ({
    updater: one(users, {
      fields: [associationSettings.updatedBy],
      references: [users.id],
    }),
  }),
);

export const oauthClientsRelations = relations(
  oauthClients,
  ({ one, many }) => ({
    creator: one(users, {
      fields: [oauthClients.createdBy],
      references: [users.id],
    }),
    authorizationCodes: many(oauthAuthorizationCodes),
    tokens: many(oauthTokens),
    auditLogs: many(auditLogs),
  }),
);

export const oauthAuthorizationCodesRelations = relations(
  oauthAuthorizationCodes,
  ({ one, many }) => ({
    client: one(oauthClients, {
      fields: [oauthAuthorizationCodes.oauthClientId],
      references: [oauthClients.id],
    }),
    user: one(users, {
      fields: [oauthAuthorizationCodes.userId],
      references: [users.id],
    }),
    tokens: many(oauthTokens),
  }),
);

export const oauthTokensRelations = relations(oauthTokens, ({ one }) => ({
  client: one(oauthClients, {
    fields: [oauthTokens.oauthClientId],
    references: [oauthClients.id],
  }),
  user: one(users, {
    fields: [oauthTokens.userId],
    references: [users.id],
  }),
  authorizationCode: one(oauthAuthorizationCodes, {
    fields: [oauthTokens.authorizationCodeId],
    references: [oauthAuthorizationCodes.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actor: one(users, {
    fields: [auditLogs.actorUserId],
    references: [users.id],
  }),
  oauthClient: one(oauthClients, {
    fields: [auditLogs.oauthClientId],
    references: [oauthClients.id],
  }),
}));

// ---------------------------------------------------------------------------
// Types inférés
// ---------------------------------------------------------------------------

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Event = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;
export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;
export type VolunteerSlot = typeof volunteerSlots.$inferSelect;
export type VolunteerSignup = typeof volunteerSignups.$inferSelect;
export type ChecklistTemplate = typeof checklistTemplates.$inferSelect;
export type TemplateTask = ChecklistTemplate["tasks"][number];
export type AssociationMember = typeof associationMembers.$inferSelect;
export type NewAssociationMember = typeof associationMembers.$inferInsert;
export type FinancialAccount = typeof financialAccounts.$inferSelect;
export type NewFinancialAccount = typeof financialAccounts.$inferInsert;
export type AccountingCategory = typeof accountingCategories.$inferSelect;
export type NewAccountingCategory = typeof accountingCategories.$inferInsert;
export type AccountingEntry = typeof accountingEntries.$inferSelect;
export type NewAccountingEntry = typeof accountingEntries.$inferInsert;
export type BankStatementImport = typeof bankStatementImports.$inferSelect;
export type BankStatementLine = typeof bankStatementLines.$inferSelect;
export type AccountingReceipt = typeof accountingReceipts.$inferSelect;
export type AssociationDocument = typeof associationDocuments.$inferSelect;
export type NewAssociationDocument = typeof associationDocuments.$inferInsert;
export type AssociationSettings = typeof associationSettings.$inferSelect;
export type NewAssociationSettings = typeof associationSettings.$inferInsert;
export type OutboundMailSettings = typeof outboundMailSettings.$inferSelect;
export type NewOutboundMailSettings =
  typeof outboundMailSettings.$inferInsert;
export type OAuthClient = typeof oauthClients.$inferSelect;
export type NewOAuthClient = typeof oauthClients.$inferInsert;
export type OAuthAuthorizationCode =
  typeof oauthAuthorizationCodes.$inferSelect;
export type NewOAuthAuthorizationCode =
  typeof oauthAuthorizationCodes.$inferInsert;
export type OAuthToken = typeof oauthTokens.$inferSelect;
export type NewOAuthToken = typeof oauthTokens.$inferInsert;
export type AnnualReview = typeof annualReviews.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type NewAuditLog = typeof auditLogs.$inferInsert;
export type Role = (typeof roleEnum.enumValues)[number];
export type EventStatus = (typeof eventStatusEnum.enumValues)[number];
export type TaskStatus = (typeof taskStatusEnum.enumValues)[number];
export type AssociationMemberStatus =
  (typeof associationMemberStatusEnum.enumValues)[number];
export type FinancialAccountType =
  (typeof financialAccountTypeEnum.enumValues)[number];
export type AccountingCategoryType =
  (typeof accountingCategoryTypeEnum.enumValues)[number];
export type AccountingEntryType =
  (typeof accountingEntryTypeEnum.enumValues)[number];
export type AccountingEntryStatus =
  (typeof accountingEntryStatusEnum.enumValues)[number];
export type AssociationDocumentType =
  (typeof associationDocumentTypeEnum.enumValues)[number];
export type AssociationDocumentStatus =
  (typeof associationDocumentStatusEnum.enumValues)[number];
export type OutboundMailProvider =
  (typeof outboundMailProviderEnum.enumValues)[number];
export type OutboundMailTestStatus =
  (typeof outboundMailTestStatusEnum.enumValues)[number];
export type OAuthTokenType = (typeof oauthTokenTypeEnum.enumValues)[number];
