// Edge Function — envoi de l'attestation de formation d'UN stagiaire par e-mail.
//
// Seul chemin d'envoi de l'attestation depuis le CRM : l'écran Émargement et
// l'assistant IA (après validation de sa carte) passent tous les deux ici. La
// règle est donc contrôlée au moment de l'envoi, pas seulement à l'écran :
// session validée et terminée, émargement du stagiaire complet
// (_shared/attestation.ts). Le PDF est toujours reproduit juste avant l'envoi,
// pour partir avec les dates et les heures émargées à cet instant.
//
// POST { session_id, participant_id, objet?, message?, origine? }, jeton de
// l'utilisateur : la RLS reste le périmètre.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { enTetesCors, reponseJson } from "../_shared/http.ts";
import { journaliserEmail } from "../_shared/journal_email.ts";
import { messageAttestation, TYPE_ATTESTATION } from "../_shared/attestation.ts";
import { chargerAttestations } from "../_shared/attestation_donnees.ts";

const corsHeaders = enTetesCors();
const json = reponseJson(corsHeaders);

const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    const auth = req.headers.get("Authorization");
    if (!auth) return json({ error: "Non authentifié" }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const db = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (!user) return json({ error: "Non authentifié" }, 401);

    const corps = await req.json() as { session_id?: string; participant_id?: string; objet?: string; message?: string; origine?: string };
    if (!corps.session_id || !corps.participant_id) return json({ error: "session_id et participant_id requis" }, 400);

    const dossier = await chargerAttestations(db, corps.session_id);
    if (!dossier) return json({ error: "Session introuvable" }, 404);
    const p = dossier.participants.find((x) => x.id === corps.participant_id);
    if (!p) return json({ error: "Ce stagiaire n'est pas inscrit à cette session" }, 404);
    const nom = [p.prenom?.trim(), p.nom?.trim().toUpperCase()].filter(Boolean).join(" ") || "stagiaire";
    if (p.etat.blocageEnvoi) return json({ error: `Envoi impossible pour ${nom} : ${p.etat.blocageEnvoi}.` }, 409);
    const email = p.email?.trim();
    if (!email) return json({ error: `Envoi impossible pour ${nom} : pas d'adresse e-mail.` }, 409);

    // Ligne du dossier Qualiopi, créée au besoin (sans effet si elle existe).
    const { error: ePrep } = await db.rpc("qualiopi_prepare_session", { p_session: corps.session_id });
    if (ePrep) return json({ error: `Préparation du dossier Qualiopi : ${ePrep.message}` }, 500);
    const { data: ligne } = await db.from("qualiopi_dossier_docs").select("id")
      .eq("session_id", corps.session_id).eq("participant_id", p.id).eq("type_doc", TYPE_ATTESTATION).maybeSingle();
    if (!ligne) return json({ error: `Pas de ligne « Attestation » dans le dossier Qualiopi de ${nom}.` }, 409);

    const appeler = async (fonction: string, body: unknown): Promise<Record<string, unknown>> => {
      const r = await fetch(`${url}/functions/v1/${fonction}`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: auth }, body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => ({})) as Record<string, unknown>;
      if (!r.ok || d.error) throw new Error(String(d.error ?? `${fonction} : erreur ${r.status}`));
      return d;
    };

    const pdf = await appeler("qualiopi-doc", { docId: ligne.id });
    const { data: signee } = await db.storage.from(String(pdf.bucket ?? "qualiopi")).createSignedUrl(String(pdf.path), 86_400);
    if (!signee?.signedUrl) return json({ error: "Le PDF de l'attestation n'a pas pu être relu." }, 500);

    const defaut = messageAttestation(dossier.session.titre);
    const objet = (corps.objet?.trim() || defaut.objet).slice(0, 250);
    const message = (corps.message?.trim() || defaut.message).slice(0, 10_000);
    const texte = `Bonjour ${p.prenom?.trim() || nom},\n\n${message}\n\nL'équipe Aissociate`;
    const html = texte.split(/\n{2,}/).map((x) => `<p>${escHtml(x).replaceAll("\n", "<br/>")}</p>`).join("");
    const attachments = [{
      filename: `Attestation de formation - ${nom}`.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) + ".pdf",
      url: signee.signedUrl,
    }];
    await appeler("send-email", { to: email, subject: objet, html, text: texte, attachments, contact_id: p.contact_id, origine: corps.origine === "ia_assistant" ? "ia" : "utilisateur", modele: !corps.objet?.trim() && !corps.message?.trim() });

    // Le mail est parti : un échec de rangement est signalé, il n'annule rien.
    const parIa = corps.origine === "ia_assistant";
    await journaliserEmail(db, {
      destinataires: [email], sujet: objet, corps: texte, contact_id: p.contact_id, attachments, owner_id: user.id,
    }, parIa ? { origine: "ia_assistant", libelle: "Assistant IA" } : { origine: "utilisateur", libelle: "Émargement" });
    const { error: eStatut } = await db.from("qualiopi_dossier_docs").update({ statut: "envoye" }).eq("id", ligne.id);
    if (eStatut) console.error("[attestation-formation] envoyée, statut non enregistré :", eStatut.message);

    return json({ ok: true, stagiaire: nom, envoye_a: email, doc_id: ligne.id });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erreur serveur" }, 500);
  }
});
