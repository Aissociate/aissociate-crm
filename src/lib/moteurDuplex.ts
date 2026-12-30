/**
 * Conversation vocale en direct : le micro et la voix de Gemini Live circulent en
 * même temps (WebRTC), on peut parler par-dessus l'assistant. Le modèle vocal ne
 * voit pas le CRM : il confie chaque demande à l'agent habituel (`onPhrase`).
 *
 * La liaison est facturée à la minute : elle est fermée dès la pause, l'onglet
 * masqué ou une minute de silence. Le fil du CRM garde la mémoire de l'échange.
 */
import type { EtatVocal, Moteur, RappelsVocaux } from './moteurVocal';
import { lireEvenement, messagePourAgent, resultatAppel, Transcription } from './protocoleDuplex';
import { entetesAgent, URL_AGENT } from './transcription';
import { DetecteurParole, texteParle, volume } from './voix';

const URL_LIVE = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const TIC_MS = 50;
const SILENCE_MAX_MS = 60_000;
/** Silence de la voix au-delà duquel sa phrase est finie. */
const FIN_VOIX_MS = 700;

type Session = { id: string; jeton: string };
export type Fiche = { type: string; id: string; label: string } | null;

/** Direct impossible : `configure` est faux quand aucune clé Gemini n'est renseignée. */
export class DirectIndisponible extends Error {
  constructor(message: string, readonly configure = true) { super(message); }
}

const attendre = <T,>(p: Promise<T>, ms: number, message: string) => {
  let t = 0;
  return Promise.race([p, new Promise<never>((_, non) => { t = window.setTimeout(() => non(new DirectIndisponible(message)), ms); })])
    .finally(() => window.clearTimeout(t));
};

export class MoteurDuplex implements Moteur {
  private etat: EtatVocal = 'arret';
  private session: Session | null = null;
  private pc: RTCPeerConnection | null = null;
  private canal: RTCDataChannel | null = null;
  private flux: MediaStream | null = null;
  private haut = new Audio();
  private sources: AudioNode[] = [];
  private micro: AnalyserNode | null = null;
  private voix: AnalyserNode | null = null;
  private horloge: number | null = null;
  private oreille = new DetecteurParole();
  private paroles = new Transcription();
  private parle = false;
  private derniereVoix = 0;
  private activite = 0;
  private enCours = 0;
  private file: Promise<unknown> = Promise.resolve();
  private occupe = false;
  private muet = false;
  /** Réponse coupée du geste : la voix se tait jusqu'à la fin de sa phrase. */
  private coupee = false;
  private relances = 0;
  private connecteDepuis = 0;
  /** Change à chaque ouverture ou fermeture : une étape périmée s'arrête d'elle-même. */
  private tour = 0;

  constructor(private r: RappelsVocaux, private ctx: AudioContext, private fiche: Fiche) { this.haut.autoplay = true; }

  /** Lève `DirectIndisponible` si la première liaison échoue : l'appelant passe alors au mode classique. */
  async demarrer(): Promise<void> {
    document.addEventListener('visibilitychange', this.surVisibilite);
    try { await this.ouvrir(); } catch (e) { if (this.etat !== 'arret') this.arreter(); throw e; }
  }

  arreter(): void {
    document.removeEventListener('visibilitychange', this.surVisibilite);
    this.fermer();
    this.changer('arret');
  }

  toucher(): void {
    if (this.etat === 'pause') void this.reprendre();
    else if (this.etat === 'reflexion') this.r.onInterrompre();
    else if (this.etat === 'reponse') { this.coupee = true; this.regler(); }
    else this.pause();
  }

  pause(): void { this.fermer(); this.changer('pause'); }
  definirOccupe(v: boolean): void { this.occupe = v; }
  definirMuet(v: boolean): void { this.muet = v; this.regler(); }
  /** Le direct n'accepte pas de texte en cours de conversation : la réponse reste à l'écran. */
  direSiDisponible(): void { this.activite = Date.now(); }

  // ── Liaison ───────────────────────────────────────────────────────────────

  private changer(e: EtatVocal): void { if (e !== this.etat) { this.etat = e; this.r.onEtat(e); } }
  private regler(): void { this.haut.muted = this.muet || this.coupee; }
  private surVisibilite = () => { if (document.hidden && this.etat !== 'pause') this.pause(); };

  private async reprendre(): Promise<void> {
    this.r.onErreur(null);
    this.relances = 0;
    try { await this.ouvrir(); } catch (e) { this.echec(e); }
  }

  private echec(e: unknown): void {
    this.r.onErreur(e instanceof Error ? e.message : String(e));
    this.pause();
  }

  private async ouvrir(session: Session | null = null): Promise<void> {
    const tour = ++this.tour;
    const perime = () => tour !== this.tour;
    // Mis en pause ou quitté pendant la connexion : l'échec ne regarde plus personne.
    try { await this.raccorder(session, perime); } catch (e) { if (!perime()) throw e; }
  }

  private async raccorder(session: Session | null, perime: () => boolean): Promise<void> {
    this.changer('connexion');
    if (!this.flux?.active) {
      let flux: MediaStream;
      try {
        flux = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch { throw new Error("Accès au micro refusé. Autorisez-le dans la barre d'adresse du navigateur."); }
      if (perime()) { flux.getTracks().forEach((t) => t.stop()); return; }
      this.flux = flux;
    }
    const s = session ?? await this.nouvelleSession();
    if (perime()) return;
    this.session = s;

    const pc = new RTCPeerConnection();
    this.pc = pc;
    this.flux.getTracks().forEach((t) => pc.addTrack(t, this.flux!));
    const canal = pc.createDataChannel('events');
    this.canal = canal;
    const ouvert = new Promise<void>((oui) => { canal.onopen = () => oui(); });
    canal.onmessage = (e) => { if (!perime()) this.recevoir(e.data); };
    pc.ontrack = (e) => {
      const flux = e.streams[0] ?? new MediaStream([e.track]);
      this.haut.srcObject = flux;
      void this.haut.play().catch(() => { /* fermé entre-temps */ });
      this.voix = this.analyser(flux);
    };
    pc.onconnectionstatechange = () => { if (!perime() && pc.connectionState === 'failed') void this.relancer(); };

    await pc.setLocalDescription(await pc.createOffer());
    await this.candidats(pc);
    if (perime()) return;
    const res = await attendre(fetch(`${URL_LIVE}/${encodeURIComponent(s.id)}:webrtc?auth_token=${encodeURIComponent(s.jeton)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ offer_sdp: pc.localDescription?.sdp }),
    }), 10_000, 'Voix en direct indisponible : Google ne répond pas.');
    const corps = await res.json().catch(() => null) as { answer_sdp?: string } | null;
    if (perime()) return;
    if (!res.ok || !corps?.answer_sdp) throw new DirectIndisponible(`Voix en direct indisponible : raccordement refusé (${res.status}).`);
    await pc.setRemoteDescription({ type: 'answer', sdp: corps.answer_sdp });
    await attendre(ouvert, 10_000, 'Voix en direct indisponible : le réseau bloque la liaison audio.');
    if (perime()) return;

    this.micro = this.analyser(this.flux);
    this.oreille.reinitialiser();
    this.parle = false;
    this.coupee = false;
    this.regler();
    this.derniereVoix = 0;
    this.activite = this.connecteDepuis = Date.now();
    this.horloge = window.setInterval(this.tic, TIC_MS);
    this.changer('ecoute');
  }

  private async nouvelleSession(): Promise<Session> {
    const res = await fetch(URL_AGENT, {
      method: 'POST', headers: await entetesAgent(), body: JSON.stringify({ mode: 'live', fiche: this.fiche?.label ?? null }),
    });
    const c = await res.json().catch(() => null) as { error?: string; configure?: boolean; session?: Session } | null;
    if (!res.ok || !c?.session) throw new DirectIndisponible(c?.error ?? `Voix en direct indisponible (${res.status}).`, c?.configure !== false);
    return c.session;
  }

  /** L'adresse réseau du navigateur doit figurer dans l'offre : on l'attend, 2 s au plus. */
  private candidats(pc: RTCPeerConnection): Promise<void> {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((oui) => {
      const t = window.setTimeout(oui, 2000);
      pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { window.clearTimeout(t); oui(); } };
    });
  }

  private analyser(flux: MediaStream): AnalyserNode {
    const source = this.ctx.createMediaStreamSource(flux);
    const a = this.ctx.createAnalyser();
    a.fftSize = 1024;
    source.connect(a);
    this.sources.push(source);
    return a;
  }

  /** Coupe la liaison sans toucher au micro (raccordement à la même conversation). */
  private detacher(): void {
    if (this.horloge !== null) window.clearInterval(this.horloge);
    this.horloge = null;
    this.sources.forEach((s) => s.disconnect());
    this.sources = [];
    this.micro = this.voix = null;
    this.haut.srcObject = null;
    this.pc?.close();
    this.pc = this.canal = null;
  }

  private fermer(): void {
    this.tour++;
    // Une recherche en cours n'a plus personne à qui répondre.
    if (this.enCours) this.r.onInterrompre();
    const { pc, canal } = this;
    if (canal?.readyState === 'open') {
      canal.send(JSON.stringify({ event_type: 'interaction.complete' }));
      // Le temps que le message parte : sinon la conversation resterait ouverte (et facturée) chez Google.
      this.pc = null;
      window.setTimeout(() => pc?.close(), 1000);
    }
    this.detacher();
    this.flux?.getTracks().forEach((t) => t.stop());
    this.flux = null;
    this.session = null;
    this.paroles.vider();
    this.r.onNiveau(0);
  }

  private async relancer(): Promise<void> {
    if (++this.relances > 2) { this.echec(new Error('Liaison perdue. Touchez le cercle pour reprendre.')); return; }
    const session = this.session;
    this.detacher();
    try {
      await this.ouvrir(session);
    } catch {
      this.detacher();
      // Conversation close ou jeton expiré : on en ouvre une autre.
      try { await this.ouvrir(); } catch (e) { this.echec(e); }
    }
  }

  // ── Échanges ──────────────────────────────────────────────────────────────

  private recevoir(donnees: unknown): void {
    const e = lireEvenement(donnees);
    if (!e) return;
    if (e.type === 'appel') this.confier(e.id, e.nom, e.demande);
    else if (e.type === 'paroles') {
      this.activite = Date.now();
      if (e.de === 'utilisateur') this.r.onTranscription?.(this.paroles.ajouter(e.id, e.texte, e.final));
    } else if (e.type === 'reconnexion') void this.relancer();
    else if (e.type === 'fin') this.echec(new Error('Conversation terminée. Touchez le cercle pour reprendre.'));
    else this.r.onErreur(`Voix en direct : ${e.message}`);
  }

  /** Une demande à la fois : le fil du CRM ne traite qu'une question. */
  private confier(id: string, nom: string, demande: string): void {
    const session = this.session;
    this.enCours++;
    this.file = this.file.then(async () => {
      let reponse: string | null = null;
      try {
        for (let i = 0; this.occupe && i < 150 && session === this.session; i++) await new Promise((r) => setTimeout(r, 100));
        // Conversation quittée entre-temps : on ne lance pas une recherche pour personne.
        if (session !== this.session) return;
        const texte = messagePourAgent(demande, this.paroles.vider());
        if (texte) reponse = await this.r.onPhrase(texte);
      } catch { /* signalé au modèle ci-dessous */ } finally { this.enCours--; }
      this.activite = Date.now();
      if (session === this.session && this.canal?.readyState === 'open') {
        this.canal.send(resultatAppel(id, nom, reponse === null ? null : texteParle(reponse)));
      }
    });
  }

  private tic = () => {
    const t = Date.now();
    const vm = this.mesurer(this.micro), vv = this.mesurer(this.voix);
    if (vv > 0.008) this.derniereVoix = t;
    const repond = t - this.derniereVoix < FIN_VOIX_MS;
    if (!repond && this.coupee) { this.coupee = false; this.regler(); }
    const m = this.oreille.mesurer(vm, t);
    if (m) this.parle = m === 'debut';
    if (repond || this.parle || this.enCours) this.activite = t;
    if (t - this.activite > SILENCE_MAX_MS) { this.pause(); return; }
    if (t - this.connecteDepuis > 30_000) this.relances = 0;
    this.r.onNiveau(Math.min(1, (repond && !this.haut.muted ? vv : vm) * 8));
    this.changer(repond && !this.coupee ? 'reponse' : this.enCours ? 'reflexion' : this.parle ? 'parole' : 'ecoute');
  };

  private bloc = new Float32Array(1024);
  private mesurer(a: AnalyserNode | null): number {
    if (!a) return 0;
    a.getFloatTimeDomainData(this.bloc);
    return volume(this.bloc);
  }
}
