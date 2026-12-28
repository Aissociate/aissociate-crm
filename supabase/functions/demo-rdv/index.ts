// Fonction serveur — rendez-vous de démo en visio du Studio IA (page d'accueil du site).
//
// Le visiteur choisit son créneau dès le formulaire ; il reçoit aussitôt la
// confirmation (lien de visio, invitation d'agenda, lien pour déplacer ou
// annuler), puis un rappel la veille (avec « Je confirme ma présence ») et un
// rappel une heure avant. Objectif : moins de rendez-vous manqués.
//
// Actions (POST JSON { action, … }) :
//   creneaux                         → créneaux libres
//   reserver  { nom, email, debut… } → crée le rendez-vous (+ prospect dans le CRM)
//   lire      { token }              → le rendez-vous, pour la page /demo/:token
//   deplacer  { token, debut }       → nouveau créneau
//   annuler   { token }
//   confirmer { token }              → présence confirmée
//   issue     { id, issue, relancer? } → équipe du CRM (connectée) : « honore » ou « absent »,
//                                      avec e-mail « nous nous sommes manqués » si relancer
//   rappels                          → cron (clé service obligatoire), toutes les 10 min
//
// Côté CRM : le prospect arrive par contact_requests (déclencheur lead_to_contact),
// le rendez-vous apparaît dans le Calendrier (contact_actions de type « rdv »),
// la salle de visio est celle de la fiche contact (enregistrement possible) et
// les responsables reçoivent une notification. Les e-mails sont tracés en Messagerie.
//
// Erreurs métier : réponse 200 { erreur, code } (lisible par supabase-js sans
// décoder un statut HTTP). Réglages : parametres.demo_rdv (voir _shared/demo_creneaux.ts).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { enTetesCors, reponseJson } from "../_shared/http.ts";
import { journaliserEmail } from "../_shared/journal_email.ts";
import { genererLienVisio, lienVisioValide } from "../_shared/visio.ts";
import {
  creneauPropose, creneauxLibres, invitationIcs, libelleCreneau, lienGoogleAgenda, localReunion,
  rappelDu, reglagesDemo, type ReglagesDemo,
} from "../_shared/demo_creneaux.ts";

const corsHeaders = enTetesCors();
const json = reponseJson(corsHeaders);
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SITE = (Deno.env.get("SITE_URL") ?? "https://aissociate.re").replace(/\/+$/, "");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TITRE = "Démo Studio IA — Aissociate";

type Rdv = {
  id: string; token: string; contact_id: string | null; action_id: string | null;
  nom: string; societe: string | null; email: string; telephone: string | null;
  debut: string; duree_min: number; statut: string; lien_visio: string; sequence: number;
  presence_confirmee_at: string | null; rappel_veille_at: string | null; rappel_heure_at: string | null;
  created_at: string; updated_at: string | null; relance_absent_at?: string | null;
};

const erreur = (code: string, message: string, plus: Record<string, unknown> = {}) => json({ erreur: message, code, ...plus });
const propre = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
const html = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const prenomDe = (nom: string) => nom.split(" ")[0] ?? "";
const lienGestion = (r: Rdv, plus = "") => `${SITE}/demo/${r.token}${plus}`;

async function reglages(sb: SupabaseClient): Promise<ReglagesDemo> {
  const { data } = await sb.from("parametres").select("valeur").eq("cle", "demo_rdv").maybeSingle();
  return reglagesDemo(data?.valeur);
}

/** Créneaux déjà pris : démos confirmées et rendez-vous du Calendrier du CRM posés à une heure précise. */
async function creneauxPris(sb: SupabaseClient, sauf?: string): Promise<string[]> {
  const maintenant = new Date();
  const { data: demos } = await sb.from("demo_rdv").select("id, debut").eq("statut", "confirme").gte("debut", maintenant.toISOString());
  const pris = (demos ?? []).filter((d) => d.id !== sauf).map((d) => d.debut as string);
  const { data: rdvs } = await sb.from("contact_actions").select("date_action, heure_action")
    .eq("type", "rdv").eq("faite", false).gte("date_action", localReunion(maintenant).date).not("heure_action", "is", null).limit(500);
  for (const a of rdvs ?? []) {
    const t = new Date(`${a.date_action}T${String(a.heure_action).slice(0, 5)}:00+04:00`);
    if (Number.isFinite(t.getTime())) pris.push(t.toISOString());
  }
  return pris;
}

// ── E-mails ──────────────────────────────────────────────────────────────────

const bouton = (href: string, texte: string, plein = true) =>
  `<a href="${href}" style="display:inline-block;margin:4px 6px 4px 0;padding:11px 20px;font-weight:bold;font-size:14px;text-decoration:none;${plein ? "background:#ea6a1e;color:#ffffff;" : "background:#ffffff;color:#15151f;border:1px solid #c9c9d1;"}">${texte}</a>`;

function gabarit(titre: string, corps: string): string {
  return `<!DOCTYPE html><html lang="fr"><body style="margin:0;font-family:Arial,Helvetica,sans-serif;background:#f2ece4;color:#15151f;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #e3ddd4;">
<tr><td style="padding:32px 28px;font-size:15px;line-height:1.6;">
<h1 style="margin:0 0 16px;font-size:21px;line-height:1.3;">${titre}</h1>
${corps}
<p style="margin:24px 0 0;font-size:13px;color:#6b6b76;">Aissociate · Studio IA · Saint-Denis, La Réunion · 06 92 24 68 60</p>
</td></tr></table></td></tr></table></body></html>`;
}

const encart = (r: Rdv) =>
  `<p style="margin:16px 0;padding:14px 16px;background:#f7f3ee;border-left:4px solid #ea6a1e;"><b>${html(libelleCreneau(r.debut))}</b> (heure de La Réunion)<br>Durée : ${r.duree_min} minutes, en visio<br>Lien : <a href="${r.lien_visio}">${html(r.lien_visio)}</a></p>`;

const descriptionAgenda = (r: Rdv) =>
  `Démo en visio du Studio IA (${r.duree_min} minutes) avec un conseiller Aissociate.\nRejoindre : ${r.lien_visio}\nDéplacer ou annuler : ${lienGestion(r)}`;

type Message = "confirmation" | "modification" | "annulation" | "veille" | "heure" | "absent";

function message(r: Rdv, type: Message): { sujet: string; corps: string } {
  const bonjour = `<p>Bonjour ${html(prenomDe(r.nom))},</p>`;
  const quand = libelleCreneau(r.debut);
  const agenda = lienGoogleAgenda({ debut: r.debut, duree_min: r.duree_min, titre: TITRE, description: descriptionAgenda(r), lien: r.lien_visio });
  const gerer = `<p>Un empêchement ? Déplacez ou annulez votre rendez-vous en un clic, sans avoir à nous appeler :</p><p>${bouton(lienGestion(r), "Déplacer ou annuler", false)}</p>`;
  switch (type) {
    case "confirmation":
    case "modification":
      return {
        sujet: `${type === "confirmation" ? "Votre démo Studio IA est réservée" : "Votre démo Studio IA est déplacée"} : ${quand}`,
        corps: gabarit(type === "confirmation" ? "Votre démo est réservée" : "Votre démo est déplacée", `${bonjour}
<p>${type === "confirmation" ? "Merci pour votre demande. Voici votre rendez-vous :" : "C'est noté. Voici votre nouveau rendez-vous :"}</p>
${encart(r)}
<p>${bouton(r.lien_visio, "Rejoindre la visio")}${bouton(agenda, "Ajouter à Google Agenda", false)}</p>
<p>L'invitation jointe (fichier .ics) l'ajoute à Outlook, Apple Calendrier ou tout autre agenda. Aucune installation : la visio s'ouvre dans votre navigateur. Vous recevrez un rappel la veille et une heure avant.</p>
<p>Pendant ces ${r.duree_min} minutes, nous regardons votre activité et vous voyez les agents travailler sur un cas à vous. Pensez à un exemple concret : un post à écrire, un devis à relancer, un courrier en attente.</p>
${gerer}`),
      };
    case "veille":
      return {
        sujet: `Rappel : votre démo Studio IA, ${quand}`,
        corps: gabarit("Votre démo approche", `${bonjour}
<p>Nous nous retrouvons bientôt pour votre démo du Studio IA :</p>
${encart(r)}
<p>Un clic suffit pour nous dire que vous serez là :</p>
<p>${bouton(lienGestion(r, "?confirmer=1"), "Je confirme ma présence")}${bouton(lienGestion(r), "Je préfère déplacer", false)}</p>
<p>Si le créneau ne vous convient plus, déplacez-le : cela nous évite de vous attendre, et libère la place pour un autre dirigeant.</p>`),
      };
    case "heure":
      return {
        sujet: `C'est dans une heure : votre démo Studio IA à ${quand.split(" à ")[1]}`,
        corps: gabarit("Votre démo commence dans une heure", `${bonjour}
${encart(r)}
<p>${bouton(r.lien_visio, "Rejoindre la visio")}</p>
<p>La visio s'ouvre dans votre navigateur, sans installation. Un imprévu de dernière minute ? ${`<a href="${lienGestion(r)}">Déplacez votre rendez-vous</a>`} ou appelez-nous au 06 92 24 68 60.</p>`),
      };
    case "absent":
      return {
        sujet: "Nous nous sommes manqués : reprenons un créneau pour votre démo",
        corps: gabarit("Nous nous sommes manqués", `${bonjour}
<p>Nous vous attendions pour votre démo du Studio IA, ${html(quand)}. Un imprévu, cela arrive : aucune inquiétude.</p>
<p>Votre démo vous attend toujours. Choisissez le moment qui vous convient, en un clic :</p>
<p>${bouton(lienGestion(r), "Choisir un nouveau créneau")}</p>
<p>Vous préférez qu'on vous appelle ? Répondez simplement à cet e-mail, ou joignez-nous au 06 92 24 68 60.</p>`),
      };
    case "annulation":
      return {
        sujet: "Votre démo Studio IA est annulée",
        corps: gabarit("Votre démo est annulée", `${bonjour}
<p>Votre rendez-vous du ${html(quand)} est annulé, comme vous l'avez demandé. Rien d'autre à faire.</p>
<p>Quand vous aurez un moment, vous pouvez reprendre un créneau :</p>
<p>${bouton(`${SITE}/#capture`, "Choisir un autre créneau")}</p>`),
      };
  }
}

/** Expédie un e-mail du rendez-vous (invitation .ics jointe quand elle a un sens) et le trace en Messagerie. */
async function envoyer(sb: SupabaseClient, r: Rdv, type: Message): Promise<boolean> {
  const { sujet, corps } = message(r, type);
  const avecInvitation = type === "confirmation" || type === "modification" || type === "annulation";
  const ics = avecInvitation
    ? invitationIcs({ id: r.id, debut: r.debut, duree_min: r.duree_min, sequence: r.sequence, titre: TITRE, description: descriptionAgenda(r), lien: r.lien_visio, annule: type === "annulation" })
    : null;
  try {
    const rep = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE}` },
      body: JSON.stringify({
        to: r.email, subject: sujet, html: corps, modele: true,
        // send-email confie l'« url » à nodemailer, qui accepte une URL data: : pas de fichier à stocker.
        attachments: ics ? [{ filename: "demo-studio-ia.ics", url: `data:text/calendar;charset=utf-8;base64,${btoa(String.fromCharCode(...new TextEncoder().encode(ics)))}` }] : [],
      }),
    });
    if (!rep.ok) { console.error(`[demo-rdv] e-mail ${type} non envoyé :`, (await rep.text()).slice(0, 300)); return false; }
  } catch (e) {
    console.error(`[demo-rdv] e-mail ${type} non envoyé :`, e instanceof Error ? e.message : e);
    return false;
  }
  await journaliserEmail(sb, { destinataires: [r.email], sujet, corps, contact_id: r.contact_id }, { origine: "automatique", libelle: "Démo en visio" });
  return true;
}

// ── CRM : calendrier et notifications ────────────────────────────────────────

const descriptionAction = (r: Rdv, etat = "") =>
  `Démo visio Studio IA (${r.duree_min} min)${r.societe ? ` — ${r.societe}` : ""}${etat ? ` — ${etat}` : ""} — ${r.lien_visio}`;

async function majAction(sb: SupabaseClient, r: Rdv, etat = "", faite = false): Promise<void> {
  if (!r.contact_id) return;
  const { date, heure } = localReunion(r.debut);
  const ligne = { date_action: date, heure_action: heure, type: "rdv", description: descriptionAction(r, etat), faite };
  if (r.action_id) {
    const { error } = await sb.from("contact_actions").update(ligne).eq("id", r.action_id);
    if (error) console.error("[demo-rdv] action du calendrier non mise à jour :", error.message);
    return;
  }
  const { data, error } = await sb.from("contact_actions").insert({ ...ligne, contact_id: r.contact_id }).select("id").maybeSingle();
  if (error) { console.error("[demo-rdv] action du calendrier non créée :", error.message); return; }
  if (data?.id) { r.action_id = data.id; await sb.from("demo_rdv").update({ action_id: data.id }).eq("id", r.id); }
}

/** Notification in-app aux responsables (direction, administrateurs). */
async function prevenirEquipe(sb: SupabaseClient, r: Rdv, titre: string, cle: string): Promise<void> {
  try {
    const { data: profils } = await sb.from("profiles").select("id, role, is_admin, actif, approved");
    const cibles = (profils ?? []).filter((p) => p.actif !== false && p.approved !== false && (p.is_admin || p.role === "admin" || p.role === "directeur_commercial"));
    if (!cibles.length) return;
    const { error } = await sb.from("notifications").insert(cibles.map((p) => ({
      user_id: p.id, type: "rdv", titre,
      corps: `${r.nom}${r.societe ? ` (${r.societe})` : ""} — ${libelleCreneau(r.debut)}`,
      lien: r.contact_id ? `/contacts?id=${r.contact_id}` : "/calendrier",
      dedupe_key: `demo-${r.id}-${cle}`,
    })));
    if (error) console.error("[demo-rdv] notification non créée :", error.message);
  } catch (e) { console.error("[demo-rdv] notification non créée :", e instanceof Error ? e.message : e); }
}

/** Contact du CRM pour cette adresse : celui qui existe, sinon un prospect créé par le circuit des formulaires du site. */
async function rattacherContact(sb: SupabaseClient, r: Rdv, source: string, messageLibre: string): Promise<string | null> {
  const { data: connu } = await sb.from("contacts").select("id").ilike("email", r.email).order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (connu?.id) return connu.id as string;
  const [premier, ...reste] = r.nom.split(" ");
  const { data, error } = await sb.from("contact_requests").insert({
    first_name: reste.length ? premier : null,
    last_name: reste.length ? reste.join(" ") : premier,
    email: r.email, phone: r.telephone, company: r.societe,
    request_type: "Studio IA (agents IA) — démo en visio",
    message: `Démo en visio réservée : ${libelleCreneau(r.debut)} (heure de La Réunion).${r.societe ? ` Entreprise : ${r.societe}.` : ""}${messageLibre ? ` ${messageLibre}` : ""}`,
    source, status: "new",
  }).select("id").maybeSingle();
  if (error || !data) throw new Error(error?.message ?? "Demande non enregistrée");
  // Le déclencheur lead_to_contact a créé la fiche et renseigné contact_id.
  const { data: demande } = await sb.from("contact_requests").select("contact_id").eq("id", data.id).maybeSingle();
  return (demande?.contact_id as string | null) ?? null;
}

// ── Actions ──────────────────────────────────────────────────────────────────

const vuePublique = (r: Rdv) => ({
  prenom: prenomDe(r.nom), debut: r.debut, duree_min: r.duree_min, statut: r.statut, lien_visio: r.lien_visio,
  presence_confirmee: !!r.presence_confirmee_at, passe: new Date(r.debut).getTime() + r.duree_min * 60_000 < Date.now(),
});

async function lireRdv(sb: SupabaseClient, token: unknown): Promise<Rdv | null> {
  if (!UUID.test(String(token ?? ""))) return null;
  const { data } = await sb.from("demo_rdv").select("*").eq("token", String(token)).maybeSingle();
  return (data as Rdv | null) ?? null;
}

async function reserver(sb: SupabaseClient, c: Record<string, unknown>): Promise<Response> {
  const nom = propre(c.nom, 120), email = propre(c.email, 200).toLowerCase(), debut = String(c.debut ?? "");
  const societe = propre(c.societe, 160) || null, telephone = propre(c.telephone, 40) || null;
  // Champ piège rempli : un robot. On répond comme si tout allait bien.
  if (propre(c.site, 200)) return json({ ok: true, debut });
  if (!nom) return erreur("saisie", "Indiquez votre nom.");
  if (!EMAIL.test(email)) return erreur("saisie", "Indiquez une adresse e-mail valide : la confirmation et le lien de visio y sont envoyés.");

  const r0 = await reglages(sb);
  const maintenant = new Date();
  const libres = () => creneauxPris(sb).then((pris) => creneauxLibres(r0, new Date(), pris));
  if (!creneauPropose(r0, debut, maintenant, await creneauxPris(sb))) {
    return erreur("creneau_pris", "Ce créneau vient d'être pris. Choisissez-en un autre.", { creneaux: await libres() });
  }

  // Une seule démo à venir par adresse : on renvoie la confirmation au lieu d'en créer une seconde.
  const { data: existant } = await sb.from("demo_rdv").select("*").ilike("email", email).eq("statut", "confirme")
    .gte("debut", maintenant.toISOString()).order("debut").limit(1).maybeSingle();
  if (existant) {
    await envoyer(sb, existant as Rdv, "confirmation");
    return json({ ok: true, deja: true, debut: (existant as Rdv).debut });
  }

  // Le rendez-vous d'abord : l'index unique sur le créneau tranche si deux personnes cliquent ensemble.
  const debutIso = new Date(debut).toISOString();
  const { data: cree, error } = await sb.from("demo_rdv").insert({
    nom, societe, email, telephone, debut: debutIso, duree_min: r0.duree_min,
    lien_visio: genererLienVisio(`Demo ${societe ?? nom}`), source: propre(c.source, 120) || null,
  }).select("*").maybeSingle();
  if (error || !cree) {
    if (error?.code === "23505") return erreur("creneau_pris", "Ce créneau vient d'être pris. Choisissez-en un autre.", { creneaux: await libres() });
    throw new Error(error?.message ?? "Rendez-vous non enregistré");
  }
  const r = cree as Rdv;

  try {
    r.contact_id = await rattacherContact(sb, r, propre(c.source, 120) || "/", propre(c.message, 600));
  } catch (e) {
    // Sans fiche dans le CRM, personne ne saurait que le rendez-vous existe : on le retire.
    await sb.from("demo_rdv").delete().eq("id", r.id);
    console.error("[demo-rdv] prospect non enregistré :", e instanceof Error ? e.message : e);
    return erreur("refus", "Votre demande n'a pas pu être enregistrée. Réessayez dans quelques minutes ou appelez-nous au 06 92 24 68 60.");
  }

  if (r.contact_id) {
    // Salle de visio de la fiche contact : c'est elle que le conseiller ouvre (et peut enregistrer) depuis le CRM.
    const { data: contact } = await sb.from("contacts").select("lien_visio").eq("id", r.contact_id).maybeSingle();
    const salle = lienVisioValide(contact?.lien_visio as string | null);
    if (salle) r.lien_visio = salle;
    else await sb.from("contacts").update({ lien_visio: r.lien_visio }).eq("id", r.contact_id);
    await sb.from("demo_rdv").update({ contact_id: r.contact_id, lien_visio: r.lien_visio }).eq("id", r.id);
  }
  await majAction(sb, r);
  await prevenirEquipe(sb, r, "Nouvelle démo en visio réservée", "reservee");
  const envoye = await envoyer(sb, r, "confirmation");
  return json({ ok: true, debut: r.debut, email_envoye: envoye, gestion: lienGestion(r) });
}

async function deplacer(sb: SupabaseClient, c: Record<string, unknown>): Promise<Response> {
  const r = await lireRdv(sb, c.token);
  if (!r) return erreur("introuvable", "Ce lien n'est plus valable.");
  // Un rendez-vous manqué (« absent ») se reprend depuis le même lien : il redevient confirmé.
  const manque = r.statut === "absent";
  if (!manque && (r.statut !== "confirme" || new Date(r.debut).getTime() < Date.now())) return erreur("ferme", "Ce rendez-vous ne peut plus être déplacé. Réservez un nouveau créneau depuis notre site.");
  const r0 = await reglages(sb);
  const debut = String(c.debut ?? "");
  const libres = async () => creneauxLibres(r0, new Date(), await creneauxPris(sb, r.id));
  if (!creneauPropose(r0, debut, new Date(), await creneauxPris(sb, r.id))) {
    return erreur("creneau_pris", "Ce créneau vient d'être pris. Choisissez-en un autre.", { creneaux: await libres() });
  }
  const { data, error } = await sb.from("demo_rdv").update({
    debut: new Date(debut).toISOString(), sequence: r.sequence + 1, updated_at: new Date().toISOString(),
    presence_confirmee_at: null, rappel_veille_at: null, rappel_heure_at: null, statut: "confirme",
    ...(manque ? { relance_absent_at: null } : {}),
  }).eq("id", r.id).eq("statut", r.statut).select("*").maybeSingle();
  if (error || !data) {
    if (error?.code === "23505") return erreur("creneau_pris", "Ce créneau vient d'être pris. Choisissez-en un autre.", { creneaux: await libres() });
    throw new Error(error?.message ?? "Rendez-vous non modifié");
  }
  const nouveau = data as Rdv;
  // Après une absence, l'ancienne action du calendrier reste dans l'historique : on en crée une nouvelle.
  if (manque) nouveau.action_id = null;
  await majAction(sb, nouveau, manque ? "reprise après une absence" : "déplacée par le prospect");
  await prevenirEquipe(sb, nouveau, manque ? "Démo en visio reprise après une absence" : "Démo en visio déplacée par le prospect", `deplacee-${nouveau.sequence}`);
  await envoyer(sb, nouveau, "modification");
  return json({ ok: true, rdv: vuePublique(nouveau) });
}

async function annuler(sb: SupabaseClient, c: Record<string, unknown>): Promise<Response> {
  const r = await lireRdv(sb, c.token);
  if (!r) return erreur("introuvable", "Ce lien n'est plus valable.");
  if (r.statut === "annule") return json({ ok: true, rdv: vuePublique(r) });
  if (r.statut !== "confirme" || new Date(r.debut).getTime() < Date.now()) return erreur("ferme", "Ce rendez-vous est déjà passé.");
  const { data, error } = await sb.from("demo_rdv").update({
    statut: "annule", annule_at: new Date().toISOString(), sequence: r.sequence + 1, updated_at: new Date().toISOString(),
  }).eq("id", r.id).select("*").maybeSingle();
  if (error || !data) throw new Error(error?.message ?? "Rendez-vous non annulé");
  const annule = data as Rdv;
  await majAction(sb, annule, "ANNULÉE par le prospect", true);
  await prevenirEquipe(sb, annule, "Démo en visio annulée par le prospect", "annulee");
  await envoyer(sb, annule, "annulation");
  return json({ ok: true, rdv: vuePublique(annule) });
}

async function confirmer(sb: SupabaseClient, c: Record<string, unknown>): Promise<Response> {
  const r = await lireRdv(sb, c.token);
  if (!r) return erreur("introuvable", "Ce lien n'est plus valable.");
  if (r.statut !== "confirme") return erreur("ferme", "Ce rendez-vous a été annulé.", { rdv: vuePublique(r) });
  if (!r.presence_confirmee_at) {
    r.presence_confirmee_at = new Date().toISOString();
    await sb.from("demo_rdv").update({ presence_confirmee_at: r.presence_confirmee_at, updated_at: r.presence_confirmee_at }).eq("id", r.id);
    await majAction(sb, r, "présence confirmée");
  }
  return json({ ok: true, rdv: vuePublique(r) });
}

/**
 * Équipe du CRM : après le rendez-vous, dire si le prospect est venu. « absent » peut
 * envoyer l'e-mail « nous nous sommes manqués », dont le lien permet de reprendre un créneau.
 */
async function issue(sb: SupabaseClient, req: Request, c: Record<string, unknown>): Promise<Response> {
  // Appelant = utilisateur connecté du CRM qui voit ce rendez-vous (RLS de demo_rdv).
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: moi } = await db.auth.getUser();
  if (!moi?.user) return json({ error: "Non authentifié" }, 401);
  const id = String(c.id ?? ""), resultat = String(c.issue ?? "");
  if (!UUID.test(id) || (resultat !== "honore" && resultat !== "absent")) return json({ error: "Demande invalide" }, 400);
  const { data: visible } = await db.from("demo_rdv").select("id").eq("id", id).maybeSingle();
  if (!visible) return json({ error: "Rendez-vous introuvable" }, 404);
  const { data: avant } = await sb.from("demo_rdv").select("*").eq("id", id).maybeSingle();
  const r = avant as Rdv | null;
  if (!r || r.statut === "annule") return erreur("ferme", "Ce rendez-vous a été annulé par le prospect.");
  if (new Date(r.debut).getTime() > Date.now()) return erreur("ferme", "Ce rendez-vous n'a pas encore eu lieu.");
  const { error } = await sb.from("demo_rdv").update({ statut: resultat, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(error.message);
  r.statut = resultat;
  await majAction(sb, r, resultat === "honore" ? "prospect venu" : "PROSPECT ABSENT", true);
  let relance = false;
  if (resultat === "absent" && c.relancer && !r.relance_absent_at) {
    relance = await envoyer(sb, r, "absent");
    if (relance) await sb.from("demo_rdv").update({ relance_absent_at: new Date().toISOString() }).eq("id", id);
  }
  return json({ ok: true, statut: resultat, relance });
}

/** Cron : rappels de la veille et de l'heure qui précède. Chaque rappel est réservé avant l'envoi, libéré si l'envoi échoue. */
async function rappels(sb: SupabaseClient): Promise<Response> {
  const startedAt = new Date().toISOString();
  const maintenant = new Date();
  const { data, error } = await sb.from("demo_rdv").select("*").eq("statut", "confirme")
    .gte("debut", maintenant.toISOString()).lte("debut", new Date(maintenant.getTime() + 25 * 3600_000).toISOString());
  if (error) return json({ error: error.message }, 500);
  let envoyes = 0, echecs = 0;
  for (const r of (data ?? []) as Rdv[]) {
    // Référence = dernière modification : après un déplacement, la confirmation vient de repartir.
    const du = rappelDu({ ...r, created_at: r.updated_at ?? r.created_at }, maintenant);
    if (!du) continue;
    const colonne = du === "veille" ? "rappel_veille_at" : "rappel_heure_at";
    const { data: pris } = await sb.from("demo_rdv").update({ [colonne]: new Date().toISOString() })
      .eq("id", r.id).is(colonne, null).select("id").maybeSingle();
    if (!pris) continue; // un autre passage s'en occupe
    if (await envoyer(sb, r, du)) envoyes++;
    else { echecs++; await sb.from("demo_rdv").update({ [colonne]: null }).eq("id", r.id); }
  }
  // « Santé des jobs » : une ligne seulement quand il s'est passé quelque chose (le cron tourne toutes les 10 min).
  if (envoyes || echecs) {
    try {
      await sb.from("job_runs").insert({
        fonction: "demo-rdv", started_at: startedAt, finished_at: new Date().toISOString(),
        ok: echecs === 0, message: `${envoyes} rappel(s) envoyé(s)${echecs ? `, ${echecs} en échec` : ""}`, detail: { envoyes, echecs },
      });
    } catch { /* le journal ne doit jamais faire échouer le job */ }
  }
  return json({ ok: true, envoyes, echecs });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE);
  try {
    const c = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    switch (c.action) {
      case "creneaux": {
        const r0 = await reglages(sb);
        return json({ creneaux: creneauxLibres(r0, new Date(), await creneauxPris(sb)), duree_min: r0.duree_min });
      }
      case "reserver": return await reserver(sb, c);
      case "lire": {
        const r = await lireRdv(sb, c.token);
        if (!r) return erreur("introuvable", "Ce lien n'est plus valable.");
        const r0 = await reglages(sb);
        return json({ rdv: vuePublique(r), creneaux: creneauxLibres(r0, new Date(), await creneauxPris(sb, r.id)) });
      }
      case "deplacer": return await deplacer(sb, c);
      case "annuler": return await annuler(sb, c);
      case "confirmer": return await confirmer(sb, c);
      case "issue": return await issue(sb, req, c);
      case "rappels":
        if (req.headers.get("Authorization") !== `Bearer ${SERVICE}`) return json({ error: "Réservé au planificateur" }, 401);
        return await rappels(sb);
      default: return json({ error: "Action inconnue" }, 400);
    }
  } catch (e) {
    console.error("[demo-rdv]", e instanceof Error ? e.message : e);
    return json({ error: e instanceof Error ? e.message : "Erreur interne" }, 500);
  }
});
