import { useCallback, useEffect, useRef, useState } from 'react';
import { MoteurVocal, type EtatVocal, type Moteur, type RappelsVocaux } from '@/lib/moteurVocal';
import { DirectIndisponible, MoteurDuplex, type Fiche } from '@/lib/moteurDuplex';

const CLE_MUET = 'assistant-vocal-muet';

/**
 * Mode vocal de l'assistant : en direct (Gemini Live) si une clé est réglée,
 * sinon, ou si la liaison échoue, tour par tour (`MoteurVocal`).
 */
export function useModeVocal({ repondre, interrompre, occupe, fiche }: {
  /** Envoie la phrase à l'agent et renvoie sa réponse. */
  repondre: (texte: string) => Promise<string | null>;
  interrompre: () => void;
  /** L'agent travaille déjà. */
  occupe: boolean;
  /** Fiche depuis laquelle l'assistant est ouvert. */
  fiche: Fiche;
}) {
  const [etat, setEtat] = useState<EtatVocal>('arret');
  const [direct, setDirect] = useState(false);
  const [phrase, setPhrase] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [muet, setMuet] = useState(() => localStorage.getItem(CLE_MUET) === '1');
  const cercle = useRef<HTMLButtonElement>(null);
  const moteur = useRef<Moteur | null>(null);
  const son = useRef<AudioContext | null>(null);
  // Le moteur vit plus longtemps qu'un rendu : il appelle toujours la dernière version.
  const rappels = useRef({ repondre, interrompre, fiche });
  useEffect(() => { rappels.current = { repondre, interrompre, fiche }; });

  useEffect(() => { moteur.current?.definirOccupe(occupe); }, [occupe]);
  const fermer = useCallback(() => {
    moteur.current?.arreter();
    moteur.current = null;
    void son.current?.close();
    son.current = null;
  }, []);
  useEffect(() => fermer, [fermer]);

  const demarrer = useCallback(() => {
    if (moteur.current) return;
    setErreur(null);
    setPhrase('');
    // Créé pendant le clic : les navigateurs l'exigent pour le son.
    const ctx = new AudioContext();
    void ctx.resume();
    son.current = ctx;
    const communs: RappelsVocaux = {
      onEtat: setEtat,
      onNiveau: (n) => cercle.current?.style.setProperty('--niveau', n.toFixed(2)),
      onPhrase: (texte) => { setPhrase(texte); return rappels.current.repondre(texte); },
      onErreur: setErreur,
      onInterrompre: () => rappels.current.interrompre(),
    };
    const lancer = (m: Moteur) => {
      m.definirMuet(localStorage.getItem(CLE_MUET) === '1');
      moteur.current = m;
      return m.demarrer();
    };
    const enDirect = new MoteurDuplex({ ...communs, onTranscription: setPhrase, onPhrase: (t) => rappels.current.repondre(t) }, ctx, rappels.current.fiche);
    setDirect(true);
    lancer(enDirect).catch((e: unknown) => {
      // Quitté pendant la connexion : rien à relancer.
      if (moteur.current !== enDirect) return;
      setDirect(false);
      // Micro refusé : le mode classique le signale lui-même.
      if (e instanceof DirectIndisponible && e.configure) setErreur(`${e.message} Je continue en mode classique.`);
      void lancer(new MoteurVocal(communs, ctx));
    });
  }, []);

  const toucher = useCallback(() => moteur.current?.toucher(), []);
  const dire = useCallback((texte: string) => moteur.current?.direSiDisponible(texte), []);
  const basculerMuet = () => {
    const v = !muet;
    setMuet(v);
    localStorage.setItem(CLE_MUET, v ? '1' : '0');
    moteur.current?.definirMuet(v);
  };

  return { etat, direct, actif: etat !== 'arret', phrase, erreur, muet, cercle, demarrer, fermer, toucher, dire, basculerMuet };
}
