/**
 * Conversation à voix haute avec l'assistant, mains libres :
 *   écoute → la phrase se termine d'elle-même → transcription → réponse de
 *   l'agent → lecture à voix haute → écoute…
 * On peut couper l'assistant en parlant par-dessus lui ou en touchant le cercle.
 *
 * Le micro est relâché dès la pause : onglet masqué, 45 s sans parole, ou à la
 * demande. Aucun son n'est conservé.
 */
import { micSupporte, pickMime } from './audioRecorder';
import { entetesAgent, transcrireAudio, URL_AGENT } from './transcription';
import { decouperPourVoix, DetecteurParole, volume } from './voix';

export type EtatVocal = 'arret' | 'connexion' | 'ecoute' | 'parole' | 'transcription' | 'reflexion' | 'reponse' | 'pause';

export type RappelsVocaux = {
  onEtat: (e: EtatVocal) => void;
  /** Volume du micro ou de la voix (0 à 1), environ 20 fois par seconde. */
  onNiveau: (n: number) => void;
  /** Phrase comprise ; renvoie la réponse à lire, ou null s'il n'y a rien à dire. */
  onPhrase: (texte: string) => Promise<string | null>;
  onErreur: (message: string | null) => void;
  /** L'utilisateur coupe l'assistant pendant qu'il cherche. */
  onInterrompre: () => void;
  /** Paroles entendues, au fil de l'eau (mode direct). */
  onTranscription?: (texte: string) => void;
};

/** Commun au mode classique (ci-dessous) et au direct (moteurDuplex.ts). */
export interface Moteur {
  demarrer(): Promise<void>;
  arreter(): void;
  toucher(): void;
  definirOccupe(v: boolean): void;
  definirMuet(v: boolean): void;
  direSiDisponible(texte: string): void;
}

const TIC_MS = 50;
const PAUSE_AUTO_MS = 45_000;
const PHRASE_MAX_MS = 110_000;

export class MoteurVocal implements Moteur {
  private etat: EtatVocal = 'arret';
  private flux: MediaStream | null = null;
  private analyseur: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private sortie: AudioBufferSourceNode | null = null;
  private horloge: number | null = null;
  private enregistreur: MediaRecorder | null = null;
  private morceaux: Blob[] = [];
  private enregistreDepuis = 0;
  private depuis = 0;
  private echecs = 0;
  private occupe = false;
  private muet = false;
  /** Change à chaque interruption : une étape asynchrone périmée s'arrête d'elle-même. */
  private tour = 0;
  private coupure = new AbortController();
  private oreille = new DetecteurParole();
  // Pendant que l'assistant parle, l'écho du haut-parleur impose d'être plus exigeant.
  private interruption = new DetecteurParole({ plancher: 0.045, facteur: 5, debutMs: 300 });

  constructor(private r: RappelsVocaux, private ctx: AudioContext | null) {}

  /** À appeler depuis un clic : les navigateurs l'exigent pour le son. */
  async demarrer(): Promise<void> {
    if (!micSupporte()) { this.r.onErreur('Micro non disponible dans ce navigateur.'); return; }
    void this.ctx?.resume();
    document.addEventListener('visibilitychange', this.surVisibilite);
    await this.ecouter();
  }

  arreter(): void {
    this.nouveauTour();
    this.fermerMicro();
    document.removeEventListener('visibilitychange', this.surVisibilite);
    this.ctx = null;
    this.changer('arret');
  }

  /** Le cercle : envoie la phrase, coupe la réponse, met en pause ou reprend, selon le moment. */
  toucher(): void {
    if (this.etat === 'parole') void this.finirPhrase();
    else if (this.etat === 'ecoute') this.pause();
    else if (this.etat === 'pause') void this.ecouter();
    else {
      if (this.etat === 'reflexion') this.r.onInterrompre();
      void this.ecouter();
    }
  }

  pause(): void { this.nouveauTour(); this.fermerMicro(); this.changer('pause'); }

  /** L'agent travaille sur une demande venue d'ailleurs (texte tapé, validation) : on n'écoute pas. */
  definirOccupe(v: boolean): void {
    if (this.occupe && !v) this.depuis = Date.now();
    this.occupe = v;
  }

  definirMuet(v: boolean): void {
    this.muet = v;
    if (v && this.etat === 'reponse') void this.ecouter();
  }

  /** Lit une réponse obtenue hors conversation orale, seulement si l'on est à l'écoute. */
  direSiDisponible(texte: string): void { if (this.etat === 'ecoute') void this.dire(texte); }

  // ── Étapes ────────────────────────────────────────────────────────────────

  private changer(e: EtatVocal): void { this.etat = e; this.depuis = Date.now(); this.r.onEtat(e); }

  private nouveauTour(): number {
    this.coupure.abort();
    this.coupure = new AbortController();
    try { this.sortie?.stop(); } catch { /* déjà arrêtée */ }
    this.sortie = null;
    window.speechSynthesis?.cancel();
    return ++this.tour;
  }

  private surVisibilite = () => { if (document.hidden && (this.etat === 'ecoute' || this.etat === 'parole')) this.pause(); };

  private async ecouter(garderEnregistrement = false): Promise<void> {
    const tour = this.nouveauTour();
    try {
      await this.ouvrirMicro();
    } catch {
      if (tour === this.tour) { this.r.onErreur("Accès au micro refusé. Autorisez-le dans la barre d'adresse du navigateur."); this.pause(); }
      return;
    }
    if (tour !== this.tour) {
      if (this.etat === 'arret' || this.etat === 'pause') this.fermerMicro();
      return;
    }
    if (!garderEnregistrement) { this.oreille.reinitialiser(); this.enregistrer(); }
    this.changer('ecoute');
  }

  private async finirPhrase(): Promise<void> {
    const tour = this.nouveauTour();
    this.changer('transcription');
    const audio = await this.arreterEnregistrement();
    if (tour !== this.tour) return;
    let texte = '';
    try {
      if (audio?.size) texte = await transcrireAudio(audio, audio.type, { vocal: true, signal: this.coupure.signal });
      this.echecs = 0;
      this.r.onErreur(null);
    } catch (e) {
      if (tour !== this.tour) return;
      this.r.onErreur(`Je n'ai pas compris : ${e instanceof Error ? e.message : String(e)}`);
      // Panne durable : on n'enchaîne pas les tentatives.
      if (++this.echecs >= 3) { this.echecs = 0; this.pause(); return; }
    }
    if (tour !== this.tour) return;
    if (!texte) { void this.ecouter(); return; }
    this.changer('reflexion');
    const reponse = await this.r.onPhrase(texte);
    if (tour !== this.tour) return;
    if (reponse) void this.dire(reponse); else void this.ecouter();
  }

  private async dire(texte: string): Promise<void> {
    const passages = this.muet ? [] : decouperPourVoix(texte);
    if (!passages.length) { void this.ecouter(); return; }
    const tour = this.nouveauTour();
    this.changer('reponse');
    this.interruption.reinitialiser();
    this.enregistrer();
    const signal = this.coupure.signal;
    // Un passage d'avance : pas de blanc entre deux phrases.
    let suivant = this.charger(passages[0], signal);
    for (let i = 0; i < passages.length; i++) {
      const son = await suivant;
      if (tour !== this.tour) return;
      if (i + 1 < passages.length) suivant = this.charger(passages[i + 1], signal);
      await (son ? this.jouer(son) : this.voixNavigateur(passages[i]));
      if (tour !== this.tour) return;
    }
    void this.ecouter();
  }

  private async charger(texte: string, signal: AbortSignal): Promise<AudioBuffer | null> {
    try {
      const res = await fetch(URL_AGENT, {
        method: 'POST', headers: await entetesAgent(), signal, body: JSON.stringify({ mode: 'speak', texte }),
      });
      if (!res.ok || !this.ctx) return null;
      return await this.ctx.decodeAudioData(await res.arrayBuffer());
    } catch { return null; }
  }

  private jouer(son: AudioBuffer): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    return new Promise((fini) => {
      const s = ctx.createBufferSource();
      s.buffer = son;
      s.connect(ctx.destination);
      s.onended = () => fini();
      this.sortie = s;
      s.start();
    });
  }

  /** Secours : voix du système, moins naturelle mais toujours disponible. */
  private voixNavigateur(texte: string): Promise<void> {
    if (!('speechSynthesis' in window)) return Promise.resolve();
    return new Promise((fini) => {
      const u = new SpeechSynthesisUtterance(texte);
      u.lang = 'fr-FR';
      u.onend = () => fini();
      u.onerror = () => fini();
      window.speechSynthesis.speak(u);
    });
  }

  // ── Micro ─────────────────────────────────────────────────────────────────

  private async ouvrirMicro(): Promise<void> {
    if (this.flux?.active || !this.ctx) return;
    const flux = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    // Fermé pendant la demande d'autorisation, ou ouvert deux fois : on relâche ce micro-ci.
    if (!this.ctx || this.flux?.active) { flux.getTracks().forEach((t) => t.stop()); return; }
    this.flux = flux;
    this.analyseur = this.ctx.createAnalyser();
    this.analyseur.fftSize = 1024;
    this.source = this.ctx.createMediaStreamSource(flux);
    this.source.connect(this.analyseur);
    const bloc = new Float32Array(this.analyseur.fftSize);
    this.horloge = window.setInterval(() => {
      this.analyseur?.getFloatTimeDomainData(bloc);
      this.tic(volume(bloc));
    }, TIC_MS);
  }

  private fermerMicro(): void {
    if (this.horloge !== null) window.clearInterval(this.horloge);
    this.horloge = null;
    void this.arreterEnregistrement();
    this.source?.disconnect();
    this.source = null;
    this.analyseur = null;
    this.flux?.getTracks().forEach((t) => t.stop());
    this.flux = null;
    this.r.onNiveau(0);
  }

  private tic(vol: number): void {
    const t = Date.now();
    this.r.onNiveau(Math.min(1, vol * 8));
    if (this.etat === 'ecoute') {
      if (this.occupe) return;
      if (this.oreille.mesurer(vol, t) === 'debut') { this.changer('parole'); return; }
      if (t - this.depuis > PAUSE_AUTO_MS) { this.pause(); return; }
      // Silence prolongé : on repart d'un enregistrement court.
      if (t - this.enregistreDepuis > 8000 && vol < 0.01) this.enregistrer();
    } else if (this.etat === 'parole') {
      if (this.oreille.mesurer(vol, t) === 'fin' || t - this.depuis > PHRASE_MAX_MS) void this.finirPhrase();
    } else if (this.etat === 'reponse') {
      if (this.interruption.mesurer(vol, t) === 'debut') {
        // L'enregistrement en cours contient déjà les premiers mots : on le garde.
        this.oreille.reinitialiser();
        void this.ecouter(true);
      } else if (t - this.enregistreDepuis > 1500 && vol < 0.03) this.enregistrer();
    }
  }

  private enregistrer(): void {
    void this.arreterEnregistrement();
    if (!this.flux?.active) return;
    const mime = pickMime();
    const morceaux: Blob[] = [];
    const rec = new MediaRecorder(this.flux, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 });
    rec.ondataavailable = (e) => { if (e.data.size) morceaux.push(e.data); };
    rec.start();
    this.enregistreur = rec;
    this.morceaux = morceaux;
    this.enregistreDepuis = Date.now();
  }

  private arreterEnregistrement(): Promise<Blob | null> {
    const rec = this.enregistreur, morceaux = this.morceaux;
    this.enregistreur = null;
    if (!rec || rec.state === 'inactive') return Promise.resolve(null);
    return new Promise((fini) => {
      rec.onstop = () => fini(new Blob(morceaux, { type: rec.mimeType || 'audio/webm' }));
      rec.stop();
    });
  }
}
