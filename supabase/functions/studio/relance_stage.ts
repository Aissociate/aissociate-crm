// Relance quotidienne des espaces en Stage : e-mail au propriétaire (démo en visio, et rappel des
// contrats quand les heures du mois sont presque consommées) + action à faire sur la fiche du
// contact dans le CRM. Règles, garde-fous et textes : relance_stage_regles.ts.
//
// Passe avec la tâche planifiée quotidienne « studio-ameliorations » (action `ameliorations_cron`),
// sans tâche de plus. Réglage `parametres.studio_relance_stage` = { actif, a_blanc, exclus[] } :
//   absent ou actif:false  → rien n'est fait ;
//   actif:true, a_blanc    → les destinataires sont listés dans job_runs, AUCUN e-mail ne part ;
//   actif:true, a_blanc:false → envoi réel.
// Chaque passage est consigné dans job_runs (fonction « studio-relance-stage »).
// Sans la table studio_relances_stage (migration), aucun envoi n'est possible : le passage échoue.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { journaliserEmail } from "../_shared/journal_email.ts";
import * as courrielStudio from "./courriel.ts";
import {
  aRelancer, CLE_PARAMETRE, courriel, descriptionAction, FONCTION_JOB, lireReglage,
  type EspaceStage, type Motif, type Relance, type RelanceFaite,
} from "./relance_stage_regles.ts";

const DOMAINE_TEST = "controle.aissociate.re";
const SITE = (Deno.env.get("SITE_URL") ?? "https://aissociate.re").replace(/\/+$/, "");
/** Plafond d'envois par passage : un incident de comptage ne peut pas écrire à tout le monde. */
const ENVOIS_MAX = 30;

export type Ligne = { espace: string; email: string; motif: Motif; heures_pct: number; objet: string; contact_crm: boolean; etat: "a_envoyer" | "envoyee" | "echec" | "deja_faite" | "reportee"; erreur?: string };
export type Bilan = { etat: "desactivee" | "a_blanc" | "envoi"; stages: number; lignes: Ligne[]; envoyees: number; message: string };

const debutMoisUtc = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
/** Date du jour à La Réunion (UTC+4), pour l'action du CRM. */
const jourReunion = (d: Date) => new Date(d.getTime() + 4 * 3_600_000).toISOString().slice(0, 10);

/** Espaces en Stage, ouverts, avec leur propriétaire et leur activité. */
async function espacesEnStage(sb: SupabaseClient, maintenant: Date): Promise<EspaceStage[]> {
  const { data: ws, error } = await sb.from("studio_workspaces")
    .select("id, nom, created_at, quota_messages_mois, expire_le, suspendu")
    .eq("contrat", "stage").eq("actif", true);
  if (error) throw new Error(`lecture des espaces : ${error.message}`);
  const jour = maintenant.toISOString().slice(0, 10);
  const ouverts = (ws ?? []).filter((w) => !w.suspendu && !(w.expire_le && String(w.expire_le) < jour));
  if (!ouverts.length) return [];
  const { data: proprios, error: eu } = await sb.from("studio_users").select("workspace_id, email, prenom, created_at")
    .in("workspace_id", ouverts.map((w) => w.id)).eq("role", "proprietaire").eq("actif", true).order("created_at", { ascending: true });
  if (eu) throw new Error(`lecture des propriétaires : ${eu.message}`);
  const mois = debutMoisUtc(maintenant);
  return await Promise.all(ouverts.map(async (w) => {
    const p = (proprios ?? []).find((u) => u.workspace_id === w.id);
    const [{ count, error: ec }, { data: dernier, error: ed }] = await Promise.all([
      // Même compte que le quota du mois (etats.compterDemandesMois).
      sb.from("studio_messages").select("id", { count: "exact", head: true }).eq("workspace_id", w.id).eq("role", "user").eq("hors_quota", false).gte("created_at", mois),
      sb.from("studio_messages").select("created_at").eq("workspace_id", w.id).eq("role", "user").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (ec || ed) throw new Error(`lecture de l'activité : ${(ec ?? ed)?.message}`);
    return {
      id: String(w.id), nom: String(w.nom ?? ""), created_at: String(w.created_at),
      quota: w.quota_messages_mois as number | null, demandes_mois: count ?? 0,
      derniere_demande: (dernier?.created_at as string | undefined) ?? null,
      proprietaire: p ? { email: String(p.email), prenom: (p.prenom as string | null) ?? null } : null,
    };
  }));
}

/** Fiche du CRM de cette adresse (la plus ancienne), créée à l'inscription par le circuit des formulaires. */
async function contactCrm(sb: SupabaseClient, email: string): Promise<string | null> {
  const { data } = await sb.from("contacts").select("id").ilike("email", email.replace(/[%_\\]/g, "\\$&")).order("created_at", { ascending: true }).limit(1).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/** Envoi réel d'une relance : la ligne studio_relances_stage est posée AVANT l'e-mail (clé unique = pas de doublon). */
async function envoyer(sb: SupabaseClient, r: Relance, maintenant: Date): Promise<{ etat: Ligne["etat"]; erreur?: string }> {
  const email = String(r.espace.proprietaire?.email).toLowerCase();
  const { data: pose, error } = await sb.from("studio_relances_stage")
    .insert({ workspace_id: r.espace.id, motif: r.motif, mois: r.mois, email, envoyee_le: maintenant.toISOString() }).select("id").single();
  if (error) {
    if (error.code === "23505") return { etat: "deja_faite" };
    throw new Error(`table studio_relances_stage : ${error.message}`); // migration absente : on arrête tout, rien n'est parti
  }
  const m = courriel(r, SITE);
  try {
    await courrielStudio.envoyer(sb, { a: email, objet: m.objet, html: m.html, texte: m.texte });
  } catch (e) {
    await sb.from("studio_relances_stage").delete().eq("id", pose.id); // pas parti : une prochaine fois
    return { etat: "echec", erreur: e instanceof Error ? e.message : String(e) };
  }
  const contactId = await contactCrm(sb, email);
  await journaliserEmail(sb, { destinataires: [email], sujet: m.objet, corps: m.html, contact_id: contactId }, { origine: "automatique", libelle: "Studio IA — relance du stage" });
  let actionId: string | null = null;
  if (contactId) {
    const { data: action, error: ea } = await sb.from("contact_actions")
      .insert({ contact_id: contactId, date_action: jourReunion(maintenant), type: "appel", description: descriptionAction(r), faite: false }).select("id").maybeSingle();
    if (ea) console.error("[studio] relance du stage, action du CRM non créée :", ea.message);
    actionId = (action?.id as string | undefined) ?? null;
  }
  await sb.from("studio_relances_stage").update({ contact_id: contactId, action_id: actionId }).eq("id", pose.id);
  return { etat: "envoyee" };
}

/**
 * Repère les espaces à relancer et, hors passage à blanc, leur écrit.
 * `aBlanc: true` force la simple liste, quel que soit le réglage (aperçu depuis le CRM).
 */
export async function analyser(sb: SupabaseClient, o: { aBlanc?: boolean; maintenant?: Date } = {}): Promise<Bilan> {
  const maintenant = o.maintenant ?? new Date();
  const { data: row } = await sb.from("parametres").select("valeur").eq("cle", CLE_PARAMETRE).maybeSingle();
  const reglage = lireReglage(row?.valeur);
  const aBlanc = o.aBlanc === true || reglage.a_blanc;
  if (!reglage.actif && o.aBlanc !== true) return { etat: "desactivee", stages: 0, lignes: [], envoyees: 0, message: "Relance des stages désactivée (parametres.studio_relance_stage)" };

  const espaces = await espacesEnStage(sb, maintenant);
  let faites: RelanceFaite[] = [];
  if (espaces.length) {
    const { data, error } = await sb.from("studio_relances_stage").select("workspace_id, motif, mois, envoyee_le").in("workspace_id", espaces.map((e) => e.id));
    if (error && !aBlanc) throw new Error(`table studio_relances_stage : ${error.message}`);
    faites = (data ?? []) as RelanceFaite[];
  }
  const relances = aRelancer(espaces, faites, maintenant, { exclus: reglage.exclus, domainesExclus: [DOMAINE_TEST] });

  const lignes: Ligne[] = [];
  let envoyees = 0;
  for (const r of relances) {
    const email = String(r.espace.proprietaire?.email).toLowerCase();
    const base = { espace: r.espace.nom.replace(/^µ/, ""), email, motif: r.motif, heures_pct: Math.round(r.part * 100), objet: courriel(r, SITE).objet };
    if (aBlanc) { lignes.push({ ...base, contact_crm: Boolean(await contactCrm(sb, email)), etat: "a_envoyer" }); continue; }
    if (envoyees >= ENVOIS_MAX) { lignes.push({ ...base, contact_crm: false, etat: "reportee" }); continue; }
    const res = await envoyer(sb, r, maintenant);
    if (res.etat === "envoyee") envoyees++;
    lignes.push({ ...base, contact_crm: res.etat === "envoyee" ? Boolean(await contactCrm(sb, email)) : false, ...res });
  }
  const echecs = lignes.filter((l) => l.etat === "echec").length;
  const message = aBlanc
    ? `${espaces.length} espace(s) en stage, ${lignes.length} à relancer (passage à blanc : aucun e-mail envoyé)`
    : `${espaces.length} espace(s) en stage, ${envoyees} relance(s) envoyée(s)${echecs ? `, ${echecs} échec(s) d'envoi` : ""}`;
  return { etat: aBlanc ? "a_blanc" : "envoi", stages: espaces.length, lignes, envoyees, message };
}

/** Passage planifié : analyse, envoi éventuel, journal (job_runs). */
export async function executer(sb: SupabaseClient): Promise<Bilan | null> {
  const debut = new Date();
  try {
    const b = await analyser(sb);
    await sb.from("job_runs").insert({
      fonction: FONCTION_JOB, started_at: debut.toISOString(), finished_at: new Date().toISOString(),
      ok: !b.lignes.some((l) => l.etat === "echec"), message: b.message, detail: { etat: b.etat, stages: b.stages, lignes: b.lignes },
    });
    return b;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[studio] relance des stages :", message);
    await sb.from("job_runs").insert({
      fonction: FONCTION_JOB, started_at: debut.toISOString(), finished_at: new Date().toISOString(), ok: false,
      message: `Échec : ${message}`.slice(0, 500),
    });
    return null;
  }
}
