// Supabase Edge Function — envoi d'e-mails SMTP (CDC 4.7)
// Config : secrets Supabase prioritaires, sinon table `parametres` (cle='smtp').
//   SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM
// Appelants : clé de service, ou utilisateur du CRM actif et approuvé (401/403 sinon).
// Pièces jointes : fichiers de notre stockage seulement (_shared/envoi_autorise.ts).
// Tout message est relu par le contrôleur indépendant (_shared/controle) : 422 et
// { controle } si une erreur est trouvée. Seuls les messages types écrits par le
// code (code de signature, lien d'émargement…) en sont dispensés, avec `modele: true`.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import nodemailer from "npm:nodemailer@6.9.15";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { enTetesCors, reponseJson } from "../_shared/http.ts";
import { controlerAppelant, controlerPieces } from "../_shared/envoi_autorise.ts";
import { type Controle, controlerEnvoi, messageControle } from "../_shared/controle/controle_envoi.ts";

const corsHeaders = enTetesCors();
const json = reponseJson(corsHeaders);

interface EmailPayload {
  to?: string | string[];
  // Copie (CC) : destinataires « pour information », visibles de tous.
  cc?: string | string[];
  // Copie cachée : utilisé pour les envois de masse (newsletter) afin de ne pas
  // exposer les adresses des destinataires entre eux.
  bcc?: string | string[];
  subject: string;
  html?: string;
  text?: string;
  // Pièces jointes issues de l'espace documentaire : { nom de fichier, URL
  // publique ou signée du stockage }. Contrôlées par controlerPieces.
  attachments?: unknown;
  /** Texte fixe écrit par le code, sans rédaction IA ni humaine : pas de relecture. */
  modele?: boolean;
  /** « ia » : une affirmation sans source bloque. Défaut : ia pour un serveur, utilisateur sinon. */
  origine?: "ia" | "utilisateur";
  /** Ce que l'utilisateur a demandé à l'IA (référence du contrôleur). */
  demande?: string;
  contact_id?: string | null;
  /** L'utilisateur a lu les remarques et envoie quand même (jamais pour un lien mort). */
  forcer?: boolean;
  /** Contrôle sans envoi (message WhatsApp). */
  verifier_seulement?: boolean;
}

interface SmtpConfig {
  host?: string; port?: number; user?: string; pass?: string; from?: string; secure?: boolean;
}

// Secrets Supabase d'abord, puis table parametres (cle='smtp') en repli.
// Port 465 → SSL/TLS (secure=true) ; port 587 → STARTTLS (secure=false).
async function loadSmtp(sb: SupabaseClient): Promise<SmtpConfig> {
  const env = {
    host: Deno.env.get("SMTP_HOST"),
    port: Number(Deno.env.get("SMTP_PORT") ?? "0") || undefined,
    user: Deno.env.get("SMTP_USERNAME"),
    pass: Deno.env.get("SMTP_PASSWORD"),
    from: Deno.env.get("SMTP_FROM"),
  };
  if (env.host && env.user && env.pass) {
    const port = env.port ?? 587;
    return { ...env, from: env.from ?? env.user, port, secure: port === 465 };
  }
  const { data } = await sb.from("parametres").select("valeur").eq("cle", "smtp").maybeSingle();
  const c = (data?.valeur ?? {}) as Record<string, unknown>;
  const port = Number(c.port) || 587;
  // secure déduit du port : 465 = SSL, tout autre = STARTTLS
  const secure = port === 465;
  return {
    host: c.host as string,
    user: c.user as string,
    pass: c.password as string,
    from: (c.from as string) ?? (c.user as string),
    port,
    secure,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    const baseApi = Deno.env.get("SUPABASE_URL")!;
    const cleService = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(baseApi, cleService);
    let userId: string | null = null;
    const acces = await controlerAppelant(req.headers.get("Authorization"), {
      cleService,
      utilisateur: async (jeton) => (userId = (await sb.auth.getUser(jeton)).data.user?.id ?? null),
      profil: async (id) => {
        const { data, error } = await sb.from("profiles").select("role, is_admin, actif, approved").eq("id", id).maybeSingle();
        if (error) throw new Error(`Lecture du profil : ${error.message}`);
        return data;
      },
    });
    if (!acces.ok) return json({ error: acces.erreur }, acces.statut);

    const charge = (await req.json()) as EmailPayload;
    const { to, cc, bcc, subject, html, text, attachments } = charge;
    const toList = (Array.isArray(to) ? to : to ? [to] : []).filter(Boolean);
    const ccList = (Array.isArray(cc) ? cc : cc ? [cc] : []).filter(Boolean);
    const bccList = (Array.isArray(bcc) ? bcc : bcc ? [bcc] : []).filter(Boolean);
    if ((!toList.length && !bccList.length) || !subject) {
      return json({ error: 'Champs "to" (ou "bcc") et "subject" requis' }, 400);
    }

    // Un objet { path } dans html ou text ferait lire un fichier ou une URL à nodemailer.
    if ([html, text].some((v) => v !== undefined && v !== null && typeof v !== "string")) {
      return json({ error: 'Champs "html" et "text" : texte attendu' }, 400);
    }
    // Nodemailer récupère chaque pièce jointe depuis son URL (path).
    const jointes = controlerPieces(attachments, { baseApi, service: acces.appelant === "service" });
    if (!jointes.ok) return json({ error: jointes.erreur }, 400);

    let alertes: Controle | undefined;
    if (charge.modele !== true || charge.verifier_seulement) {
      const service = acces.appelant === "service";
      const controle = await controlerEnvoi(sb, {
        canal: charge.verifier_seulement ? "whatsapp" : "email",
        origine: charge.origine === "ia" || charge.origine === "utilisateur" ? charge.origine : service ? "ia" : "utilisateur",
        destinataires: charge.verifier_seulement ? [] : [...toList, ...ccList, ...bccList], contactId: charge.contact_id ?? null,
        sujet: subject, texte: text, html, pieces: jointes.pieces.map((p) => p.filename),
        demande: typeof charge.demande === "string" ? charge.demande : undefined,
        // Passer outre est une décision humaine : jamais une fonction serveur.
      }, { forcer: charge.forcer === true && !service, userId });
      if (!controle.ok) return json({ error: messageControle(controle), controle }, 422);
      if (charge.verifier_seulement) return json({ ok: true, controle });
      // Remarques non bloquantes : le message part, l'écran les affiche.
      if (controle.problemes.length) alertes = controle;
    }

    const cfg = await loadSmtp(sb);
    if (!cfg.host || !cfg.user || !cfg.pass || !cfg.from) {
      return json({ error: "Configuration SMTP incomplète (secrets Supabase ou Paramètres)" }, 500);
    }

    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port ?? 587,
      secure: cfg.secure ?? false,
      auth: { user: cfg.user, pass: cfg.pass },
    });

    // Envoi de masse en BCC : le « to » est l'expéditeur lui-même (mail valide
    // sans dévoiler la liste), les destinataires réels passent en bcc.
    const toField = (toList.length ? toList : [cfg.from!]).join(", ");
    const info = await transporter.sendMail({
      from: cfg.from,
      to: toField,
      cc: ccList.length ? ccList.join(", ") : undefined,
      bcc: bccList.length ? bccList.join(", ") : undefined,
      subject,
      text: text ?? "",
      html: html ?? text ?? "",
      attachments: jointes.pieces,
      disableFileAccess: true,
    });

    return json({ ok: true, messageId: info.messageId, sent: toList.length + ccList.length + bccList.length, ...(alertes ? { controle: alertes } : {}) });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

