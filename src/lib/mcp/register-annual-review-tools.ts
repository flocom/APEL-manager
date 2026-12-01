import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { configuredBaseUrl } from "@/lib/base-url";
import { composerBilan, conseils } from "@/lib/bilan/composition";
import { anneeParDefaut, getAnnualReview } from "@/lib/services/annual-review";

import { type McpPrincipal, readOnlyTool, requireMcpAccess, toolResult } from "./types";

/**
 * Le bilan de l'année, en lecture.
 *
 * Un assistant qui aide à préparer l'assemblée générale a besoin des mêmes
 * chiffres que ceux qui seront projetés — pas d'une somme refaite de son côté,
 * avec d'autres règles de comptage. Cet outil lui donne les données du bilan
 * telles que l'application les relit, et la liste des pages qu'elle en tire.
 *
 * Réservé aux administrateurs : le bilan porte la comptabilité. Rien ne s'y
 * écrit — les textes se rédigent dans l'écran du bilan, où le bureau les voit
 * mis en page.
 */
export function registerAnnualReviewTools(server: McpServer, principal: McpPrincipal) {
  server.registerTool(
    "get_annual_review",
    {
      title: "Bilan de l’année",
      description:
        "Relit une année scolaire pour l’assemblée générale : manifestations tenues, bénévoles, adhésions, recettes et dépenses validées, trésorerie de fin d’année (à ce jour si l’année est en cours), et la liste des pages du bilan projeté. Sans année, celle sur laquelle porte la prochaine assemblée.",
      inputSchema: z.object({
        schoolYear: z
          .string()
          .regex(/^\d{4}-\d{4}$/)
          .optional()
          .describe("Année scolaire au format 2025-2026."),
      }),
      annotations: readOnlyTool,
    },
    async ({ schoolYear }) => {
      requireMcpAccess(principal, "mcp:read", "admin");
      const annee = schoolYear ?? anneeParDefaut();
      const bilan = await getAnnualReview(annee);
      const pages = composerBilan(bilan.donnees, bilan.contenu, bilan.identite);
      const base = configuredBaseUrl();
      return toolResult({
        schoolYear: annee,
        // Figés, les chiffres sont ceux que l'assemblée a vus : ils ne suivent
        // plus les écritures saisies depuis.
        frozenAt: bilan.figeLe,
        data: bilan.donnees,
        pages: pages.map((page) => ({ page: page.folio, section: page.rubrique })),
        toComplete: conseils(bilan.donnees, bilan.contenu)
          .filter((conseil) => !conseil.fait)
          .map((conseil) => ({ title: conseil.titre, detail: conseil.detail })),
        editUrl: base ? `${base}/dashboard/communication/bilan/${annee}` : null,
        presentationUrl: base ? `${base}/bilan/${annee}` : null,
      });
    },
  );
}
