// Mode autonome — accès à la base (règles pures : autonomie_regles.ts).
// Réglage par espace dans studio_workspaces.autonomie (migration 20261207100000_studio_autonomie.sql).
// Colonne absente : mode indisponible, tout reste soumis à validation comme avant.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { debutJourReunion, nettoyerReglage, REGLAGE_DEFAUT, type Reglage } from "./autonomie_regles.ts";

export async function chargerReglage(sb: SupabaseClient, wsId: string): Promise<{ reglage: Reglage; disponible: boolean }> {
  const { data, error } = await sb.from("studio_workspaces").select("autonomie").eq("id", wsId).maybeSingle();
  if (error) return { reglage: { ...REGLAGE_DEFAUT, accord_chat: false }, disponible: false };
  return { reglage: nettoyerReglage((data as { autonomie?: unknown } | null)?.autonomie), disponible: true };
}

export async function enregistrerReglage(sb: SupabaseClient, wsId: string, reglage: Reglage): Promise<string | null> {
  const { error } = await sb.from("studio_workspaces").update({ autonomie: reglage }).eq("id", wsId);
  return error ? error.message : null;
}

/** Actions parties sans validation aujourd'hui (jour de La Réunion) : décidées par « autonome:<agent> ». */
export async function faitesAujourdhui(sb: SupabaseClient, wsId: string): Promise<number> {
  const { count } = await sb.from("studio_livrables").select("id", { count: "exact", head: true })
    .eq("workspace_id", wsId).like("decide_par", "autonome:%").gte("decide_le", debutJourReunion());
  return count ?? 0;
}

/** Adresses des personnes qui se connectent à l'espace : seules cibles de « mail_interne ». */
export async function adressesInternes(sb: SupabaseClient, wsId: string): Promise<string[]> {
  const { data } = await sb.from("studio_users").select("email").eq("workspace_id", wsId).eq("actif", true).limit(200);
  return (data ?? []).map((u) => String(u.email).toLowerCase());
}
