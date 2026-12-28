import { useCallback, useEffect, useRef, useState } from 'react';
import { MoteurVocal, type EtatVocal } from '@/lib/moteurVocal';

const CLE_MUET = 'assistant-vocal-muet';

/** Mode vocal de l'assistant : état d'affichage autour de `MoteurVocal`. */
export function useModeVocal({ repondre, interrompre, occupe }: {
  /** Envoie la phrase à l'agent et renvoie sa réponse. */
  repondre: (texte: string) => Promise<string | null>;
  interrompre: () => void;
  /** L'agent travaille déjà. */
  occupe: boolean;
}) {
  const [etat, setEtat] = useState<EtatVocal>('arret');
  const [phrase, setPhrase] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [muet, setMuet] = useState(() => localStorage.getItem(CLE_MUET) === '1');
  const cercle = useRef<HTMLButtonElement>(null);
  const moteur = useRef<MoteurVocal | null>(null);
  // Le moteur vit plus longtemps qu'un rendu : il appelle toujours la dernière version.
  const rappels = useRef({ repondre, interrompre });
  useEffect(() => { rappels.current = { repondre, interrompre }; });

  useEffect(() => { moteur.current?.definirOccupe(occupe); }, [occupe]);
  useEffect(() => () => { moteur.current?.arreter(); moteur.current = null; }, []);

  const demarrer = useCallback(() => {
    if (moteur.current) return;
    setErreur(null);
    setPhrase('');
    const m = new MoteurVocal({
      onEtat: setEtat,
      onNiveau: (n) => cercle.current?.style.setProperty('--niveau', n.toFixed(2)),
      onPhrase: (texte) => { setPhrase(texte); return rappels.current.repondre(texte); },
      onErreur: setErreur,
      onInterrompre: () => rappels.current.interrompre(),
    });
    m.definirMuet(localStorage.getItem(CLE_MUET) === '1');
    moteur.current = m;
    void m.demarrer();
  }, []);

  const fermer = useCallback(() => { moteur.current?.arreter(); moteur.current = null; }, []);
  const toucher = useCallback(() => moteur.current?.toucher(), []);
  const dire = useCallback((texte: string) => moteur.current?.direSiDisponible(texte), []);
  const basculerMuet = () => {
    const v = !muet;
    setMuet(v);
    localStorage.setItem(CLE_MUET, v ? '1' : '0');
    moteur.current?.definirMuet(v);
  };

  return { etat, actif: etat !== 'arret', phrase, erreur, muet, cercle, demarrer, fermer, toucher, dire, basculerMuet };
}
