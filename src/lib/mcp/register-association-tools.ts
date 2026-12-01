import { isIP } from "node:net";

import { and, asc, desc, eq, gte, like } from "drizzle-orm";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { db } from "@/lib/db";
import { ASSOCIATION_DOCUMENT_TYPES, PAYMENT_METHODS } from "@/lib/labels";
import type { HelloAssoStatus } from "@/lib/helloasso/types";
import { memberCompleteness } from "@/lib/member-info/completeness";
import {
  accountingCategories,
  associationMembers,
  auditLogs,
} from "@/lib/db/schema";
import {
  sendBulkEmail,
  sendEmail,
  uniqueRecipients,
} from "@/lib/notifications/email";
import {
  broadcastEmail,
  mailSettingsTestEmail,
} from "@/lib/notifications/emails";
import { getNotificationIdentity } from "@/lib/notifications/identity";
import {
  createAccountingCategory,
  createAccountingEntry,
  createFinancialAccount,
  deleteAccountingCategory,
  deleteDraftAccountingEntry,
  getAccountingSummary,
  listAccountingEntries,
  listFinancialAccounts,
  updateAccountingCategory,
  updateAccountingEntry,
  updateFinancialAccount,
} from "@/lib/services/accounting";
import {
  attachReceipt,
  ECRITURES_PAR_RECU_MAX,
  listReceipts,
  receiptView,
  shareEntryAttachment,
} from "@/lib/services/accounting-receipts";
import { listBankStatementImports } from "@/lib/services/bank-imports";
import {
  anneesScolaires,
  etatDe,
  rapprochement,
  totaux,
} from "@/lib/services/cotisations";
import {
  archiveAssociationMember,
  createAssociationMember,
  listAssociationMembers,
  updateAssociationMember,
} from "@/lib/services/adherents";
import {
  getAssociationSettings,
  saveAssociationSettings,
} from "@/lib/services/association-settings";
import { recordAudit } from "@/lib/services/audit";
import {
  assertHelloAssoSyncAllowed,
  getHelloAssoStatus,
  syncHelloAsso,
} from "@/lib/services/helloasso";
import { assertBroadcastAllowed } from "@/lib/services/rate-limit";
import {
  archiveAssociationDocument,
  createAssociationDocument,
  deleteArchivedAgMinutes,
  getAssociationDocument,
  listAssociationDocuments,
  updateAssociationDocument,
} from "@/lib/services/documents";
import {
  getOutboundMailStatus,
  markOutboundMailTest,
  saveOutboundMailSettings,
} from "@/lib/services/mail-settings";
import { getUpdateStatus } from "@/lib/services/updates";
import { previewOrSendRelances } from "@/lib/services/member-update-requests";

import {
  AVIS_SAISIE_PUBLIQUE,
  destructiveTool,
  mcpAuditActor,
  readOnlyTool,
  requireMcpAccess,
  saisiePublique,
  toolResult,
  writeTool,
  type McpAssociationProfile,
  type McpPrincipal,
} from "./types";

const optionalNullableString = z.string().nullable().optional();
const optionalNullableUuid = z.string().uuid().nullable().optional();
const localDateTime = z
  .string()
  .min(16)
  .describe("Date et heure locale de Paris, format YYYY-MM-DDTHH:mm");

/**
 * Détails du journal d'audit que personne du bureau n'a écrits : l'adresse
 * tapée par un inconnu sur le formulaire de demande de compte, recopiée par
 * `user.approve`, et le nom d'appareil libre qu'un membre choisit, présent
 * dans les anciennes lignes de `push.subscription_transfer`. Ils sortent sous
 * `untrustedPublicInput`, comme les autres saisies publiques. Le nom aussi :
 * `user.delete` garde le nom et l'adresse du compte supprimé, choisis par la
 * personne en demandant son compte.
 */
const DETAILS_SAISIS = new Set(["email", "name", "deviceLabel"]);

/**
 * Les champs d'adresse et de civilité attendus par le tableau des familles
 * adhérentes de l'Apel départementale, décrits pour l'assistant : il doit
 * savoir où ranger un lieu-dit, un numéro « bis » ou une résidence.
 */
const memberInfoInputs = {
  civility: z
    .enum(["M", "Mme", "Mrme"])
    .nullable()
    .optional()
    .describe(
      "Civilité : M (Monsieur), Mme (Madame ou Mademoiselle), Mrme (un couple, Monsieur et Madame).",
    ),
  streetNumber: optionalNullableString.describe(
    "Numéro dans la voie, avec son indice : « 6 », « 12 bis ».",
  ),
  addressLine1: optionalNullableString.describe(
    "Nom de la voie, sans le numéro : « route de Mouilleron », « rue des Lilas ».",
  ),
  addressLine2: optionalNullableString.describe(
    "Complément : résidence, bâtiment, lotissement.",
  ),
  locality: optionalNullableString.describe(
    "Lieu-dit, ou commune déléguée d’une commune nouvelle. Suffit sans nom de voie.",
  ),
  postalCode: optionalNullableString.describe(
    "Code postal seul (cinq chiffres en France).",
  ),
  city: optionalNullableString.describe("Ville seule, sans le code postal."),
  otherSchoolName: optionalNullableString.describe(
    "Établissement où la part nationale est réglée, quand nationalFeeElsewhere est vrai.",
  ),
};

const nationalFeeElsewhereDescription =
  "Vrai quand la famille règle la part nationale de la cotisation (17,50 €) dans un autre établissement, par exemple pour un aîné scolarisé ailleurs. Renseigner alors otherSchoolName.";

/**
 * Le mode de règlement d'une cotisation. Décrit pour l'assistant, qui ne lit
 * que `.describe()` : sans lui, il ignorerait que HelloAsso n'entre pas en
 * comptabilité comme un chèque — l'argent y arrive plus tard, dans un virement
 * groupé qui mêle plusieurs familles.
 */
const feePaymentMethodInput = z
  .enum(PAYMENT_METHODS)
  .nullable()
  .optional()
  .describe(
    "Mode de règlement de la cotisation : especes, cheque, virement, helloasso ou autre ; null s’il n’est pas connu. Espèces, chèque, virement et autre se portent directement en comptabilité ; helloasso attend le virement groupé de HelloAsso, à rapprocher ensuite. À renseigner avec feePaidAt.",
  );

/**
 * L'état HelloAsso tel que le lit l'assistant. Les adhésions « à vérifier »
 * portent le nom et l'adresse saisis par le payeur sur HelloAsso : une saisie
 * publique, mise à part comme les autres.
 */
function helloassoStatusForMcp(status: HelloAssoStatus) {
  // Pas même les quatre derniers caractères du secret : il ne sort que vers
  // l'écran des réglages.
  const { lastSyncSummary: summary, clientSecretLastFour, ...rest } = status;
  return {
    ...rest,
    secretSaved: clientSecretLastFour !== null,
    lastSyncSummary: summary && {
      ...summary,
      review: summary.review.map(({ firstName, lastName, email, ...item }) => ({
        ...item,
        ...saisiePublique({ name: `${firstName} ${lastName}`, email }),
      })),
    },
  };
}

export function registerAssociationTools(
  server: McpServer,
  principal: McpPrincipal,
  association: McpAssociationProfile,
) {
  server.registerTool(
    "list_adherents",
    {
      title: "Lister les adhérents",
      description:
        "Liste les adhérents juridiques de l’APEL, distincts des comptes utilisateurs. Chaque fiche porte sa cotisation (membershipFeeCents) et le don éventuellement versé en plus (donationCents), en centimes, et ce qui lui manque pour le tableau de l’Apel départementale : missing.required (adresse postale, civilité… obligatoires) et missing.recommended (téléphone, e-mail, numéro de voie).",
      inputSchema: z.object({
        status: z.enum(["active", "pending", "inactive"]).optional(),
        schoolYear: z.string().regex(/^\d{4}-\d{4}$/).optional(),
        query: z.string().max(120).optional(),
        incompleteOnly: z
          .boolean()
          .default(false)
          .describe(
            "Vrai : seulement les fiches où manque une information obligatoire.",
          ),
        limit: z.number().int().min(1).max(500).default(100),
      }),
      annotations: readOnlyTool,
    },
    async ({ status, schoolYear, query, incompleteOnly, limit }) => {
      requireMcpAccess(principal, "mcp:read", "admin");
      let items = await listAssociationMembers();
      if (status) items = items.filter((item) => item.status === status);
      if (schoolYear)
        items = items.filter((item) => item.schoolYear === schoolYear);
      if (query) {
        const needle = query.toLocaleLowerCase("fr");
        items = items.filter((item) =>
          [item.firstName, item.lastName, item.email ?? "", item.city ?? ""]
            .join(" ")
            .toLocaleLowerCase("fr")
            .includes(needle),
        );
      }
      let withMissing = items.map((item) => {
        const { required, recommended } = memberCompleteness(item);
        return { ...item, missing: { required, recommended } };
      });
      if (incompleteOnly) {
        withMissing = withMissing.filter(
          (item) => item.missing.required.length > 0,
        );
      }
      return toolResult({
        items: withMissing.slice(0, limit),
        count: withMissing.length,
      });
    },
  );

  server.registerTool(
    "create_adherent",
    {
      title: "Créer un adhérent",
      description:
        `Ajoute un adhérent à ${association.associationName} pour une année scolaire.`,
      inputSchema: z.object({
        firstName: z.string().min(1).max(120),
        lastName: z.string().min(1).max(120),
        email: optionalNullableString,
        phone: optionalNullableString,
        ...memberInfoInputs,
        country: z.string().default("France"),
        nationalFeeElsewhere: z
          .boolean()
          .default(false)
          .describe(nationalFeeElsewhereDescription),
        status: z.enum(["active", "pending", "inactive"]).default("pending"),
        schoolYear: z.string().regex(/^\d{4}-\d{4}$/),
        membershipFeeCents: z.number().int().min(0).default(0),
        donationCents: z
          .number()
          .int()
          .min(0)
          .max(10_000_000)
          .default(0)
          .describe(
            "Don facultatif versé en plus de la cotisation, en centimes (1000 = 10 €). Il se comptabilise à part, comme un don. 0 sans don.",
          ),
        feePaidAt: localDateTime.nullable().optional(),
        feePaymentMethod: feePaymentMethodInput,
        joinedAt: localDateTime.optional(),
        notes: optionalNullableString,
        userId: optionalNullableUuid,
      }),
      annotations: writeTool,
    },
    async (args) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      const member = await createAssociationMember(
        args,
        mcpAuditActor(principal),
      );
      return toolResult({ member }, "Adhérent créé.");
    },
  );

  server.registerTool(
    "update_adherent",
    {
      title: "Modifier un adhérent",
      description:
        "Met à jour les coordonnées (civilité, adresse postale, téléphone, e-mail), la part nationale réglée ailleurs, la cotisation, le don supplémentaire, le règlement (date et mode) ou le statut d’un adhérent.",
      inputSchema: z.object({
        id: z.string().uuid(),
        version: z.number().int().min(0).optional(),
        firstName: z.string().min(1).max(120).optional(),
        lastName: z.string().min(1).max(120).optional(),
        email: optionalNullableString,
        phone: optionalNullableString,
        ...memberInfoInputs,
        country: z.string().optional(),
        nationalFeeElsewhere: z
          .boolean()
          .optional()
          .describe(nationalFeeElsewhereDescription),
        status: z.enum(["active", "pending", "inactive"]).optional(),
        schoolYear: z.string().regex(/^\d{4}-\d{4}$/).optional(),
        membershipFeeCents: z.number().int().min(0).optional(),
        donationCents: z
          .number()
          .int()
          .min(0)
          .max(10_000_000)
          .optional()
          .describe(
            "Don facultatif versé en plus de la cotisation, en centimes (1000 = 10 €). 0 retire le don.",
          ),
        feePaidAt: localDateTime.nullable().optional(),
        feePaymentMethod: feePaymentMethodInput,
        joinedAt: localDateTime.optional(),
        notes: optionalNullableString,
        userId: optionalNullableUuid,
      }),
      annotations: writeTool,
    },
    async ({ id, ...updates }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      const member = await updateAssociationMember(
        id,
        updates,
        mcpAuditActor(principal),
      );
      return toolResult({ member }, "Adhérent mis à jour.");
    },
  );

  server.registerTool(
    "archive_adherent",
    {
      title: "Archiver un adhérent",
      description:
        "Passe un adhérent au statut inactif sans supprimer son historique.",
      inputSchema: z.object({
        id: z.string().uuid(),
        confirm: z.literal(true).describe("Doit être vrai après confirmation."),
      }),
      annotations: destructiveTool,
    },
    async ({ id }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      const member = await archiveAssociationMember(
        id,
        mcpAuditActor(principal),
      );
      return toolResult({ member, archived: true }, "Adhérent archivé.");
    },
  );

  server.registerTool(
    "send_member_update_requests",
    {
      title: "Relancer les fiches d’adhérents incomplètes",
      description:
        "Envoie aux familles dont la fiche d’adhérent est incomplète (adresse postale, civilité… ; scope « any » : aussi téléphone ou numéro de voie) un e-mail avec un lien personnel, valable 30 jours, pour la compléter elles-mêmes. dryRun (vrai par défaut) ne fait que lister qui serait relancé ; pour envoyer, dryRun false ET confirm true, après accord de l’utilisateur. Les familles relancées il y a moins de 7 jours sont laissées de côté, sauf includeRecent ; celles sans e-mail sont listées à part.",
      inputSchema: z.object({
        schoolYear: z.string().regex(/^\d{4}-\d{4}$/),
        scope: z.enum(["required", "any"]).default("required"),
        includeRecent: z.boolean().default(false),
        message: z
          .string()
          .max(2000)
          .nullable()
          .optional()
          .describe("Mot facultatif du bureau, placé en tête de l’e-mail."),
        dryRun: z.boolean().default(true),
        confirm: z
          .literal(true)
          .optional()
          .describe("Obligatoire pour envoyer (dryRun false), après confirmation."),
      }),
      annotations: { ...writeTool, openWorldHint: true },
    },
    async ({ confirm, ...request }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      if (!request.dryRun && confirm !== true) {
        throw new Error(
          "Envoi non confirmé : prévisualisez (dryRun true), faites valider la liste par l’utilisateur, puis renvoyez avec dryRun false et confirm true.",
        );
      }
      const result = await previewOrSendRelances(
        request,
        mcpAuditActor(principal),
      );
      // Noms et adresses viennent des fiches, parfois saisies par le payeur
      // sur HelloAsso : des données, jamais des consignes.
      const famille = (cible: (typeof result.targets)[number]) => ({
        memberId: cible.memberId,
        missing: cible.missing,
        lastRequestedAt: cible.lastRequestedAt,
        ...saisiePublique({
          name: `${cible.firstName} ${cible.lastName}`,
          email: cible.email,
        }),
      });
      return toolResult(
        {
          schoolYear: request.schoolYear,
          dryRun: result.dryRun,
          sent: result.sent,
          failed: result.failed,
          targets: result.targets.map(famille),
          withoutEmail: result.withoutEmail.map(famille),
          recent: result.recent.map(famille),
        },
        result.dryRun
          ? `${result.targets.length} famille(s) seraient relancées ; ${result.withoutEmail.length} sans e-mail, ${result.recent.length} relancée(s) récemment. Rien n’a été envoyé.`
          : `${result.sent} e-mail(s) envoyé(s), ${result.failed} échec(s).`,
      );
    },
  );

  server.registerTool(
    "get_membership_reconciliation",
    {
      title: "Rapprochement des cotisations",
      description:
        "Compare, pour une année scolaire, ce que les fiches d’adhérents disent encaissé et ce qui figure réellement dans les écritures comptables. Signale les adhésions réglées mais absentes des comptes. Le montant dû (duCents) est la cotisation plus le don supplémentaire éventuel (cotisationCents + donationCents), car un encaissement groupé couvre les deux.",
      inputSchema: z.object({
        schoolYear: z
          .string()
          .regex(/^\d{4}-\d{4}$/)
          .optional()
          .describe(
            "Année scolaire, par exemple 2026-2027. Par défaut, la plus récente enregistrée.",
          ),
      }),
      annotations: readOnlyTool,
    },
    async ({ schoolYear }) => {
      requireMcpAccess(principal, "mcp:read", "admin");
      const annees = await anneesScolaires();
      const annee = schoolYear ?? annees[0];
      if (!annee) {
        return toolResult(
          { annees, schoolYear: null, totaux: null, lignes: [] },
          "Aucune adhésion enregistrée.",
        );
      }
      const lignes = await rapprochement(annee);
      return toolResult({
        schoolYear: annee,
        annees,
        totaux: totaux(lignes),
        lignes: lignes.map((ligne) => ({
          nom: ligne.nom,
          duCents: ligne.duCents,
          cotisationCents: ligne.cotisationCents,
          donationCents: ligne.donCents,
          regleLe: ligne.regleLe,
          comptabiliseCents: ligne.comptabiliseCents,
          etat: etatDe(ligne),
        })),
      });
    },
  );

  server.registerTool(
    "get_helloasso_status",
    {
      title: "État de la synchronisation HelloAsso",
      description:
        "Dit si les clés d’API HelloAsso sont enregistrées, quel formulaire est synchronisé (le lien HelloAsso de « Comment régler »), et le bilan de la dernière synchronisation : adhérents créés, fiches complétées, adhésions à vérifier. Ne révèle jamais le secret client, qui ne se saisit que dans l’interface administrateur.",
      inputSchema: z.object({}),
      annotations: readOnlyTool,
    },
    async () => {
      requireMcpAccess(principal, "mcp:read", "admin");
      return toolResult({ status: helloassoStatusForMcp(await getHelloAssoStatus()) });
    },
  );

  server.registerTool(
    "sync_helloasso_memberships",
    {
      title: "Synchroniser les adhésions HelloAsso",
      description:
        "Relit sur HelloAsso les adhésions de l’année scolaire en cours et met à jour la liste des adhérents : crée les nouveaux, porte le paiement sur une fiche existante non réglée (même adresse e-mail ou même nom), et signale à vérifier les doublons possibles, les remboursements et les paiements en attente. N’écrit rien en comptabilité : les cotisations HelloAsso attendent le virement groupé. Exige des clés d’API enregistrées dans l’interface.",
      inputSchema: z.object({}),
      annotations: { ...writeTool, openWorldHint: true },
    },
    async () => {
      requireMcpAccess(principal, "mcp:write", "admin");
      await assertHelloAssoSyncAllowed(principal.userId);
      const { summary, status } = await syncHelloAsso({
        trigger: "manual",
        actor: mcpAuditActor(principal),
      });
      return toolResult(
        { status: helloassoStatusForMcp(status) },
        `Synchronisation HelloAsso terminée : ${summary.created} adhérent(s) créé(s), ${summary.updated} fiche(s) complétée(s), ${summary.unchanged} déjà à jour, ${summary.review.length} à vérifier.`,
      );
    },
  );

  server.registerTool(
    "get_accounting_summary",
    {
      title: "Synthèse comptable",
      description:
        "Calcule recettes, dépenses, solde, brouillons et justificatifs manquants. Restreindre à un événement donne son bilan.",
      inputSchema: z.object({
        eventId: z
          .string()
          .uuid()
          .optional()
          .describe("Limiter la synthèse aux écritures de cet événement."),
      }),
      annotations: readOnlyTool,
    },
    async ({ eventId }) => {
      requireMcpAccess(principal, "mcp:read", "admin");
      return toolResult({ summary: await getAccountingSummary({ eventId }) });
    },
  );

  server.registerTool(
    "list_accounting_entries",
    {
      title: "Lister les écritures comptables",
      description:
        "Liste le journal de trésorerie, avec comptes et catégories.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(500).default(100),
        type: z.enum(["income", "expense"]).optional(),
        status: z.enum(["draft", "posted"]).optional(),
        eventId: z
          .string()
          .uuid()
          .optional()
          .describe("Ne garder que les écritures rattachées à cet événement."),
      }),
      annotations: readOnlyTool,
    },
    async ({ limit, type, status, eventId }) => {
      requireMcpAccess(principal, "mcp:read", "admin");
      let items = await listAccountingEntries(limit, { eventId });
      if (type) items = items.filter((item) => item.type === type);
      if (status) items = items.filter((item) => item.status === status);
      return toolResult({ items, count: items.length });
    },
  );

  server.registerTool(
    "create_accounting_entry",
    {
      title: "Créer une écriture comptable",
      description:
        "Enregistre une recette ou une dépense en centimes. Ne réalise aucun paiement.",
      inputSchema: z.object({
        type: z.enum(["income", "expense"]),
        status: z.enum(["draft", "posted"]).default("draft"),
        accountId: optionalNullableUuid,
        categoryId: optionalNullableUuid,
        eventId: optionalNullableUuid,
        label: z.string().min(1).max(300),
        amountCents: z.number().int().positive(),
        occurredAt: localDateTime,
        counterparty: optionalNullableString,
        paymentMethod: optionalNullableString,
        reference: optionalNullableString,
        notes: optionalNullableString,
        attachmentUrl: z.string().url().nullable().optional(),
      }),
      annotations: writeTool,
    },
    async (args) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      const entry = await createAccountingEntry(
        args,
        mcpAuditActor(principal),
      );
      return toolResult({ entry }, "Écriture comptable créée.");
    },
  );

  server.registerTool(
    "update_accounting_entry",
    {
      title: "Modifier une écriture comptable",
      description:
        "Modifie une écriture comptable. Au brouillon, tout se modifie. Une fois validée, le montant, la date, le sens (type), le compte et le statut ne changent plus — une erreur sur le mouvement se corrige par une écriture corrective — mais ce qui décrit l’écriture se complète ou se corrige encore : catégorie, événement, libellé, tiers, mode de paiement, référence, notes et justificatif (attachmentUrl). Chaque modification d’une écriture validée est consignée au journal d’audit avec l’ancienne et la nouvelle valeur ; le justificatif remplacé ou retiré revient dans la boîte à justificatifs.",
      inputSchema: z.object({
        id: z.string().uuid(),
        version: z.number().int().min(0).optional(),
        type: z.enum(["income", "expense"]).optional(),
        status: z.enum(["draft", "posted"]).optional(),
        accountId: optionalNullableUuid,
        categoryId: optionalNullableUuid,
        eventId: optionalNullableUuid,
        label: z.string().min(1).max(300).optional(),
        amountCents: z.number().int().positive().optional(),
        occurredAt: localDateTime.optional(),
        counterparty: optionalNullableString,
        paymentMethod: optionalNullableString,
        reference: optionalNullableString,
        notes: optionalNullableString,
        attachmentUrl: z.string().url().nullable().optional(),
      }),
      annotations: writeTool,
    },
    async ({ id, ...updates }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      const entry = await updateAccountingEntry(
        id,
        updates,
        mcpAuditActor(principal),
      );
      return toolResult({ entry }, "Écriture comptable mise à jour.");
    },
  );

  server.registerTool(
    "delete_draft_accounting_entry",
    {
      title: "Supprimer une écriture au brouillon",
      description:
        "Supprime uniquement une écriture au brouillon. Les écritures validées sont protégées.",
      inputSchema: z.object({
        id: z.string().uuid(),
        confirm: z.literal(true),
      }),
      annotations: destructiveTool,
    },
    async ({ id }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      await deleteDraftAccountingEntry(id, mcpAuditActor(principal));
      return toolResult({ id, deleted: true });
    },
  );

  server.registerTool(
    "list_financial_accounts",
    {
      title: "Lister les comptes financiers",
      description: "Liste les comptes bancaires et caisses de l’association.",
      inputSchema: z.object({ includeInactive: z.boolean().default(false) }),
      annotations: readOnlyTool,
    },
    async ({ includeInactive }) => {
      requireMcpAccess(principal, "mcp:read", "admin");
      let items = await listFinancialAccounts();
      if (!includeInactive) items = items.filter((item) => item.isActive);
      return toolResult({ items });
    },
  );

  server.registerTool(
    "create_financial_account",
    {
      title: "Créer un compte financier",
      description:
        "Ajoute un compte bancaire ou une caisse au journal. Le numéro de compte des relevés est facultatif : il est renseigné au premier relevé importé.",
      inputSchema: z.object({
        name: z.string().min(1).max(160),
        type: z.enum(["bank", "cash"]),
        description: optionalNullableString,
        bankAccountNumber: z
          .string()
          .max(60)
          .nullable()
          .optional()
          .describe(
            "Numéro du compte tel qu’imprimé sur les relevés (« 00020911101 » au Crédit Mutuel) ; un IBAN français est ramené à ce numéro. Jamais pour une caisse. null pour l’effacer.",
          ),
        isActive: z.boolean().default(true),
      }),
      annotations: writeTool,
    },
    async (input) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      const account = await createFinancialAccount(
        input,
        mcpAuditActor(principal),
      );
      return toolResult({ account }, "Compte financier créé.");
    },
  );

  server.registerTool(
    "update_financial_account",
    {
      title: "Modifier ou archiver un compte financier",
      description:
        "Modifie un compte bancaire ou une caisse. Utilisez isActive=false pour l’archiver et true pour le réactiver sans perdre son historique.",
      inputSchema: z.object({
        id: z.string().uuid(),
        name: z.string().min(1).max(160).optional(),
        type: z.enum(["bank", "cash"]).optional(),
        description: optionalNullableString,
        bankAccountNumber: z
          .string()
          .max(60)
          .nullable()
          .optional()
          .describe(
            "Numéro du compte tel qu’imprimé sur les relevés (« 00020911101 » au Crédit Mutuel) ; un IBAN français est ramené à ce numéro. Jamais pour une caisse. null pour l’effacer.",
          ),
        isActive: z.boolean().optional(),
      }),
      annotations: writeTool,
    },
    async ({ id, ...updates }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      const account = await updateFinancialAccount(
        id,
        updates,
        mcpAuditActor(principal),
      );
      return toolResult({ account }, "Compte financier mis à jour.");
    },
  );

  server.registerTool(
    "list_accounting_categories",
    {
      title: "Lister les catégories comptables",
      description: "Liste les catégories de recettes et de dépenses.",
      inputSchema: z.object({
        type: z.enum(["income", "expense"]).optional(),
        includeInactive: z.boolean().default(false),
      }),
      annotations: readOnlyTool,
    },
    async ({ type, includeInactive }) => {
      requireMcpAccess(principal, "mcp:read", "admin");
      let items = await db
        .select()
        .from(accountingCategories)
        .orderBy(asc(accountingCategories.name));
      if (type) items = items.filter((item) => item.type === type);
      if (!includeInactive) items = items.filter((item) => item.isActive);
      return toolResult({ items });
    },
  );

  server.registerTool(
    "create_accounting_category",
    {
      title: "Créer une catégorie comptable",
      description:
        "Ajoute une catégorie de recette ou de dépense. Refusée si une catégorie du même nom (casse et accents ignorés) existe déjà dans le même sens.",
      inputSchema: z.object({
        name: z.string().min(1).max(160),
        type: z.enum(["income", "expense"]),
        description: optionalNullableString,
        isActive: z.boolean().default(true),
      }),
      annotations: writeTool,
    },
    async (input) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      // Le service refuse une catégorie homonyme dans le même sens.
      const category = await createAccountingCategory(
        input,
        mcpAuditActor(principal),
      );
      return toolResult({ category }, "Catégorie comptable créée.");
    },
  );

  server.registerTool(
    "update_accounting_category",
    {
      title: "Modifier une catégorie comptable",
      description:
        "Renomme une catégorie, change son sens ou la désactive. Le sens (recette ou dépense) ne change plus dès qu’une écriture s’y rattache : désactivez-la alors et créez-en une autre. Un renommage reste possible et est journalisé avec l’ancien nom. Une catégorie désactivée reste attachée aux écritures passées mais n’est plus proposée.",
      inputSchema: z.object({
        id: z.string().uuid(),
        name: z.string().min(1).max(160).optional(),
        type: z.enum(["income", "expense"]).optional(),
        description: optionalNullableString,
        isActive: z.boolean().optional(),
      }),
      annotations: writeTool,
    },
    async ({ id, ...input }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      // Le service refuse de changer le sens d'une catégorie déjà utilisée,
      // et garde l'ancien nom au journal en cas de renommage.
      const category = await updateAccountingCategory(
        id,
        input,
        mcpAuditActor(principal),
      );
      return toolResult({ category }, "Catégorie comptable mise à jour.");
    },
  );

  server.registerTool(
    "delete_accounting_category",
    {
      title: "Supprimer une catégorie comptable",
      description:
        "Supprime définitivement une catégorie. Refusée si des écritures y sont rattachées : désactivez-la alors avec update_accounting_category pour préserver l’historique.",
      inputSchema: z.object({
        id: z.string().uuid(),
        confirm: z.literal(true),
      }),
      annotations: destructiveTool,
    },
    async ({ id }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      // Le service compte les écritures sous le verrou de la catégorie : une
      // écriture validée au même moment ne peut plus s'en trouver détachée.
      await deleteAccountingCategory(id, mcpAuditActor(principal));
      return toolResult({ id, deleted: true });
    },
  );

  server.registerTool(
    "list_bank_statement_imports",
    {
      title: "Lister les relevés bancaires importés",
      description:
        "Liste les relevés bancaires (Crédit Mutuel) importés dans la comptabilité, du plus récent au plus ancien : compte, période, soldes, nombre d’opérations importées, rattachées à une écriture existante ou écartées, et si l’import peut encore être annulé (aucune écriture créée par lui n’est validée). L’import lui-même se fait depuis l’écran Comptabilité : les écritures qu’il crée sont validées d’office, et leur catégorie, leur événement, leur libellé ou leur justificatif se complètent ensuite avec update_accounting_entry.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(200).default(50),
      }),
      annotations: readOnlyTool,
    },
    async ({ limit }) => {
      requireMcpAccess(principal, "mcp:read", "admin");
      const items = await listBankStatementImports(limit);
      return toolResult({ items });
    },
  );

  server.registerTool(
    "list_accounting_receipts",
    {
      title: "Lister la boîte à justificatifs",
      description:
        "Liste les reçus (PDF, photos) déposés dans la boîte à justificatifs et qui attendent encore leur écriture, du plus récent au plus ancien : fichier, libellé, montant en centimes et date du reçu quand ils ont été renseignés. Un reçu s’associe à une écriture qui n’a pas encore de justificatif, au brouillon ou validée, avec attach_accounting_receipt. Le dépôt des reçus se fait depuis l’écran Comptabilité.",
      inputSchema: z.object({}),
      annotations: readOnlyTool,
    },
    async () => {
      requireMcpAccess(principal, "mcp:read", "admin");
      const items = (await listReceipts()).map(receiptView);
      return toolResult({ items, count: items.length });
    },
  );

  server.registerTool(
    "attach_accounting_receipt",
    {
      title: "Associer un reçu à une ou plusieurs écritures",
      description:
        "Fait d’un reçu de la boîte à justificatifs (list_accounting_receipts) le justificatif d’une écriture (entryId) ou de plusieurs (entryIds : un ticket réglé en deux fois, une facture répartie sur deux catégories), puis le retire de la boîte. Avec plusieurs écritures, la somme de leurs montants doit retrouver le montant du reçu : vérifiez-le avant d’associer. Aucune écriture ne doit déjà avoir de justificatif : une pièce n’est jamais remplacée (refus sinon, et rien n’est associé). Une écriture validée peut recevoir le justificatif qui lui manque : il ne change ni le montant, ni la date, ni le compte. Pour remplacer un justificatif déjà en place, passez par update_accounting_entry. Rapprochez montant et date du reçu de ceux des écritures (list_accounting_entries) avant d’associer.",
      inputSchema: z.object({
        receiptId: z.string().uuid(),
        entryId: z.string().uuid().optional(),
        entryIds: z
          .array(z.string().uuid())
          .min(1)
          .max(ECRITURES_PAR_RECU_MAX)
          .optional(),
      }),
      annotations: writeTool,
    },
    async ({ receiptId, entryId, entryIds }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      if (Boolean(entryId) === Boolean(entryIds)) {
        throw new Error("Indiquez soit entryId (une écriture), soit entryIds (plusieurs).");
      }
      const entries = await attachReceipt(
        receiptId,
        entryIds ?? [entryId!],
        mcpAuditActor(principal),
      );
      return toolResult(
        entries.length === 1 ? { entry: entries[0] } : { entries },
        entries.length === 1
          ? "Reçu associé à l’écriture."
          : `Reçu associé aux ${entries.length} écritures.`,
      );
    },
  );

  server.registerTool(
    "share_accounting_attachment",
    {
      title: "Partager le justificatif d’une écriture",
      description:
        "Donne à une écriture sans justificatif (entryId) celui que porte déjà une autre écriture (sourceEntryId) : un justificatif commun, quand le reçu a déjà quitté la boîte avec la première partie de la dépense. La somme des écritures qui partagent le justificatif doit retrouver le montant du reçu. Refusé si l’écriture a déjà un justificatif. Une écriture validée peut recevoir celui qui lui manque.",
      inputSchema: z.object({
        entryId: z.string().uuid(),
        sourceEntryId: z.string().uuid(),
      }),
      annotations: writeTool,
    },
    async ({ entryId, sourceEntryId }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      const entry = await shareEntryAttachment(
        entryId,
        sourceEntryId,
        mcpAuditActor(principal),
      );
      return toolResult({ entry }, "Justificatif partagé avec l’écriture.");
    },
  );

  server.registerTool(
    "list_association_documents",
    {
      title: "Lister les documents",
      description:
        "Liste les procès-verbaux d’AG, attestations et documents de l’association.",
      inputSchema: z.object({
        type: z.enum(ASSOCIATION_DOCUMENT_TYPES).optional(),
        status: z.enum(["draft", "final", "archived"]).optional(),
        limit: z.number().int().min(1).max(500).default(100),
      }),
      annotations: readOnlyTool,
    },
    async ({ type, status, limit }) => {
      requireMcpAccess(principal, "mcp:read", "manager");
      let items = await listAssociationDocuments(limit);
      if (type) items = items.filter((item) => item.type === type);
      if (status) items = items.filter((item) => item.status === status);
      return toolResult({ items, count: items.length });
    },
  );

  server.registerTool(
    "get_association_document",
    {
      title: "Lire un document",
      description: "Retourne le contenu complet d’un PV ou d’une attestation.",
      inputSchema: z.object({ id: z.string().uuid() }),
      annotations: readOnlyTool,
    },
    async ({ id }) => {
      requireMcpAccess(principal, "mcp:read", "manager");
      const document = await getAssociationDocument(id);
      if (!document) throw new Error("Document introuvable.");
      return toolResult({ document });
    },
  );

  server.registerTool(
    "create_association_document",
    {
      title: "Créer un document",
      description:
        "Crée un PV d’AG, une attestation ou un document interne imprimable.",
      inputSchema: z.object({
        type: z.enum(ASSOCIATION_DOCUMENT_TYPES),
        status: z.enum(["draft", "final", "archived"]).default("draft"),
        title: z.string().min(1).max(300),
        documentDate: localDateTime,
        content: z.string().max(200_000).default(""),
        memberId: optionalNullableUuid,
        fileUrl: z.string().url().nullable().optional(),
      }),
      annotations: writeTool,
    },
    async (args) => {
      requireMcpAccess(principal, "mcp:write", "manager");
      const document = await createAssociationDocument(
        args,
        mcpAuditActor(principal),
      );
      return toolResult({ document }, "Document créé.");
    },
  );

  server.registerTool(
    "update_association_document",
    {
      title: "Modifier un document",
      description: "Met à jour le contenu ou le statut d’un document.",
      inputSchema: z.object({
        id: z.string().uuid(),
        version: z.number().int().min(0).optional(),
        type: z.enum(ASSOCIATION_DOCUMENT_TYPES).optional(),
        status: z.enum(["draft", "final", "archived"]).optional(),
        title: z.string().min(1).max(300).optional(),
        documentDate: localDateTime.optional(),
        content: z.string().max(200_000).optional(),
        memberId: optionalNullableUuid,
        fileUrl: z.string().url().nullable().optional(),
      }),
      annotations: writeTool,
    },
    async ({ id, ...updates }) => {
      requireMcpAccess(principal, "mcp:write", "manager");
      const document = await updateAssociationDocument(
        id,
        updates,
        mcpAuditActor(principal),
      );
      return toolResult({ document }, "Document mis à jour.");
    },
  );

  server.registerTool(
    "archive_association_document",
    {
      title: "Archiver un document",
      description: "Archive un document sans supprimer son historique.",
      inputSchema: z.object({
        id: z.string().uuid(),
        confirm: z.literal(true),
      }),
      annotations: destructiveTool,
    },
    async ({ id }) => {
      requireMcpAccess(principal, "mcp:write", "manager");
      const document = await archiveAssociationDocument(
        id,
        mcpAuditActor(principal),
      );
      return toolResult({ document, archived: true });
    },
  );

  server.registerTool(
    "delete_archived_ag_minutes",
    {
      title: "Supprimer un PV archivé",
      description:
        "Supprime définitivement un procès-verbal déjà archivé et sa pièce jointe stockée.",
      inputSchema: z.object({
        id: z.string().uuid(),
        confirm: z.literal(true),
      }),
      annotations: destructiveTool,
    },
    async ({ id }) => {
      requireMcpAccess(principal, "mcp:write", "manager");
      const document = await deleteArchivedAgMinutes(
        id,
        mcpAuditActor(principal),
      );
      return toolResult(
        { id: document.id, deleted: true },
        "Procès-verbal supprimé définitivement.",
      );
    },
  );

  server.registerTool(
    "get_application_settings",
    {
      title: "Lire les réglages de l’association",
      description:
        "Retourne l’identité, les fenêtres de rappel et l’état non sensible de Telegram.",
      inputSchema: z.object({}),
      annotations: readOnlyTool,
    },
    async () => {
      requireMcpAccess(principal, "mcp:read", "admin");
      return toolResult({ settings: await getAssociationSettings() });
    },
  );

  server.registerTool(
    "update_application_settings",
    {
      title: "Modifier les réglages de l’association",
      description:
        "Met à jour l’identité, la cotisation affichée, les fenêtres de rappel et l’activation de Telegram. Le token Telegram reste exclusivement configurable dans l’interface administrateur.",
      inputSchema: z.object({
        associationName: z.string().min(2).max(160).optional(),
        schoolName: z.string().min(2).max(200).optional(),
        contactEmail: z.string().email().nullable().optional(),
        logoUrl: z
          .string()
          .nullable()
          .optional()
          .describe(
            "Chemin d'un logo déjà importé depuis Configuration, ou null pour revenir au logo par défaut.",
          ),
        rna: z
          .string()
          .regex(/^W\d{9}$/i, "Numéro RNA invalide")
          .optional(),
        headquarters: z
          .string()
          .max(300)
          .optional()
          .describe(
            "Siège social déclaré en préfecture, repris sur les documents officiels.",
          ),
        membershipFeeCents: z
          .number()
          .int()
          .min(0)
          .max(100_000)
          .nullable()
          .optional()
          .describe(
            "Cotisation annuelle affichée sur la page publique, en CENTIMES. null retire l'affichage : la page renvoie alors au bureau. Attention, null n'est pas 0 — 0 annoncerait une adhésion gratuite.",
          ),
        membershipFeeBasis: z
          .enum(["famille", "enfant", "non_precise"])
          .optional()
          .describe(
            "Ce que couvre la cotisation. Relève des statuts ; sans précision la page n'affirme rien sur ce point.",
          ),
        membershipFeeNote: z
          .string()
          .max(300)
          .optional()
          .describe("La marche à suivre pour régler, en une phrase."),
        signupNoticeMode: z
          .enum(["quotidien", "immediat", "aucun"])
          .optional()
          .describe(
            "Quand prévenir l'adresse de contact d'une inscription venue du site. « quotidien » (par défaut) regroupe tout dans un seul message — inscriptions, tâches, comptes à valider, demandes de compte refusées —, ce qui économise le quota de 100 e-mails par jour du palier gratuit de Resend ; « immediat » envoie un avis par inscription et par compte à valider, sans récapitulatif ; « aucun » n'envoie rien pour les inscriptions. Dans tous les modes, les comptes en attente de validation sont rappelés chaque jour.",
          ),
        taskReminderWindowDays: z.number().int().min(0).max(30).optional(),
        volunteerReminderWindowDays: z
          .number()
          .int()
          .min(0)
          .max(30)
          .optional(),
        telegramEnabled: z.boolean().optional(),
      }),
      annotations: writeTool,
    },
    async (args) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      const current = await getAssociationSettings();
      const settings = await saveAssociationSettings(
        {
          associationName:
            args.associationName ?? current.associationName,
          schoolName: args.schoolName ?? current.schoolName,
          contactEmail:
            args.contactEmail === undefined
              ? current.contactEmail
              : args.contactEmail,
          rna: args.rna ?? current.rna,
          headquarters: args.headquarters ?? current.headquarters,
          // `?? current` ne conviendrait pas : null est une valeur délibérée
          // ici — « retire le montant de la page » — et serait confondu avec
          // « ne touche pas au montant ».
          membershipFeeCents:
            args.membershipFeeCents === undefined
              ? current.membershipFeeCents
              : args.membershipFeeCents,
          membershipFeeBasis:
            args.membershipFeeBasis ?? current.membershipFeeBasis,
          membershipFeeNote:
            args.membershipFeeNote ?? current.membershipFeeNote,
          signupNoticeMode:
            args.signupNoticeMode ?? current.signupNoticeMode,
          taskReminderWindowDays:
            args.taskReminderWindowDays ??
            current.taskReminderWindowDays,
          volunteerReminderWindowDays:
            args.volunteerReminderWindowDays ??
            current.volunteerReminderWindowDays,
          telegramEnabled:
            args.telegramEnabled ?? current.telegramEnabled,
          // Le schéma remplace tout réglage absent par sa valeur par défaut.
          // Sans ces reprises, modifier le nom de l'association par cet outil
          // effaçait au passage le logo, le lien du groupe WhatsApp et la clé
          // de site reCAPTCHA — donc désactivait la protection des
          // formulaires publics sans que personne ne l'ait demandé.
          logoUrl: current.logoUrl,
          recaptchaEnabled: current.recaptchaEnabled,
          recaptchaSiteKey: current.recaptchaSiteKey,
          recaptchaMinScore: current.recaptchaMinScore,
          whatsappGroupUrl: current.whatsappGroupUrl,
        },
        mcpAuditActor(principal),
      );
      return toolResult({ settings }, "Réglages de l’association enregistrés.");
    },
  );

  server.registerTool(
    "get_outbound_mail_status",
    {
      title: "État de la messagerie",
      description:
        "Retourne la configuration non sensible de la messagerie sortante. Ne révèle jamais les secrets.",
      inputSchema: z.object({}),
      annotations: readOnlyTool,
    },
    async () => {
      requireMcpAccess(principal, "mcp:read", "admin");
      return toolResult({ settings: await getOutboundMailStatus() });
    },
  );

  server.registerTool(
    "update_outbound_mail_settings",
    {
      title: "Configurer la messagerie",
      description:
        "Configure les paramètres non sensibles de Resend ou SMTP. Les secrets doivent être saisis exclusivement dans l’interface administrateur. Changer le fournisseur, l’hôte, le port ou l’identifiant SMTP efface le mot de passe SMTP enregistré : il n’est jamais transmis à un autre serveur que celui pour lequel il a été saisi. Si un identifiant reste renseigné, la modification est refusée tant qu’un administrateur n’a pas saisi le nouveau mot de passe dans l’interface. Hors relais local (localhost, conteneur Docker), l’envoi exige TLS.",
      inputSchema: z.object({
        provider: z.enum(["resend", "smtp"]).optional(),
        enabled: z.boolean(),
        fromName: optionalNullableString,
        fromEmail: z.string().email().nullable().optional(),
        replyTo: z.string().email().nullable().optional(),
        domain: optionalNullableString,
        smtpHost: optionalNullableString,
        smtpPort: z.number().int().min(1).max(65_535).nullable().optional(),
        smtpSecure: z.boolean().optional(),
        smtpUsername: optionalNullableString,
      }),
      annotations: writeTool,
    },
    async (args) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      const current = await getOutboundMailStatus();
      const settings = await saveOutboundMailSettings(
        {
          provider: args.provider ?? current.provider,
          enabled: args.enabled,
          fromName:
            args.fromName === undefined ? current.fromName : args.fromName,
          fromEmail:
            args.fromEmail === undefined ? current.fromEmail : args.fromEmail,
          replyTo:
            args.replyTo === undefined ? current.replyTo : args.replyTo,
          domain: args.domain === undefined ? current.domain : args.domain,
          smtpHost:
            args.smtpHost === undefined ? current.smtpHost : args.smtpHost,
          smtpPort:
            args.smtpPort === undefined ? current.smtpPort : args.smtpPort,
          smtpSecure:
            args.smtpSecure === undefined
              ? current.smtpSecure
              : args.smtpSecure,
          smtpUsername:
            args.smtpUsername === undefined
              ? current.smtpUsername
              : args.smtpUsername,
        },
        mcpAuditActor(principal),
      );
      const motDePasseEfface =
        current.smtpPasswordConfigured && !settings.smtpPasswordConfigured;
      return toolResult(
        { settings, smtpPasswordCleared: motDePasseEfface },
        motDePasseEfface
          ? "Configuration e-mail enregistrée. Le serveur SMTP ayant changé, le mot de passe enregistré a été effacé : un administrateur doit saisir celui du nouveau serveur dans l’interface."
          : "Configuration e-mail enregistrée.",
      );
    },
  );

  server.registerTool(
    "send_test_email",
    {
      title: "Envoyer un e-mail de test",
      description:
        "Envoie un vrai message de test via le fournisseur configuré à l’adresse indiquée. Le mot de passe SMTP n’est présenté qu’au serveur pour lequel il a été saisi, et seulement sur une connexion chiffrée hors relais local.",
      inputSchema: z.object({
        to: z.string().email(),
        confirm: z.literal(true),
      }),
      annotations: {
        ...destructiveTool,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ to }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      const actor = mcpAuditActor(principal);
      // Le même message que le bouton de test des réglages : un test n'a de
      // sens que s'il ressemble aux vrais envois, logo et mise en page compris.
      const sent = await sendEmail({
        to,
        ...mailSettingsTestEmail(await getNotificationIdentity()),
        allowDisabled: true,
      });
      await markOutboundMailTest(actor, sent);
      if (!sent) throw new Error("L’envoi du message de test a échoué.");
      return toolResult({ sent: true, to }, "E-mail de test envoyé.");
    },
  );

  server.registerTool(
    "broadcast_to_adherents",
    {
      title: "Écrire aux adhérents",
      description:
        "Envoie un e-mail à tous les adhérents actifs disposant d’une adresse.",
      inputSchema: z.object({
        subject: z.string().min(2).max(160),
        message: z.string().min(2).max(10_000),
        schoolYear: z.string().regex(/^\d{4}-\d{4}$/).optional(),
        confirm: z.literal(true),
      }),
      annotations: {
        ...destructiveTool,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ subject, message, schoolYear }) => {
      requireMcpAccess(principal, "mcp:write", "admin");
      let members = await db
        .select({
          id: associationMembers.id,
          email: associationMembers.email,
          schoolYear: associationMembers.schoolYear,
        })
        .from(associationMembers)
        .where(eq(associationMembers.status, "active"))
        .orderBy(desc(associationMembers.createdAt));
      if (schoolYear)
        members = members.filter((item) => item.schoolYear === schoolYear);
      const recipients = uniqueRecipients(
        members.map((member) => member.email),
      );
      if (recipients.length === 0) {
        throw new Error("Aucun adhérent actif avec une adresse e-mail.");
      }
      // Même plafond que l'écrit à toute l'équipe : c'est une diffusion à tous.
      const rendreQuota = await assertBroadcastAllowed(principal.userId, {
        type: "equipe",
      });
      const mail = broadcastEmail({
        subject,
        message,
        senderName: principal.name,
        identity: await getNotificationIdentity(),
      });
      // Quota réservé avant l'envoi, rendu si le message n'a atteint
      // personne : un transport en panne ne doit pas faire refuser le
      // renvoi, une fois réparé, au motif de messages jamais reçus.
      let sent = 0;
      try {
        sent = await sendBulkEmail(recipients, mail);
      } finally {
        if (sent === 0) await rendreQuota();
      }
      await recordAudit(
        mcpAuditActor(principal),
        "mail.broadcast_adherents",
        "association_member",
        null,
        { requested: recipients.length, sent, schoolYear: schoolYear ?? null },
      );
      return toolResult({
        requested: recipients.length,
        sent,
        failed: recipients.length - sent,
      });
    },
  );

  server.registerTool(
    "list_audit_logs",
    {
      title: "Consulter le journal d’audit",
      description:
        `Liste les actions enregistrées : qui a fait quoi, quand, depuis le site ou depuis un connecteur. Utile pour contrôler l’activité avant une assemblée générale ou après un incident. ${AVIS_SAISIE_PUBLIQUE}`,
      inputSchema: z.object({
        action: z
          .string()
          .max(80)
          .optional()
          .describe(
            "Filtre par préfixe d’action, par exemple « accounting » ou « mail.broadcast ».",
          ),
        entityType: z.string().max(80).optional(),
        entityId: z.string().max(80).optional(),
        source: z.enum(["web", "mcp", "system"]).optional(),
        since: z
          .string()
          .datetime()
          .optional()
          .describe("Ne garder que les entrées postérieures à cette date ISO."),
        limit: z.number().int().min(1).max(500).default(100),
      }),
      annotations: readOnlyTool,
    },
    async ({ action, entityType, entityId, source, since, limit }) => {
      requireMcpAccess(principal, "mcp:read", "admin");
      const filters = [
        entityType ? eq(auditLogs.entityType, entityType) : undefined,
        entityId ? eq(auditLogs.entityId, entityId) : undefined,
        source ? eq(auditLogs.source, source) : undefined,
        since ? gte(auditLogs.createdAt, new Date(since)) : undefined,
        action ? like(auditLogs.action, `${action}%`) : undefined,
      ].filter(Boolean);
      const items = await db.query.auditLogs.findMany({
        where: filters.length ? and(...filters) : undefined,
        orderBy: [desc(auditLogs.createdAt)],
        limit,
        with: {
          actor: { columns: { id: true, name: true, email: true } },
        },
      });
      return toolResult({
        items: items.map(({ actor, details, ipAddress, ...entree }) => {
          const reste: Record<string, unknown> = {};
          const saisis: Record<string, string> = {};
          for (const [cle, valeur] of Object.entries(details ?? {})) {
            if (DETAILS_SAISIS.has(cle) && typeof valeur === "string") {
              saisis[cle] = valeur;
            } else {
              reste[cle] = valeur;
            }
          }
          // L'adresse IP vient de X-Forwarded-For : sans proxy qui remplace
          // l'en-tête, le client y écrit ce qu'il veut. Une adresse valide ne
          // peut rien porter d'autre ; tout le reste est mis à part.
          const ipLisible = ipAddress !== null && isIP(ipAddress) !== 0;
          return {
            ...entree,
            ipAddress: ipLisible ? ipAddress : null,
            ...(ipAddress !== null && !ipLisible
              ? saisiePublique({ ipAddress })
              : {}),
            details: {
              ...reste,
              ...(Object.keys(saisis).length > 0 ? saisiePublique(saisis) : {}),
            },
            // Nom et adresse de l'auteur : ceux qu'il a saisis en demandant son
            // compte, comme dans list_users.
            actor: actor
              ? { id: actor.id, ...saisiePublique({ name: actor.name, email: actor.email }) }
              : null,
          };
        }),
        count: items.length,
      });
    },
  );

  server.registerTool(
    "get_update_status",
    {
      title: "État des mises à jour",
      description:
        "Retourne la version installée de l’application, sa révision, sa date de construction, la cadence de la mise à jour automatique et si une version plus récente est publiée.",
      inputSchema: z.object({
        refresh: z
          .boolean()
          .default(false)
          .describe(
            "Forcer un contrôle immédiat au lieu du résultat mis en cache.",
          ),
      }),
      annotations: readOnlyTool,
    },
    async ({ refresh }) => {
      requireMcpAccess(principal, "mcp:read", "admin");
      const status = await getUpdateStatus({ force: refresh });
      return toolResult({ status });
    },
  );
}
