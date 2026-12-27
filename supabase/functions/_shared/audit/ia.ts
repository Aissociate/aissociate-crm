// Audit blanc : appels au modèle d'IA (OpenRouter), avec plafond de dépense par audit.
// Les pièces contiennent des données de stagiaires : `data_collection: "deny"` écarte les
// fournisseurs qui conservent les contenus pour entraîner leurs modèles.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { lireJson } from "./regles.ts";

/** Lit aussi les PDF, ce que tous les modèles de vision ne savent pas faire. */
export const MODELE_LECTURE = "anthropic/claude-haiku-5.5";
const MODELE_AVIS = "anthropic/claude-sonnet-5.6";

export type Reglages = { cle: string; lecture: string; avis: string };
export class PlafondAtteint extends Error {
  constructor() { super("Plafond de dépense d'IA atteint pour cet audit. Relevez-le, puis relancez."); }
}

export async function chargerReglages(sb: SupabaseClient): Promise<Reglages> {
  const { data } = await sb.from("parametres").select("valeur").eq("cle", "ai").maybeSingle();
  const ai = (data?.valeur ?? {}) as Record<string, string>;
  const cle = (Deno.env.get("OPENROUTER_API_KEY") || ai.openrouter_key || "").trim();
  if (!cle) throw new Error("Clé OpenRouter absente (Paramètres > IA).");
  return { cle, lecture: ai.model_vision || MODELE_LECTURE, avis: ai.model_plan || ai.model || MODELE_AVIS };
}

type Contenu = string | Record<string, unknown>[];

/** Un appel, un objet JSON contenant `attendue`. La dépense est ajoutée à l'audit même si la réponse est inexploitable. */
export async function demanderJson(sb: SupabaseClient, r: Reglages, p: {
  auditId: string; modele: string; systeme: string; contenu: Contenu; attendue: string; pdf?: boolean; max?: number;
}): Promise<Record<string, unknown>> {
  for (let essai = 0; essai < 2; essai++) {
    const { data: a, error } = await sb.from("audits_blancs").select("cout_ia, plafond_ia").eq("id", p.auditId).single();
    if (error) throw new Error(`Audit illisible : ${error.message}`);
    if (Number(a.cout_ia) >= Number(a.plafond_ia)) throw new PlafondAtteint();
    const rep = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST", signal: AbortSignal.timeout(180_000),
      headers: { "Authorization": `Bearer ${r.cle}`, "Content-Type": "application/json", "HTTP-Referer": "https://aissociate.crm", "X-Title": "CRM Formation AIssociate" },
      body: JSON.stringify({
        model: p.modele, max_tokens: p.max ?? 6000, usage: { include: true }, reasoning: { exclude: true },
        provider: { data_collection: "deny" },
        // Lecture par le modèle lui-même : aucun service d'OCR tiers ne reçoit la pièce.
        ...(p.pdf ? { plugins: [{ id: "file-parser", pdf: { engine: "native" } }] } : {}),
        messages: [
          { role: "system", content: p.systeme + (essai ? "\nRAPPEL : réponds par le seul objet JSON demandé, rien avant, rien après." : "") },
          { role: "user", content: p.contenu },
        ],
      }),
    });
    const j = await rep.json().catch(() => ({}));
    const cout = Number(j?.usage?.cost);
    if (cout > 0) await sb.rpc("audit_ajouter_cout", { p_audit: p.auditId, p_cout: cout });
    if (!rep.ok) throw new Error(`Service d'IA indisponible (${rep.status}) ${String(j?.error?.message ?? "").slice(0, 160)}`.trim());
    const o = lireJson(String(j?.choices?.[0]?.message?.content ?? ""), p.attendue);
    if (o) return o;
  }
  throw new Error("La réponse de l'IA n'est pas exploitable. Relancez.");
}

/** Base64 par blocs : `String.fromCharCode(...octets)` déborde sur un gros fichier. */
export function base64(o: Uint8Array): string {
  let s = "";
  for (let i = 0; i < o.length; i += 0x8000) s += String.fromCharCode(...o.subarray(i, i + 0x8000));
  return btoa(s);
}
