// Supabase Edge Function — traitement d'une conversation enregistrée depuis la
// page mobile (/mobile).
//
// L'audio a déjà été téléversé segment par segment dans le bucket privé
// « conversations » par le téléphone. Ici, côté serveur :
//   1. chaque segment est transcrit (voir _shared/stt.ts : Gemini avec le nom
//      de l'interlocuteur et le catalogue en vocabulaire, repli sur un modèle
//      de transcription classique) ;
//   2. la transcription complète est analysée par le modèle de chat pour en
//      tirer un compte-rendu structuré (résumé, besoin, formation envisagée,
//      financement, prochaine action…) ;
//   3. le compte-rendu est déposé sur la fiche contact (action « appel »
//      réalisée). Rien d'autre n'est écrit : les suites (relance, champs de
//      qualification, devis…) sont PROPOSÉES par l'assistant IA (outil
//      `lire_conversation_enregistree` de l'agent) et attendent validation.
//
// Visios (source « visio ») : même circuit. Rattachée à un contact, c'est un
// rendez-vous ou une démonstration ; rattachée à une session, c'est une séance
// de formation — le compte-rendu suit alors un autre plan et il est déposé sur
// la fiche de CHAQUE participant de la session.
//
//   action 'traiter' → { conversation_id }
//   action 'relancer' → même chose, en repartant d'une conversation en erreur
//
// Deux découpages pour tenir les limites de temps : la transcription se fait
// segment par segment (le point de terminaison STT coupe au-delà d'une minute),
// et l'ensemble tourne en TÂCHE DE FOND — la fonction répond immédiatement, le
// téléphone suit l'avancement en relisant la ligne `conversations`.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { transcrire } from "../_shared/stt.ts";
import { partiesLocales } from "../_shared/heure_locale.ts";
import { enTetesCors, reponseJson } from "../_shared/http.ts";

const corsHeaders = enTetesCors();
const json = reponseJson(corsHeaders);

const PROMPT_ANALYSE = `Tu es l'assistant d'un organisme de formation. On te donne la transcription d'un entretien (téléphone, présentiel, ou visio de rendez-vous ou de démonstration) entre un conseiller et un prospect ou un stagiaire.

Rédige un compte-rendu factuel, en français, à partir de la SEULE transcription. N'invente rien : si une information n'a pas été dite, laisse le champ vide.

Réponds UNIQUEMENT par un objet JSON valide, sans texte autour, avec ces clés :
{
  "resume": "5 à 10 lignes : contexte, ce qui a été dit, ce qui a été décidé",
  "points_cles": ["3 à 6 puces courtes"],
  "besoin_resume": "le besoin exprimé, une phrase (vide si non abordé)",
  "formation_envisagee": "intitulé évoqué (vide si non abordé)",
  "financement_envisage": "CPF, OPCO, France Travail, autofinancement… (vide si non abordé)",
  "interet": "chaud | tiede | froid | (vide si indéterminable)",
  "objections": ["objections ou freins exprimés"],
  "engagements": ["ce que le conseiller s'est engagé à faire"],
  "prochaine_action": { "description": "action de relance concrète", "delai_jours": 0 }
}

"delai_jours" : 0 si la relance est à faire au prochain créneau ouvrable, sinon le nombre de jours convenu.`;

// Séance de formation en visio : mêmes clés JSON (le reste du CRM les lit), autre contenu.
const PROMPT_SEANCE = `Tu es l'assistant d'un organisme de formation. On te donne la transcription d'une séance de formation à distance (visio) entre un formateur et des stagiaires.

Rédige un compte-rendu factuel de la séance, en français, à partir de la SEULE transcription. N'invente rien : si une information n'a pas été dite, laisse le champ vide. Ne porte aucun jugement sur les personnes.

Réponds UNIQUEMENT par un objet JSON valide, sans texte autour, avec ces clés :
{
  "resume": "5 à 10 lignes : thèmes traités, déroulé de la séance, exercices réalisés",
  "points_cles": ["3 à 8 puces courtes : notions abordées, cas pratiques, outils utilisés"],
  "besoin_resume": "attentes ou besoins exprimés par les stagiaires, une phrase (vide si aucun)",
  "formation_envisagee": "autre formation ou approfondissement demandé (vide si non abordé)",
  "financement_envisage": "",
  "interet": "",
  "objections": ["questions restées sans réponse, difficultés rencontrées par les stagiaires"],
  "engagements": ["ce que le formateur ou l'organisme s'est engagé à faire ou à envoyer"],
  "prochaine_action": { "description": "suite concrète à donner (support à envoyer, point à reprendre…), vide si aucune", "delai_jours": 0 }
}`;

/** Date et heure à La Réunion (le serveur est en UTC). */
function nowParts(): { date: string; heure: string } {
  const { date, heure } = partiesLocales();
  return { date, heure };
}

function base64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000; // par tranches, sinon String.fromCharCode explose sur les gros fichiers
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/** « audio/webm;codecs=opus » → « webm » (format attendu par l'endpoint STT). */
function formatOf(mime: string | undefined, path: string): string {
  const m = (mime ?? "").toLowerCase();
  if (m.includes("webm")) return "webm";
  if (m.includes("ogg") || m.includes("opus")) return "ogg";
  if (m.includes("aac")) return "aac";
  if (m.includes("flac")) return "flac";
  if (m.includes("mp4") || m.includes("m4a")) return "m4a";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("wav")) return "wav";
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return ext === "opus" ? "ogg" : (ext || "webm");
}

/** Extrait le premier objet JSON d'une réponse de modèle (au cas où il bavarde). */
function parseJson(txt: string): Record<string, unknown> {
  const cleaned = txt.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(cleaned); } catch { /* on tente l'extraction */ }
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { /* ignore */ }
  }
  return {};
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : [];

// Prolonge l'exécution après l'envoi de la réponse (tâche de fond Supabase).
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;
function enTacheDeFond(travail: Promise<unknown>): void {
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(travail);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
  const sb = createClient(SUPABASE_URL, SERVICE);

  let conversationId = "";
  try {
    const { action, conversation_id } = await req.json();
    conversationId = String(conversation_id ?? "");
    if (action !== "traiter" && action !== "relancer") return json({ error: "Action inconnue" }, 400);
    if (!conversationId) return json({ error: "Conversation manquante" }, 400);

    // 1) Authentifier l'appelant (le conseiller sur son téléphone).
    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: userData } = await userClient.auth.getUser();
    const user = userData?.user;
    if (!user) return json({ error: "Non authentifié" }, 401);

    // 2) Charger la conversation et vérifier que l'appelant y a droit.
    const { data: conv } = await sb.from("conversations").select("*").eq("id", conversationId).maybeSingle();
    if (!conv) return json({ error: "Conversation introuvable" }, 404);

    const { data: profile } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
    const isDirection = profile?.role === "admin" || profile?.role === "directeur_commercial";
    if (!isDirection && conv.auteur_id !== user.id) return json({ error: "Accès refusé" }, 403);

    const segments = (Array.isArray(conv.segments) ? conv.segments : []) as
      { index?: number; path?: string; mime?: string }[];
    if (!segments.length) return json({ error: "Aucun audio à transcrire" }, 400);
    if (conv.statut === "traitement") return json({ error: "Traitement déjà en cours" }, 409);

    // 3) Clé et modèles (Paramètres > IA, comme l'assistant interne).
    const { data: aiRow } = await sb.from("parametres").select("valeur").eq("cle", "ai").maybeSingle();
    const ai = (aiRow?.valeur ?? {}) as Record<string, string>;
    const apiKey = (Deno.env.get("OPENROUTER_API_KEY") || ai.openrouter_key || "").trim();
    if (!apiKey) return json({ error: "Clé OpenRouter absente (Paramètres > IA)" }, 400);
    const modelChat = ai.model || "anthropic/claude-opus-4.8";

    await sb.from("conversations").update({ statut: "traitement", erreur: null }).eq("id", conversationId);

    // À partir d'ici, tout se passe en tâche de fond : une heure d'entretien
    // dépasserait le temps imparti à une requête. Le téléphone suit l'état en
    // relisant la ligne (statut, resume, transcription, erreur).
    const travail = async (): Promise<void> => {
      // 4) Transcrire chaque segment. Un segment illisible ne perd pas les autres.
      const ordered = [...segments].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      // Vocabulaire : l'interlocuteur et le catalogue, pour l'orthographe des noms.
      const [{ data: contact }, { data: formations }] = await Promise.all([
        conv.contact_id
          ? sb.from("contacts").select("nom, prenom").eq("id", conv.contact_id).maybeSingle()
          : Promise.resolve({ data: null }),
        sb.from("formations").select("intitule").eq("actif", true).limit(60),
      ]);
      // Visio de session : ses participants (noms pour l'orthographe, fiches pour le compte-rendu).
      const { data: participants } = conv.session_id
        ? await sb.from("session_participants").select("contact_id, nom, prenom, statut").eq("session_id", conv.session_id)
        : { data: null };
      const inscrits = (participants ?? []).filter((p) => p.statut !== "annule");
      const vocabulaire = [
        contact ? `${contact.prenom ?? ""} ${contact.nom ?? ""}`.trim() : "", str(conv.titre),
        ...inscrits.map((p) => `${p.prenom ?? ""} ${p.nom ?? ""}`.trim()),
        ...(formations ?? []).map((f) => str(f.intitule)),
      ];
      const seance = Boolean(conv.session_id);
      const visio = conv.source === "visio";
      const morceaux: string[] = [];
      const echecs: number[] = [];

      for (const seg of ordered) {
        if (!seg.path) continue;
        const { data: blob, error: dlErr } = await sb.storage.from("conversations").download(seg.path);
        if (dlErr || !blob) { echecs.push(seg.index ?? 0); continue; }
        const bytes = new Uint8Array(await blob.arrayBuffer());

        const r = await transcrire({
          apiKey, audio: base64(bytes), format: formatOf(seg.mime, seg.path), mode: "entretien",
          modele: ai.model_stt, vocabulaire, titre: "CRM Formation AIssociate",
        });
        if (!r.ok) { echecs.push(seg.index ?? 0); continue; }
        const texte = r.texte;
        if (texte) morceaux.push(texte);
      }

      const transcription = morceaux.join("\n\n").trim();
      if (!transcription) {
        await sb.from("conversations").update({
          statut: "erreur", erreur: "Transcription vide : audio inaudible ou service indisponible.",
        }).eq("id", conversationId);
        return;
      }

      // 5) Compte-rendu structuré.
      const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://aissociate.crm",
          "X-Title": "CRM Formation AIssociate",
        },
        body: JSON.stringify({
          model: modelChat,
          temperature: 0.2,
          messages: [
            { role: "system", content: seance ? PROMPT_SEANCE : PROMPT_ANALYSE },
            // Une journée de formation dépasse de loin un entretien : on laisse passer davantage de texte.
            { role: "user", content: `${seance ? `Séance : ${str(conv.titre)}\nDate` : "Date de l'entretien"} : ${conv.demarree_at}\n\n=== TRANSCRIPTION ===\n${transcription.slice(0, seance ? 240000 : 60000)}` },
          ],
        }),
      });
      if (!resp.ok) {
        // La transcription est acquise : on la conserve même si l'analyse échoue.
        await sb.from("conversations").update({
          transcription, statut: "erreur", erreur: `Analyse indisponible (OpenRouter ${resp.status}).`,
        }).eq("id", conversationId);
        return;
      }
      const data = await resp.json();
      const brut = parseJson(str(data?.choices?.[0]?.message?.content));

      const analyse = {
        resume: str(brut.resume),
        points_cles: list(brut.points_cles),
        besoin_resume: str(brut.besoin_resume),
        formation_envisagee: str(brut.formation_envisagee),
        financement_envisage: str(brut.financement_envisage),
        interet: str(brut.interet),
        objections: list(brut.objections),
        engagements: list(brut.engagements),
        prochaine_action: {
          description: str((brut.prochaine_action as Record<string, unknown>)?.description),
          delai_jours: Number((brut.prochaine_action as Record<string, unknown>)?.delai_jours ?? 0) || 0,
        },
      };

      // 6) Compte-rendu sur la fiche — celle du contact, et pour une visio de
      //    session celle de chaque participant relié à un contact.
      let actionId: string | null = null;
      const fiches = [...new Set([conv.contact_id, ...inscrits.map((p) => p.contact_id)].filter(Boolean) as string[])];
      const minutes = conv.duree_secondes ? ` (${Math.round(conv.duree_secondes / 60)} min)` : "";
      const intitule = seance ? `Séance de formation en visio « ${str(conv.titre)} »${minutes}`
        : visio ? `Visio enregistrée${minutes}` : `Conversation enregistrée${minutes}`;
      if (fiches.length) {
        const { date, heure } = nowParts();
        const corps = [
          analyse.resume,
          analyse.points_cles.length ? analyse.points_cles.map((p) => `• ${p}`).join("\n") : "",
          analyse.engagements.length ? `À faire : ${analyse.engagements.join(" ; ")}` : "",
        ].filter(Boolean).join("\n\n");

        const { data: actes } = await sb.from("contact_actions").insert(fiches.map((contactId) => ({
          contact_id: contactId,
          date_action: date,
          heure_action: heure,
          type: visio ? "rdv" : "appel",
          description: `${intitule} — compte-rendu IA\n\n${corps}`.slice(0, 6000),
          faite: true,
          auteur_id: conv.auteur_id,
        }))).select("id, contact_id");
        actionId = (actes ?? []).find((a) => a.contact_id === (conv.contact_id ?? fiches[0]))?.id ?? actes?.[0]?.id ?? null;
      }

      await sb.from("conversations").update({
        statut: "traitee",
        transcription,
        resume: analyse.resume,
        compte_rendu: analyse,
        action_id: actionId,
        erreur: echecs.length ? `Segment(s) ${echecs.join(", ")} illisible(s) — transcription partielle.` : null,
      }).eq("id", conversationId);
    };

    enTacheDeFond(travail().catch(async (err) => {
      await sb.from("conversations").update({
        statut: "erreur", erreur: String(err instanceof Error ? err.message : err).slice(0, 500),
      }).eq("id", conversationId);
    }));

    return json({ ok: true, statut: "traitement" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (conversationId) {
      await sb.from("conversations").update({ statut: "erreur", erreur: msg.slice(0, 500) }).eq("id", conversationId);
    }
    return json({ error: msg }, 500);
  }
});
