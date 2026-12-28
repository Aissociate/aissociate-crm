// Contrôle indépendant de toute communication sortante du CRM : e-mails
// (send-email), WhatsApp, newsletter, articles de blog et posts LinkedIn.
//   1. liens : règles fixes (liens.ts) ;
//   2. contenu : relecture par un autre modèle, contre les faits du CRM.
// Un contrôle qui ne peut pas se faire BLOQUE : rien ne part sans relecture ou
// sans qu'un humain passe outre explicitement.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { chargerFaits, chargerPages } from "./faits.ts";
import { type Origine, type Probleme, type Reseau, verifierLiens } from "./liens.ts";
import { indisponible, modeleControle, relire } from "./verificateur.ts";

export type { Origine, Probleme };
export interface Controle {
  ok: boolean;
  /** Tous les blocages peuvent-ils être levés par un humain ? */
  forcable: boolean;
  problemes: Probleme[];
}

export interface MessageSortant {
  canal: "email" | "whatsapp" | "newsletter" | "blog" | "linkedin";
  origine: Origine;
  destinataires?: string[];
  contactId?: string | null;
  sujet: string;
  texte?: string | null;
  html?: string | null;
  pieces?: string[];
  /** Ce que l'utilisateur a demandé à l'IA : ses propres informations font foi. */
  demande?: string;
}

export const reseauDeno: Reseau = {
  fetch: (u, i) => fetch(u, i),
  resoudre: async (hote) => {
    const lire = async (type: "A" | "AAAA") => {
      try { return await Deno.resolveDns(hote, type); }
      catch (e) { if (e instanceof Deno.errors.NotFound) return []; throw e; }
    };
    const [a, b] = await Promise.allSettled([lire("A"), lire("AAAA")]);
    const ips = [a, b].flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    if (!ips.length && (a.status === "rejected" || b.status === "rejected")) throw new Error("résolution impossible");
    return ips;
  },
};

export const texteDuHtml = (h: string) => h
  .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/(p|div|tr|h\d|li)>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
  .replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*/g, "\n\n").trim();

export function conclure(problemes: Probleme[]): Controle {
  const bloquants = problemes.filter((p) => p.gravite === "bloquant");
  return { ok: bloquants.length === 0, forcable: bloquants.every((p) => p.forcable), problemes };
}

/** Motif lisible, pour les écrans qui n'affichent qu'un message d'erreur. */
export function messageControle(c: Controle): string {
  const l = c.problemes.filter((p) => p.gravite === "bloquant")
    .map((p) => `• ${p.extrait ? `« ${p.extrait} » : ` : ""}${p.explication}${p.correction ? ` ${p.correction}` : ""}`);
  return `Envoi arrêté par le contrôleur :\n${l.join("\n")}`;
}

const hote = (u: string | undefined) => { try { return new URL(u ?? "").hostname; } catch { return null; } };

/**
 * `db` : client de service (le contrôleur doit voir tous les faits). `forcer` :
 * un humain a lu les remarques ; les liens morts restent bloqués.
 */
export async function controlerEnvoi(db: SupabaseClient, m: MessageSortant, options: { forcer?: boolean; userId?: string | null } = {}): Promise<Controle> {
  let controle: Controle;
  try {
    const [pages, faits, { data: ligne }, notesLues] = await Promise.all([
      chargerPages(db),
      chargerFaits(db, { destinataires: m.destinataires ?? [], contactId: m.contactId }),
      db.from("parametres").select("valeur").eq("cle", "ai").maybeSingle(),
      db.from("parametres").select("valeur").eq("cle", "controle").maybeSingle(),
    ]);
    const ai = (ligne?.valeur ?? {}) as Record<string, unknown>;
    // Notes de la direction (Paramètres). Jamais dans le code : elles sont confidentielles.
    const notes = String((notesLues.data?.valeur as { notes?: unknown } | null)?.notes ?? "");
    if (notesLues.error) console.error("[controle] notes internes illisibles :", notesLues.error.message);
    const texte = m.texte?.trim() || texteDuHtml(m.html ?? "");
    const [liens, contenu] = await Promise.all([
      verifierLiens([m.sujet, m.texte, m.html?.replace(/<img\b[^>]*>/gi, " ")], {
        pages, origine: m.origine, reseau: reseauDeno, hoteApi: hote(Deno.env.get("SUPABASE_URL")), sources: `${faits}\n${notes}\n${m.demande ?? ""}`,
      }),
      options.forcer ? Promise.resolve([]) : relire(
        { sujet: m.sujet, texte, pieces: m.pieces ?? [], demande: m.demande, faits, notes, origine: m.origine },
        { apiKey: (Deno.env.get("OPENROUTER_API_KEY") || String(ai.openrouter_key ?? "")).trim(), modele: modeleControle(ai) },
      ),
    ]);
    controle = conclure(options.forcer ? liens.filter((p) => !p.forcable) : [...liens, ...contenu]);
  } catch (e) {
    console.error("[controle] échec :", e instanceof Error ? e.message : e);
    controle = conclure(options.forcer ? [] : [indisponible("erreur interne")]);
  }
  await tracer(db, m, controle, options);
  return controle;
}

/** À la rédaction : seulement ce qui est faux à coup sûr (lien mort, page de notre site inexistante). */
export async function controlerLiensProposition(db: SupabaseClient, sujet: string, corps: string, reseau: Reseau = reseauDeno): Promise<Probleme[]> {
  const liens = await verifierLiens([sujet, corps], { pages: await chargerPages(db), origine: "ia", reseau, hoteApi: hote(Deno.env.get("SUPABASE_URL")) });
  return liens.filter((p) => !p.forcable);
}

/** Journal d'audit (Administration). Ne fait jamais échouer l'envoi. */
async function tracer(db: SupabaseClient, m: MessageSortant, c: Controle, o: { forcer?: boolean; userId?: string | null }) {
  try {
    const { error } = await db.from("audit_log").insert({
      user_id: o.userId ?? null, entite: "communication", entite_id: null,
      action: !c.ok ? "controle_envoi_bloque" : o.forcer ? "controle_envoi_force" : "controle_envoi_ok",
      details: { canal: m.canal, origine: m.origine, destinataires: (m.destinataires ?? []).slice(0, 20), sujet: m.sujet, problemes: c.problemes },
    });
    if (error) console.error("[controle] trace non écrite :", error.message);
  } catch (e) { console.error("[controle] trace non écrite :", e instanceof Error ? e.message : e); }
}
