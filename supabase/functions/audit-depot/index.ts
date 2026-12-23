// Fonction serveur PUBLIQUE : dépôt sécurisé des pièces d'un audit blanc par le client.
//
// Accès en deux temps : un lien personnel (jeton de 256 bits, gardé seulement sous forme
// d'empreinte) puis un code à 6 chiffres envoyé à l'adresse invitée, qui ouvre une session
// de 8 heures. Un lien expiré ou révoqué, ou un audit validé, ferme aussitôt tout accès.
// Le client ne voit que les pièces attendues et SES dépôts : ni avis, ni pièces d'autrui.
//
//   etat     {jeton}                       → adresse masquée
//   code     {jeton}                       → envoie le code
//   entrer   {jeton, code}                 → { session }
//   liste    {jeton, session}              → pièces attendues et déposées
//   deposer  (multipart : indicateur, fichier ; jeton et session dans les en-têtes
//             x-depot-jeton et x-depot-session, contrôlés AVANT de lire le fichier)
//   retirer  {jeton, session, preuveId}    → tant que l'évaluation n'a pas commencé
//   sortir   {jeton, session}
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { ENTETES_ACCEPTES, enTetesCors, reponseJson } from "../_shared/http.ts";
import { construireGrille, lireCadrage } from "../_shared/qualiopi_referentiel.ts";
import { TAILLE_MAX } from "../_shared/audit/fichiers.ts";
import { chargerAudit, enregistrerPiece, envoyerEmail, htmlSur, journaliser, lireCorps, nouveauJeton, sha256, supprimerPiece, type AuditCourant } from "../_shared/audit/pieces.ts";
import { enFond, traiter } from "../_shared/audit/travaux.ts";

const corsHeaders = enTetesCors("POST, OPTIONS", `${ENTETES_ACCEPTES}, X-Depot-Jeton, X-Depot-Session`);
const json = reponseJson(corsHeaders);

const CODE_MIN = 15, CODES_PAR_JOUR = 10, ATTENTE_CODE_S = 60, TENTATIVES_MAX = 5, SESSION_H = 8;

type Depot = {
  id: string; audit_id: string; nom: string; email: string; expire_le: string; revoque_le: string | null;
  code_hash: string | null; code_envoye_le: string | null; code_expire_le: string | null; tentatives: number; codes_jour: string | null; codes_nombre: number;
};

const LIEN_FERME = { code: "lien", error: "Ce lien n'est plus valable. Demandez-en un nouveau à Aissociate." };
const masquer = (email: string) => email.replace(/^(.)[^@]*(@.*)$/, "$1•••$2");

/** Dépôt ouvert correspondant au jeton. Inconnu, expiré, révoqué ou audit validé : même réponse. */
async function depotOuvert(sb: SupabaseClient, jeton: unknown): Promise<{ depot: Depot; audit: AuditCourant } | null> {
  if (typeof jeton !== "string" || !/^[\w-]{43}$/.test(jeton)) return null;
  const { data } = await sb.from("audit_depots").select("*").eq("jeton_hash", await sha256(jeton)).maybeSingle();
  const depot = data as Depot | null;
  if (!depot || depot.revoque_le || Date.parse(depot.expire_le) <= Date.now()) return null;
  const audit = await chargerAudit(sb, depot.audit_id);
  return audit && audit.etat !== "valide" ? { depot, audit } : null;
}

async function sessionValide(sb: SupabaseClient, depotId: string, session: unknown): Promise<boolean> {
  if (typeof session !== "string" || !/^[\w-]{43}$/.test(session)) return false;
  const { data } = await sb.from("audit_depot_sessions").select("id").eq("depot_id", depotId)
    .eq("session_hash", await sha256(session)).gt("expire_le", new Date().toISOString()).maybeSingle();
  return Boolean(data);
}

/** Prévient la direction, une fois par heure et par personne qui dépose. */
async function prevenir(sb: SupabaseClient, audit: AuditCourant, depot: Depot): Promise<void> {
  let ids = [...new Set([audit.responsable_id, audit.created_by].filter((x): x is string => Boolean(x)))];
  if (!ids.length) {
    const { data } = await sb.from("profiles").select("id, role, is_admin, actif, approved");
    ids = (data ?? []).filter((p) => p.actif !== false && p.approved !== false && (p.is_admin || p.role === "admin" || p.role === "directeur_commercial")).map((p) => p.id);
  }
  for (const user_id of ids) {
    const { error } = await sb.from("notifications").insert({
      user_id, type: "audit", titre: "Nouvelles pièces d'audit", corps: `${depot.nom} (${audit.audit_organismes.nom}) dépose des pièces.`,
      lien: `/audit-blanc?audit=${audit.id}`, dedupe_key: `audit-depot-${depot.id}-${new Date().toISOString().slice(0, 13)}`,
    });
    if (error && error.code !== "23505") console.error("[audit] notification :", error.message);
  }
}

async function liste(sb: SupabaseClient, audit: AuditCourant, depot: Depot) {
  const { data, error } = await sb.from("audit_preuves").select("id, depot_id, nom, taille, indicateurs, a_remplacer, created_at").eq("audit_id", audit.id).order("created_at");
  if (error) throw new Error(error.message);
  const toutes = data ?? [];
  return {
    organisme: audit.audit_organismes.nom, nom: depot.nom, expire_le: depot.expire_le, retrait_possible: !audit.evaluation_commencee_le,
    demandes: construireGrille(lireCadrage(audit.cadrage)).filter((l) => l.applicable).map((l) => ({
      numero: l.indicateur.numero, critere: l.indicateur.critere, intitule: l.indicateur.intitule, preuves: l.indicateur.preuves,
      // Reçu par n'importe qui : évite de redemander une pièce, sans dire laquelle ni par qui.
      recu: toutes.some((p) => p.indicateurs.includes(l.indicateur.numero) && !p.a_remplacer),
    })),
    pieces: toutes.filter((p) => p.depot_id === depot.id).map(({ id, nom, taille, indicateurs, a_remplacer, created_at }) => ({ id, nom, taille, indicateurs, a_remplacer, created_at })),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || undefined;
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const envoi = (req.headers.get("content-type") ?? "").startsWith("multipart/form-data");
    const FIN_SESSION = { code: "session", error: "Votre session est terminée. Demandez un nouveau code." };
    let corps: Record<string, unknown> | null = envoi ? { jeton: req.headers.get("x-depot-jeton"), session: req.headers.get("x-depot-session") } : await lireCorps(req);
    if (!corps) return json({ error: "Demande trop volumineuse." }, 413);

    const acces = await depotOuvert(sb, corps.jeton);
    if (!acces) return json(LIEN_FERME, 404);
    if (envoi) {
      if (!(await sessionValide(sb, acces.depot.id, corps.session))) return json(FIN_SESSION, 401);
      const recu = await lireCorps(req);
      if (!recu) return json({ error: "Fichier trop volumineux (15 Mo au plus)." }, 413);
      corps = { ...recu, jeton: corps.jeton, session: corps.session };
    }
    const { depot, audit } = acces;

    if (corps.action === "etat") return json({ email: masquer(depot.email) });

    if (corps.action === "code") {
      const jour = new Date().toISOString().slice(0, 10), nombre = depot.codes_jour === jour ? depot.codes_nombre : 0;
      if (depot.code_envoye_le && Date.now() - Date.parse(depot.code_envoye_le) < ATTENTE_CODE_S * 1000) return json({ error: "Un code vient de partir. Attendez une minute avant d'en demander un autre." }, 429);
      if (nombre >= CODES_PAR_JOUR) return json({ error: "Trop de codes demandés aujourd'hui. Réessayez demain." }, 429);
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
      let maj = sb.from("audit_depots").update({
        code_hash: await sha256(`${corps.jeton}:${code}`), code_envoye_le: new Date().toISOString(), code_expire_le: new Date(Date.now() + CODE_MIN * 60_000).toISOString(),
        tentatives: 0, codes_jour: jour, codes_nombre: nombre + 1,
      }).eq("id", depot.id);
      // Deux demandes simultanées : une seule passe, sinon la limite serait contournable.
      maj = depot.code_envoye_le ? maj.eq("code_envoye_le", depot.code_envoye_le) : maj.is("code_envoye_le", null);
      const { data, error } = await maj.select("id");
      if (error) throw new Error(error.message);
      if (!data?.length) return json({ error: "Un code vient de partir. Consultez vos e-mails." }, 429);
      const envoye = await envoyerEmail(depot.email, "Votre code d'accès au dépôt de pièces", `
        <p>Bonjour ${htmlSur(depot.nom)},</p>
        <p>Voici votre code pour ouvrir le dépôt de pièces de votre audit blanc :</p>
        <p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:20px 0">${code}</p>
        <p>Il est valable ${CODE_MIN} minutes. Ne le transmettez à personne.</p>
        <p style="color:#64748b;font-size:13px">Vous n'avez rien demandé ? Ignorez ce message : sans ce code, le dépôt reste fermé.</p>
        <p>L'équipe Aissociate</p>`);
      return envoye ? json({ ok: true, email: masquer(depot.email), minutes: CODE_MIN }) : json({ error: "Le code n'a pas pu être envoyé. Réessayez dans une minute." }, 502);
    }

    if (corps.action === "entrer") {
      const code = String(corps.code ?? "").trim();
      if (!/^\d{6}$/.test(code)) return json({ error: "Le code compte 6 chiffres." }, 400);
      if (!depot.code_hash || !depot.code_expire_le || Date.parse(depot.code_expire_le) <= Date.now()) return json({ error: "Ce code a expiré. Demandez-en un nouveau." }, 410);
      if (depot.tentatives >= TENTATIVES_MAX) return json({ error: "Trop d'essais. Demandez un nouveau code." }, 429);
      // L'essai est compté AVANT la comparaison, et une seule fois : des essais en rafale ne contournent pas la limite.
      const { data: compte } = await sb.from("audit_depots").update({ tentatives: depot.tentatives + 1 }).eq("id", depot.id)
        .eq("tentatives", depot.tentatives).eq("code_hash", depot.code_hash).select("id");
      if (!compte?.length) return json({ error: "Un autre essai est en cours. Recommencez." }, 409);
      const recu = await sha256(`${corps.jeton}:${code}`);
      const { data: consomme } = recu === depot.code_hash
        ? await sb.from("audit_depots").update({ code_hash: null, code_expire_le: null, dernier_acces_le: new Date().toISOString() }).eq("id", depot.id).eq("code_hash", recu).select("id")
        : { data: null };
      if (!consomme?.length) {
        await journaliser(sb, { audit_id: audit.id, depot_id: depot.id, action: "code_refuse", ip });
        const reste = TENTATIVES_MAX - depot.tentatives - 1;
        return json({ error: reste > 0 ? `Code incorrect. Il vous reste ${reste} essai${reste > 1 ? "s" : ""}.` : "Code incorrect. Demandez un nouveau code." }, 400);
      }
      const session = nouveauJeton();
      const { error } = await sb.from("audit_depot_sessions").insert({ depot_id: depot.id, session_hash: await sha256(session), expire_le: new Date(Date.now() + SESSION_H * 3_600_000).toISOString() });
      if (error) throw new Error(error.message);
      await journaliser(sb, { audit_id: audit.id, depot_id: depot.id, action: "connexion", ip });
      return json({ session, ...(await liste(sb, audit, depot)) });
    }

    // ── Au-delà, une session ouverte par le code est exigée ──
    if (!(await sessionValide(sb, depot.id, corps.session))) return json(FIN_SESSION, 401);

    if (corps.action === "liste") return json(await liste(sb, audit, depot));

    if (corps.action === "deposer") {
      const f = corps.fichier;
      if (!(f instanceof File)) return json({ error: "Aucun fichier reçu." }, 400);
      if (f.size > TAILLE_MAX) return json({ error: `« ${f.name} » dépasse 15 Mo.` }, 413);
      const n = Number(corps.indicateur);
      const attendu = construireGrille(lireCadrage(audit.cadrage)).some((l) => l.applicable && l.indicateur.numero === n);
      const r = await enregistrerPiece(sb, audit, { octets: new Uint8Array(await f.arrayBuffer()), nom: f.name, indicateurs: attendu ? [n] : [], origine: "client", depot_id: depot.id, ip });
      if ("erreur" in r) return json({ error: r.erreur }, 400);
      enFond(Promise.all([prevenir(sb, audit, depot), traiter(sb, audit.id)]));
      return json({ ok: true });
    }

    if (corps.action === "retirer") {
      if (audit.evaluation_commencee_le) return json({ error: "L'évaluation a commencé : demandez à Aissociate de retirer cette pièce." }, 409);
      const { data: p } = await sb.from("audit_preuves").select("id, audit_id, nom, chemin, indicateurs").eq("id", String(corps.preuveId ?? "")).eq("depot_id", depot.id).eq("audit_id", audit.id).maybeSingle();
      if (!p) return json({ error: "Pièce introuvable." }, 404);
      await supprimerPiece(sb, p, { depot_id: depot.id, ip });
      return json(await liste(sb, audit, depot));
    }

    if (corps.action === "sortir") {
      await sb.from("audit_depot_sessions").delete().eq("depot_id", depot.id).eq("session_hash", await sha256(String(corps.session)));
      return json({ ok: true });
    }
    return json({ error: "Action inconnue." }, 400);
  } catch (e) {
    // Le détail reste dans les journaux : cette page est publique.
    console.error("[audit-depot]", e instanceof Error ? e.message : e);
    return json({ error: "Le service est momentanément indisponible. Réessayez dans un instant." }, 500);
  }
});
