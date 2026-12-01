// Agendas choisis d'un compte connecté (Google, Microsoft) : ceux que les agents consultent,
// et celui où ils créent par défaut. Un réglage par compte et par espace (studio_agendas).
//
// Sans réglage (ou table absente) : l'agenda principal seul, comme avant.
// Les noms sont enregistrés avec le choix : la consigne des agents se construit sans appeler Zernio.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import type { Agenda } from "./bureau.ts";

export const AGENDAS_MAX = 10;

export type AgendaChoisi = { id: string; nom: string; lecture_seule: boolean };
export type Reglage = { lus: AgendaChoisi[]; creation: string | null };

// ─── Partie pure (testée) ────────────────────────────────────────────────────

const plat = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Choix du propriétaire, revalidé contre les agendas réellement visibles par le compte.
 * L'agenda de création doit être modifiable ; il est toujours consulté (disponibilités).
 */
export function normaliser(disponibles: Agenda[], lus: unknown, creation: unknown): Reglage | { erreur: string } {
  const parId = new Map(disponibles.map((a) => [a.id, a]));
  const ids = [...new Set((Array.isArray(lus) ? lus : []).map(String))].filter((id) => parId.has(id));
  const cree = creation ? String(creation) : null;
  if (cree) {
    const a = parId.get(cree);
    if (!a) return { erreur: "L'agenda de création n'existe plus dans ce compte : rechargez la liste." };
    if (a.lecture_seule) return { erreur: `« ${a.nom} » est en lecture seule : choisissez un autre agenda pour les nouveaux rendez-vous.` };
    if (!ids.includes(cree)) ids.push(cree);
  }
  if (!ids.length) return { erreur: "Cochez au moins un agenda." };
  if (ids.length > AGENDAS_MAX) return { erreur: `${AGENDAS_MAX} agendas au plus.` };
  return {
    lus: disponibles.filter((a) => ids.includes(a.id)).map((a) => ({ id: a.id, nom: a.nom, lecture_seule: a.lecture_seule })),
    creation: cree,
  };
}

/** Réglage relu de la base : forme vérifiée, null si inexploitable. */
export function versReglage(ligne: { lus?: unknown; creation?: unknown } | null | undefined): Reglage | null {
  const lus = (Array.isArray(ligne?.lus) ? ligne!.lus as Record<string, unknown>[] : [])
    .filter((a) => a && typeof a.id === "string" && a.id)
    .map((a) => ({ id: String(a.id), nom: String(a.nom || a.id), lecture_seule: Boolean(a.lecture_seule) }));
  if (!lus.length) return null;
  const creation = typeof ligne?.creation === "string" && lus.some((a) => a.id === ligne.creation && !a.lecture_seule) ? ligne.creation : null;
  return { lus, creation };
}

/** Agenda désigné par son nom par l'agent (casse et accents ignorés ; nom exact d'abord, puis début du nom). */
export function agendaNomme(r: Reglage, nom: unknown): AgendaChoisi | null {
  const n = plat(String(nom ?? ""));
  if (!n) return null;
  return r.lus.find((a) => plat(a.nom) === n) ?? (r.lus.filter((a) => plat(a.nom).startsWith(n)).length === 1 ? r.lus.find((a) => plat(a.nom).startsWith(n))! : null);
}

/** Agenda où créer : celui demandé par l'agent s'il est modifiable, sinon celui par défaut (null = principal). */
export function agendaDeCreation(r: Reglage | null, nom: unknown): { agenda: AgendaChoisi | null } | { erreur: string } {
  const demande = String(nom ?? "").trim();
  if (!r) return demande ? { erreur: "Un seul agenda est utilisé dans cet espace : ne précise pas d'agenda." } : { agenda: null };
  if (!demande) return { agenda: r.lus.find((a) => a.id === r.creation) ?? null };
  const a = agendaNomme(r, demande);
  const modifiables = r.lus.filter((x) => !x.lecture_seule).map((x) => `« ${x.nom} »`).join(", ");
  if (!a) return { erreur: `Agenda « ${demande} » inconnu. Agendas où créer un rendez-vous : ${modifiables || "aucun"}.` };
  if (a.lecture_seule) return { erreur: `« ${a.nom} » est en lecture seule. Agendas où créer un rendez-vous : ${modifiables || "aucun"}.` };
  return { agenda: a };
}

/** Lignes ajoutées à la consigne des agents quand plusieurs agendas sont choisis. */
export function consigneAgendas(r: Reglage | null): string {
  if (!r) return "";
  const defaut = r.lus.find((a) => a.id === r.creation);
  return [
    `- Agendas consultés : ${r.lus.map((a) => `« ${a.nom} »${a.lecture_seule ? " (lecture seule)" : ""}`).join(", ")}. agenda_lister les lit tous (chaque rendez-vous porte le nom de son agenda) ; « agenda » limite à l'un d'eux.`,
    `- Nouveau rendez-vous : créé dans ${defaut ? `« ${defaut.nom} »` : "l'agenda principal"} sauf si tu donnes « agenda » (nom exact d'un agenda non en lecture seule). Dis toujours dans quel agenda tu le proposes.`,
  ].join("\n");
}

// ─── Base ────────────────────────────────────────────────────────────────────

/** Réglage du compte (null : aucun, ou table pas encore créée → agenda principal). */
export async function lireReglage(sb: SupabaseClient, wsId: string, compteId: string): Promise<Reglage | null> {
  const { data, error } = await sb.from("studio_agendas").select("lus, creation").eq("workspace_id", wsId).eq("compte_id", compteId).maybeSingle();
  return error ? null : versReglage(data);
}

export async function enregistrerReglage(sb: SupabaseClient, wsId: string, compteId: string, r: Reglage, par: string): Promise<{ ok: true } | { erreur: string }> {
  const { error } = await sb.from("studio_agendas").upsert(
    { workspace_id: wsId, compte_id: compteId, lus: r.lus, creation: r.creation, choisi_par: par.slice(0, 200), updated_at: new Date().toISOString() },
    { onConflict: "workspace_id,compte_id" },
  );
  return error ? { erreur: `Enregistrement impossible : ${error.message}` } : { ok: true };
}

/** Retour à l'agenda principal seul (ou compte déconnecté). */
export async function oublierReglage(sb: SupabaseClient, wsId: string, compteId: string): Promise<void> {
  await sb.from("studio_agendas").delete().eq("workspace_id", wsId).eq("compte_id", compteId);
}
