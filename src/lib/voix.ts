/**
 * Mode vocal de l'assistant : fonctions pures (texte à lire, détection de la
 * parole). Le moteur qui les emploie est dans moteurVocal.ts.
 */

/** Retire d'une réponse ce qui n'a pas de sens à l'oreille : liens, balisage, symboles. */
export function texteParle(texte: string): string {
  return texte
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'le lien affiché')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22,}\b/gi, '')
    .replace(/[*_`#>|]+/g, ' ')
    .replace(/^\s*[-•–]\s+/gm, '')
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ +([,.])/g, '$1')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/**
 * Découpe une réponse en passages à lire, sans couper une phrase quand c'est
 * possible. Le premier passage est court : la voix démarre plus vite.
 */
export function decouperPourVoix(texte: string, premier = 120, suivants = 320): string[] {
  const phrases = texteParle(texte).split('\n')
    .flatMap((l) => l.split(/(?<=[.!?…])\s+(?=[\p{Lu}«\d])/u))
    .map((p) => p.trim()).filter(Boolean)
    .flatMap((p) => (p.length > 900 ? p.match(/.{1,900}(?:\s|$)/g) ?? [p] : [p]).map((x) => x.trim()));
  const passages: string[] = [];
  let courant = '';
  for (const p of phrases) {
    const max = passages.length === 0 ? premier : suivants;
    if (courant && courant.length + p.length + 1 > max) { passages.push(courant); courant = p; }
    else courant = courant ? `${courant} ${p}` : p;
  }
  if (courant) passages.push(courant);
  return passages;
}

/** Volume moyen (0 à 1) d'un bloc d'échantillons. */
export function volume(echantillons: Float32Array): number {
  let s = 0;
  for (let i = 0; i < echantillons.length; i++) s += echantillons[i] * echantillons[i];
  return Math.sqrt(s / Math.max(1, echantillons.length));
}

type Reglages = {
  /** Volume minimal pour parler de voix, quel que soit le bruit ambiant. */
  plancher?: number;
  /** Rapport au bruit de fond à partir duquel un son est une voix. */
  facteur?: number;
  /** Durée de voix avant de déclarer un début de parole. */
  debutMs?: number;
  /** Silence qui marque la fin de la phrase. */
  silenceMs?: number;
};

/**
 * Détecte début et fin de parole d'après le volume. Le bruit de fond est suivi
 * en continu (bureau calme ou voiture) : le seuil s'y adapte.
 */
export class DetecteurParole {
  private bruit = 0.005;
  private voixDepuis: number | null = null;
  private derniereVoix = 0;
  private parle = false;
  private r: Required<Reglages>;

  constructor(r: Reglages = {}) {
    this.r = { plancher: 0.012, facteur: 3, debutMs: 150, silenceMs: 1200, ...r };
  }

  /** Nouvelle écoute : on oublie la phrase en cours, pas le bruit de fond appris. */
  reinitialiser(): void { this.voixDepuis = null; this.parle = false; }

  mesurer(vol: number, t: number): 'debut' | 'fin' | null {
    const seuil = Math.max(this.r.plancher, this.bruit * this.r.facteur);
    // En pleine phrase, le seuil baisse : une fin de mot douce n'est pas un silence.
    const voix = vol > (this.parle ? seuil * 0.6 : seuil);
    if (!voix && !this.parle) this.bruit += (vol - this.bruit) * 0.05;

    if (voix) {
      this.derniereVoix = t;
      this.voixDepuis ??= t;
      if (!this.parle && t - this.voixDepuis >= this.r.debutMs) { this.parle = true; return 'debut'; }
    } else if (!this.parle) {
      this.voixDepuis = null;
    } else if (t - this.derniereVoix >= this.r.silenceMs) {
      this.reinitialiser();
      return 'fin';
    }
    return null;
  }
}
