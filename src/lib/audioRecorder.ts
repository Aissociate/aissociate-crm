/**
 * Enregistreur micro segmenté, pour la capture mobile (/mobile).
 *
 * Pourquoi des segments plutôt qu'un seul fichier :
 *  - un segment terminé est téléversé immédiatement ; si le navigateur Android
 *    tue l'onglet (écran verrouillé, mémoire), tout ce qui précède est sauvé ;
 *  - la transcription serveur a un délai maximum par requête : des morceaux de
 *    quelques minutes passent, une heure d'entretien d'un bloc non.
 *
 * Un segment = un MediaRecorder complet (en-tête compris), donc décodable seul.
 * Le flux micro, lui, reste ouvert d'un segment à l'autre : la coupure dure
 * quelques millisecondes.
 */

export type SegmentAudio = {
  index: number;
  blob: Blob;
  mime: string;
  /** Durée du segment, en secondes. */
  duree: number;
};

/** « micro » : le micro seul. « visio » : le son d'un onglet de visio mêlé au micro. */
export type SourceAudio = 'micro' | 'visio';

type Options = {
  /** Durée visée d'un segment (défaut : 4 min). */
  segmentMs?: number;
  source?: SourceAudio;
  /** Visio : le partage de l'onglet a été arrêté depuis le navigateur ; l'enregistrement se clôt. */
  onInterrompu?: () => void;
  onSegment: (segment: SegmentAudio) => void;
  /** Durée totale enregistrée, en secondes (pauses exclues). */
  onTick?: (secondes: number) => void;
  /** Niveau sonore instantané, entre 0 et 1 — pour le vumètre. */
  onLevel?: (niveau: number) => void;
  /** Appelé après l'émission du dernier segment, micro relâché. */
  onArret?: () => void;
  onError?: (message: string) => void;
};

/** Premier conteneur supporté par le navigateur (Chrome Android : webm/opus). */
export function pickMime(): string {
  const candidats = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const m of candidats) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

export function micSupporte(): boolean {
  return Boolean(
    typeof MediaRecorder !== 'undefined' &&
    navigator.mediaDevices?.getUserMedia,
  );
}

/** Le son d'un onglet ne se capte que dans les navigateurs Chromium (Chrome, Edge) sur ordinateur. */
export function visioSupportee(): boolean {
  return micSupporte() && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
}

/** Erreur dont le message est destiné à l'utilisateur. */
export class ErreurCapture extends Error {}

export class EnregistreurSegmente {
  private opts: Required<Pick<Options, 'segmentMs'>> & Options;
  private stream: MediaStream | null = null;
  /** Flux d'origine à relâcher à la fin (micro, onglet partagé). */
  private sources: MediaStream[] = [];
  private recorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private mime = '';
  private index = 0;
  private debutSegment = 0;
  private secondes = 0;
  private timerTick: number | null = null;
  private timerSegment: number | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private rafLevel = 0;
  private wakeLock: WakeLockSentinel | null = null;
  /** `true` entre deux segments : l'arrêt du recorder ne doit pas tout couper. */
  private rotation = false;
  private arrete = false;

  constructor(opts: Options) {
    this.opts = { segmentMs: 4 * 60 * 1000, ...opts };
  }

  get enCours(): boolean { return this.recorder?.state === 'recording'; }
  get enPause(): boolean { return this.recorder?.state === 'paused'; }
  get duree(): number { return this.secondes; }

  async demarrer(): Promise<void> {
    // Écho annulé = la voix de l'interlocuteur sortant du haut-parleur serait
    // filtrée. En capture d'appel en haut-parleur, c'est exactement ce qu'on
    // veut garder : on désactive donc les traitements « conférence ».
    if (this.opts.source === 'visio') await this.ouvrirVisio();
    else {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      this.sources = [this.stream];
    }
    this.mime = pickMime();
    this.arrete = false;
    this.secondes = 0;
    this.index = 0;
    this.brancherVumetre();
    await this.demanderWakeLock();
    this.nouveauSegment();
    this.timerTick = window.setInterval(() => {
      if (this.recorder?.state === 'recording') {
        this.secondes += 1;
        this.opts.onTick?.(this.secondes);
      }
    }, 1000);
  }

  pause(): void {
    if (this.recorder?.state === 'recording') this.recorder.pause();
    if (this.timerSegment) { window.clearTimeout(this.timerSegment); this.timerSegment = null; }
  }

  reprendre(): void {
    if (this.recorder?.state !== 'paused') return;
    this.recorder.resume();
    void this.demanderWakeLock();
    this.armerRotation();
  }

  /** Clôt le segment courant (émis via onSegment) et libère micro et timers. */
  arreter(): void {
    if (this.arrete) return;
    this.arrete = true;
    this.rotation = false;
    if (this.timerTick) { window.clearInterval(this.timerTick); this.timerTick = null; }
    if (this.timerSegment) { window.clearTimeout(this.timerSegment); this.timerSegment = null; }
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    else this.liberer();
  }

  // ── interne ───────────────────────────────────────────────────────────────

  /**
   * Visio : le navigateur demande quel onglet partager (celui de la visio, avec
   * « Partager l'audio de l'onglet »). Ce son porte la voix des participants ;
   * celle de l'utilisateur n'y est pas, d'où le micro mêlé au même enregistrement.
   * L'image de l'onglet n'est jamais enregistrée.
   */
  private async ouvrirVisio(): Promise<void> {
    let onglet: MediaStream;
    try {
      onglet = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        // Indications Chromium : proposer les onglets, pas celui du CRM, avec le son.
        ...({ selfBrowserSurface: 'exclude', systemAudio: 'include', surfaceSwitching: 'exclude' } as object),
      });
    } catch {
      throw new ErreurCapture("Partage annulé : choisissez l'onglet de la visio pour l'enregistrer.");
    }
    if (!onglet.getAudioTracks().length) {
      onglet.getTracks().forEach((t) => t.stop());
      throw new ErreurCapture("Aucun son n'est partagé. Recommencez en choisissant l'ONGLET de la visio (pas une fenêtre ni l'écran) et en cochant « Partager aussi l'audio de l'onglet ».");
    }
    let micro: MediaStream;
    try {
      // Ici l'annulation d'écho est voulue : le micro ne doit porter que la voix
      // de l'utilisateur, celle des autres arrive déjà par l'onglet.
      micro = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch {
      onglet.getTracks().forEach((t) => t.stop());
      throw new ErreurCapture("Micro refusé : sans lui, votre voix ne serait pas enregistrée. Autorisez le microphone puis recommencez.");
    }
    this.sources = [onglet, micro];
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioCtx = new Ctx();
    const sortie = this.audioCtx.createMediaStreamDestination();
    this.audioCtx.createMediaStreamSource(new MediaStream(onglet.getAudioTracks())).connect(sortie);
    this.audioCtx.createMediaStreamSource(micro).connect(sortie);
    this.stream = sortie.stream;
    // « Arrêter le partage » dans le navigateur, ou onglet de visio fermé.
    onglet.getTracks().forEach((t) => t.addEventListener('ended', () => {
      if (this.arrete) return;
      this.opts.onInterrompu?.();
    }));
  }

  private nouveauSegment(): void {
    if (!this.stream) return;
    this.chunks = [];
    this.debutSegment = Date.now();
    const rec = new MediaRecorder(this.stream, {
      ...(this.mime ? { mimeType: this.mime } : {}),
      audioBitsPerSecond: 32000, // voix mono : ~1 Mo pour 4 min
    });
    rec.ondataavailable = (e) => { if (e.data.size > 0) this.chunks.push(e.data); };
    rec.onerror = () => this.opts.onError?.("L'enregistrement a été interrompu par le navigateur.");
    rec.onstop = () => {
      const mime = this.mime || rec.mimeType || 'audio/webm';
      const blob = new Blob(this.chunks, { type: mime });
      const duree = Math.round((Date.now() - this.debutSegment) / 1000);
      if (blob.size > 0) {
        this.opts.onSegment({ index: this.index, blob, mime, duree });
        this.index += 1;
      }
      if (this.rotation) { this.rotation = false; this.nouveauSegment(); }
      else this.liberer();
    };
    rec.start();
    this.recorder = rec;
    this.armerRotation();
  }

  private armerRotation(): void {
    if (this.timerSegment) window.clearTimeout(this.timerSegment);
    this.timerSegment = window.setTimeout(() => {
      if (this.recorder?.state !== 'recording') return;
      this.rotation = true;
      this.recorder.stop(); // onstop enchaîne sur le segment suivant
    }, this.opts.segmentMs);
  }

  private brancherVumetre(): void {
    if (!this.stream || !this.opts.onLevel) return;
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx ??= new Ctx(); // en visio, le contexte du mélange existe déjà
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      source.connect(this.analyser);
      const buf = new Uint8Array(this.analyser.frequencyBinCount);
      const boucle = () => {
        if (!this.analyser) return;
        this.analyser.getByteTimeDomainData(buf);
        let somme = 0;
        for (const v of buf) { const x = (v - 128) / 128; somme += x * x; }
        this.opts.onLevel?.(Math.min(1, Math.sqrt(somme / buf.length) * 4));
        this.rafLevel = requestAnimationFrame(boucle);
      };
      boucle();
    } catch { /* vumètre optionnel */ }
  }

  /** Empêche l'écran de s'éteindre : Android suspend l'onglet en arrière-plan. */
  private async demanderWakeLock(): Promise<void> {
    try {
      this.wakeLock = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch { /* non supporté ou refusé : l'enregistrement continue */ }
  }

  private liberer(): void {
    if (this.rafLevel) cancelAnimationFrame(this.rafLevel);
    this.analyser = null;
    void this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.sources.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    this.sources = [];
    this.stream = null;
    this.recorder = null;
    void this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
    this.opts.onArret?.();
  }
}

/** « 1:05:03 » / « 07:12 » à partir d'un nombre de secondes. */
export function formatDuree(secondes: number): string {
  const h = Math.floor(secondes / 3600);
  const m = Math.floor((secondes % 3600) / 60);
  const s = secondes % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

/** Numéro comparable : chiffres seuls, indicatif français normalisé. */
export function normaliserTelephone(valeur: string): string {
  const brut = valeur.replace(/[^\d+]/g, '');
  const chiffres = brut.replace(/\D/g, '');
  if (brut.startsWith('+33') || chiffres.startsWith('33')) return `0${chiffres.slice(2)}`;
  if (brut.startsWith('+262') || chiffres.startsWith('262')) return `0${chiffres.slice(3)}`;
  return chiffres;
}

/**
 * Convertit un enregistrement (webm/opus de Chrome…) en WAV 16 kHz mono.
 *
 * Pourquoi : la transcription passe par Gemini, qui n'accepte pas le webm
 * (formats admis : wav, mp3, ogg, m4a, aac, flac). 16 kHz mono suffit à la
 * voix et reste raisonnable (~1,9 Mo par minute). Renvoie null si le
 * navigateur ne sait pas décoder : l'appelant garde alors l'original, et le
 * serveur bascule sur son modèle de secours.
 */
export async function versWav16k(source: Blob): Promise<Blob | null> {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx || typeof OfflineAudioContext === 'undefined') return null;
    const ctx = new Ctx();
    const decode = await ctx.decodeAudioData(await source.arrayBuffer());
    void ctx.close();
    const taux = 16000;
    const hors = new OfflineAudioContext(1, Math.max(1, Math.ceil(decode.duration * taux)), taux);
    const src = hors.createBufferSource();
    src.buffer = decode;
    src.connect(hors.destination);
    src.start();
    const rendu = await hors.startRendering();
    const pcm = rendu.getChannelData(0);

    const buf = new ArrayBuffer(44 + pcm.length * 2);
    const v = new DataView(buf);
    const ecrire = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    ecrire(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); ecrire(8, 'WAVE');
    ecrire(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, taux, true); v.setUint32(28, taux * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    ecrire(36, 'data'); v.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) {
      const x = Math.max(-1, Math.min(1, pcm[i]));
      v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
    return new Blob([buf], { type: 'audio/wav' });
  } catch {
    return null;
  }
}
