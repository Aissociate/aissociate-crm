// Audit blanc : entrée et sortie des pièces, communes à la direction et au dépôt client.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { BUCKET, signalerNouveaute } from "./travaux.ts";
import { cheminPreuve, controlerFichier, FICHIERS_MAX, TAILLE_MAX } from "./fichiers.ts";
import { numeros } from "./regles.ts";

const VOLUME_MAX = 600 * 1024 * 1024;

export async function sha256(s: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** Jeton de 256 bits, impossible à deviner, sans caractère à encoder dans une adresse. */
export const nouveauJeton = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const htmlSur = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function journaliser(sb: SupabaseClient, l: { audit_id: string; action: string; detail?: string; depot_id?: string; user_id?: string; ip?: string }): Promise<void> {
  const { error } = await sb.from("audit_journal").insert(l);
  if (error) console.error("[audit] journal :", error.message);
}

export async function envoyerEmail(to: string, subject: string, html: string): Promise<boolean> {
  try {
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-email`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}` },
      body: JSON.stringify({ to, subject, html, modele: true }),
    });
    if (!r.ok) console.error("[audit] e-mail non envoyé :", r.status);
    return r.ok;
  } catch (e) { console.error("[audit] e-mail non envoyé :", e instanceof Error ? e.message : e); return false; }
}

/**
 * Corps de la requête : JSON, ou formulaire avec fichier (action « deposer »).
 * Au-delà du plafond, la suite est lue sans être gardée : couper l'envoi donnerait une erreur
 * réseau au lieu d'un refus clair. (Le relais limite déjà le total à 60 Mo.)
 * Null = trop volumineux.
 */
export async function lireCorps(req: Request): Promise<Record<string, unknown> | null> {
  const type = req.headers.get("content-type") ?? "", formulaire = type.startsWith("multipart/form-data");
  const max = formulaire ? TAILLE_MAX + 100_000 : 200_000;
  const blocs: Uint8Array[] = [];
  let taille = 0;
  for await (const b of req.body ?? []) {
    taille += b.length;
    if (taille <= max) blocs.push(b);
    else blocs.length = 0;
  }
  if (taille > max) return null;
  try {
    const corps = new Response(new Blob(blocs), { headers: { "content-type": type } });
    if (formulaire) return { ...Object.fromEntries((await corps.formData()).entries()), action: "deposer" };
    const j = await corps.json();
    return j && typeof j === "object" ? j : {};
  } catch { return {}; }
}

export type AuditCourant = {
  id: string; etat: string; cadrage: unknown; titre: string; evaluation_commencee_le: string | null; responsable_id: string | null; created_by: string | null;
  audit_organismes: { id: string; nom: string; interne: boolean; accord_donnees_le: string | null };
};
export async function chargerAudit(sb: SupabaseClient, id: unknown): Promise<AuditCourant | null> {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await sb.from("audits_blancs")
    .select("id, etat, cadrage, titre, evaluation_commencee_le, responsable_id, created_by, audit_organismes(id, nom, interne, accord_donnees_le)").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data as unknown as AuditCourant | null;
}

/** Contrôle, range et inscrit une pièce. Le client ne choisit ni l'audit ni le chemin de stockage. */
export async function enregistrerPiece(sb: SupabaseClient, audit: AuditCourant, p: {
  octets: Uint8Array; nom: unknown; indicateurs: unknown; origine: "direction" | "client" | "crm"; source?: string; depot_id?: string; user_id?: string; ip?: string;
}): Promise<{ id: string; nom: string } | { erreur: string }> {
  if (audit.etat === "valide") return { erreur: "Cet audit est validé : il ne reçoit plus de pièce." };
  if (!audit.audit_organismes.interne && !audit.audit_organismes.accord_donnees_le) {
    return { erreur: "Enregistrez d'abord la date de signature de l'accord de sous-traitance des données." };
  }
  const f = await controlerFichier(p.octets, p.nom);
  if ("erreur" in f) return f;
  const { data: existantes, error: e1 } = await sb.from("audit_preuves").select("nom, taille, empreinte, depot_id").eq("audit_id", audit.id);
  if (e1) throw new Error(e1.message);
  const dejaLa = (existantes ?? []).find((x) => x.empreinte === f.empreinte);
  // Au client, on ne révèle pas le nom d'une pièce déposée par quelqu'un d'autre.
  const doublon = { erreur: dejaLa && (p.origine !== "client" || dejaLa.depot_id === p.depot_id) ? `Cette pièce est déjà dans l'audit : « ${dejaLa.nom} ».` : `« ${f.nom} » a déjà été reçu.` };
  if (dejaLa) return doublon;
  if ((existantes ?? []).length >= FICHIERS_MAX) return { erreur: `Cet audit contient déjà ${FICHIERS_MAX} pièces, le maximum.` };
  if ((existantes ?? []).reduce((t, x) => t + x.taille, 0) + p.octets.length > VOLUME_MAX) return { erreur: "Cet audit a atteint 600 Mo de pièces, le maximum." };

  const id = crypto.randomUUID(), chemin = cheminPreuve(audit.id, id, f.nom);
  const { error: e2 } = await sb.storage.from(BUCKET).upload(chemin, p.octets, { contentType: f.mime, upsert: false });
  if (e2) throw new Error(`Rangement impossible : ${e2.message}`);
  const { error: e3 } = await sb.from("audit_preuves").insert({
    id, audit_id: audit.id, depot_id: p.depot_id ?? null, origine: p.origine, source: p.source ?? null, nom: f.nom, chemin,
    mime: f.mime, taille: p.octets.length, empreinte: f.empreinte, indicateurs: numeros(p.indicateurs), created_by: p.user_id ?? null,
  });
  if (e3) {
    await sb.storage.from(BUCKET).remove([chemin]);
    if (e3.code === "23505") return doublon;
    throw new Error(e3.message);
  }
  await journaliser(sb, { audit_id: audit.id, action: "piece_deposee", detail: f.nom, depot_id: p.depot_id, user_id: p.user_id, ip: p.ip });
  return { id, nom: f.nom };
}

/** Efface le fichier puis la ligne : une ligne sans fichier se voit, un fichier sans ligne serait oublié. */
export async function supprimerPiece(sb: SupabaseClient, p: { id: string; audit_id: string; nom: string; chemin: string; indicateurs: number[] }, qui: { depot_id?: string; user_id?: string; ip?: string }): Promise<void> {
  const { error: e1 } = await sb.storage.from(BUCKET).remove([p.chemin]);
  if (e1) throw new Error(`Suppression impossible : ${e1.message}`);
  const { error: e2 } = await sb.from("audit_preuves").delete().eq("id", p.id);
  if (e2) throw new Error(e2.message);
  await journaliser(sb, { audit_id: p.audit_id, action: "piece_retiree", detail: p.nom, ...qui });
  await signalerNouveaute(sb, p.audit_id, p.indicateurs);
}
