import { supabase } from './supabase';
import { versWav16k } from './audioRecorder';

export const URL_AGENT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/agent`;

/** En-têtes d'un appel à l'Edge Function `agent` ; lève si la session a expiré. */
export async function entetesAgent(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Session expirée, reconnectez-vous.');
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
  };
}

/** Blob → base64 (par tranches, sans exploser la pile sur les gros fichiers). */
async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/** « audio/webm;codecs=opus » → « webm » (format attendu par l'endpoint STT). */
function formatOf(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes('webm')) return 'webm';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  if (m.includes('wav')) return 'wav';
  return 'webm';
}

/**
 * Transcrit un enregistrement court (2 min au plus) par l'Edge Function `agent`.
 * `vocal` : modèle rapide du mode conversation.
 */
export async function transcrireAudio(blob: Blob, mime: string, opts: { vocal?: boolean; signal?: AbortSignal } = {}): Promise<string> {
  const headers = await entetesAgent();
  const wav = await versWav16k(blob);
  const res = await fetch(URL_AGENT, {
    method: 'POST', headers, signal: opts.signal,
    body: JSON.stringify({
      mode: 'transcribe', audio: await blobToBase64(wav ?? blob), format: wav ? 'wav' : formatOf(mime),
      ...(opts.vocal ? { vocal: true } : {}),
    }),
  });
  const body = await res.json().catch(() => null) as { error?: string; texte?: string } | null;
  if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return String(body?.texte ?? '').trim();
}
