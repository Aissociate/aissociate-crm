/** Messages échangés avec Gemini Live sur le canal « events » (fonctions pures). */

export type EvenementLive =
  | { type: 'appel'; id: string; nom: string; demande: string }
  | { type: 'paroles'; id: string; de: 'utilisateur' | 'modele'; texte: string; final: boolean; debut: boolean }
  | { type: 'reconnexion' }
  | { type: 'fin' }
  | { type: 'erreur'; message: string };

type Brut = Record<string, unknown>;

/** Traduit un message reçu ; null pour tout ce qui ne nous concerne pas (le protocole demande de l'ignorer). */
export function lireEvenement(donnees: unknown): EvenementLive | null {
  let e: Brut;
  try {
    const texte = typeof donnees === 'string' ? donnees : new TextDecoder().decode(donnees as ArrayBuffer);
    e = JSON.parse(texte) as Brut;
  } catch { return null; }
  const type = String(e?.event_type ?? e?.type ?? '');
  if (type === 'function_call') {
    let args = e.arguments;
    if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = {}; } }
    return { type: 'appel', id: String(e.call_id ?? ''), nom: String(e.name ?? ''), demande: String((args as Brut | null)?.demande ?? '').trim() };
  }
  if (type.startsWith('output.transcript.')) {
    if (e.transcription_type === 'interim') return null;
    return {
      type: 'paroles', id: String(e.transcript_id ?? ''), de: e.source === 'user' ? 'utilisateur' : 'modele',
      texte: String(e.text ?? ''), final: type.endsWith('.stop'), debut: type.endsWith('.start'),
    };
  }
  if (type === 'interaction.requires_reconnection') return { type: 'reconnexion' };
  if (type === 'interaction.completed' || type === 'interaction.cancelled') return { type: 'fin' };
  if (type === 'interaction.status_update' && ['completed', 'failed', 'cancelled'].includes(String(e.status))) return { type: 'fin' };
  if (type === 'error') return { type: 'erreur', message: String((e.error as Brut | undefined)?.message ?? 'erreur inconnue') };
  return null;
}

/**
 * Paroles de l'utilisateur depuis la dernière demande. Les fragments d'une même
 * transcription se suivent ; un `.stop` qui reprend tout le texte le remplace.
 */
export class Transcription {
  private morceaux = new Map<string, string>();
  ajouter(id: string, texte: string, final: boolean): string {
    const deja = this.morceaux.get(id) ?? '';
    this.morceaux.set(id, final && texte.trim().startsWith(deja.trim()) ? texte : deja + texte);
    return this.texte();
  }
  texte(): string { return [...this.morceaux.values()].map((t) => t.trim()).filter(Boolean).join(' '); }
  vider(): string { const t = this.texte(); this.morceaux.clear(); return t; }
}

/** Demande confiée à l'agent, suivie des paroles entendues (voir `parolesExactes`, _shared/live.ts). */
export function messagePourAgent(demande: string, paroles: string): string {
  const p = paroles.trim();
  if (!p || p === demande) return demande;
  return `${demande}\n[Paroles transcrites : ${p}]`;
}

/** Résultat renvoyé au modèle vocal. */
export function resultatAppel(id: string, nom: string, reponse: string | null): string {
  return JSON.stringify({
    event_type: 'function_result', call_id: id, name: nom, is_error: reponse === null,
    result: reponse === null ? { erreur: "Recherche interrompue ou impossible. N'invente pas de réponse." } : { reponse },
  });
}
