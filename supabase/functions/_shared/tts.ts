// Synthèse vocale de l'assistant (mode vocal), via OpenRouter /audio/speech.
//
// Défaut : Voxtral Mini TTS 3.1 (Mistral) — voix française native, traitement
// sans conservation des données (« zdr »). Repli : Eleven v4 Turbo. Si les deux
// échouent, le navigateur lit la réponse avec sa propre voix.
// Réglages (Paramètres > IA) : `ai.model_tts`, `ai.voix_tts`.
//
// ⚠ En-têtes sortants : ASCII uniquement (cf. stt.ts).

export const MODELE_TTS_DEFAUT = "mistralai/voxtral-mini-tts-3-1";
export const MODELE_TTS_SECOURS = "elevenlabs/eleven-v4-turbo";
/** Longueur maximale d'un passage : le navigateur découpe la réponse par phrases. */
export const TEXTE_TTS_MAX = 1200;

/** Une voix française (ou multilingue) par famille : un nom de voix ne vaut que pour son modèle. */
const VOIX: [RegExp, string][] = [
  [/voxtral/i, "fr_marie_neutral"],
  [/^elevenlabs\//i, "sarah"],
  [/^google\/gemini/i, "Kore"],
  [/mai-voice-2\.1-flash/i, "fr-FR-Soleil:MAI-Voice-2.1-Flash"],
];

export type DemandeTts = { apiKey: string; texte: string; modele?: string | null; voix?: string | null; signal?: AbortSignal };

async function appeler(d: DemandeTts, modele: string, voix: string | undefined): Promise<Response> {
  return await fetch("https://openrouter.ai/api/v1/audio/speech", {
    method: "POST", signal: d.signal,
    headers: {
      "Authorization": `Bearer ${d.apiKey}`, "Content-Type": "application/json",
      "HTTP-Referer": "https://aissociate.crm", "X-Title": "CRM AIssociate Agent",
    },
    body: JSON.stringify({
      model: modele, input: d.texte, ...(voix ? { voice: voix } : {}),
      // Les voix Gemini ne sortent pas de MP3.
      response_format: /^google\/gemini/i.test(modele) ? "wav" : "mp3",
      provider: { data_collection: "deny" },
    }),
  });
}

/** Flux audio de la phrase, ou l'erreur du dernier modèle essayé. */
export async function synthetiser(d: DemandeTts): Promise<{ ok: true; reponse: Response; modele: string } | { ok: false; erreur: string }> {
  const choisi = (d.modele ?? "").trim() || MODELE_TTS_DEFAUT;
  let erreur = "";
  for (const modele of [...new Set([choisi, MODELE_TTS_SECOURS])]) {
    const defaut = VOIX.find(([re]) => re.test(modele))?.[1];
    // La voix réglée ne concerne que le modèle réglé, jamais le repli.
    const voix = (modele === choisi && (d.voix ?? "").trim()) || defaut;
    try {
      const reponse = await appeler(d, modele, voix);
      if (reponse.ok && reponse.body) return { ok: true, reponse, modele };
      erreur = `Synthèse vocale indisponible (${modele}, OpenRouter ${reponse.status}).`;
      await reponse.body?.cancel();
    } catch (e) {
      if (d.signal?.aborted) return { ok: false, erreur: "Lecture interrompue." };
      erreur = `Synthèse vocale indisponible (${modele}) : ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return { ok: false, erreur };
}
