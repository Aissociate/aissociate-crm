// Mode vocal de l'assistant : bandeau posé au-dessus de la saisie. Le fil reste
// visible, avec ses cartes « Valider / Refuser » : une action ne s'exécute
// jamais à la voix seule.
import type { RefObject } from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';
import type { EtatVocal } from '@/lib/moteurVocal';

const TEXTES: Record<Exclude<EtatVocal, 'arret'>, { titre: string; aide: string; geste: string }> = {
  connexion: { titre: 'Je me connecte…', aide: 'Un instant.', geste: 'Annuler' },
  ecoute: { titre: 'Je vous écoute', aide: "Parlez normalement : je réponds dès que vous marquez une pause.", geste: 'Couper le micro' },
  parole: { titre: 'Je vous écoute…', aide: 'Touchez le cercle pour envoyer sans attendre.', geste: 'Envoyer maintenant' },
  transcription: { titre: 'Je note…', aide: 'Touchez le cercle pour recommencer.', geste: 'Annuler et réécouter' },
  reflexion: { titre: 'Je cherche dans le CRM…', aide: 'Touchez le cercle pour arrêter.', geste: 'Arrêter la recherche' },
  reponse: { titre: 'Je vous réponds', aide: "Parlez ou touchez le cercle pour m'interrompre.", geste: 'Interrompre la réponse' },
  pause: { titre: 'Micro coupé', aide: 'Touchez le cercle pour reprendre la conversation.', geste: 'Reprendre' },
};

/** En direct, rien à envoyer : l'assistant écoute en continu. */
const TEXTES_DIRECT: Partial<typeof TEXTES> = {
  ecoute: { titre: 'Je vous écoute, en direct', aide: 'Parlez normalement, même par-dessus moi.', geste: 'Couper le micro' },
  parole: { titre: 'Je vous écoute, en direct', aide: 'Touchez le cercle pour couper le micro.', geste: 'Couper le micro' },
};

type Props = {
  etat: EtatVocal;
  /** Conversation en duplex (Gemini Live). */
  direct: boolean;
  /** Dernier outil consulté, affiché pendant la recherche. */
  etape?: string;
  phrase: string;
  erreur: string | null;
  muet: boolean;
  /** Actions à valider à l'écran. */
  enAttente: number;
  /** Le moteur y écrit le volume (`--niveau`), sans repasser par React. */
  cercle: RefObject<HTMLButtonElement>;
  onToucher: () => void;
  onMuet: () => void;
  onFermer: () => void;
};

export default function PanneauVocal({ etat, direct, etape, phrase, erreur, muet, enAttente, cercle, onToucher, onMuet, onFermer }: Props) {
  if (etat === 'arret') return null;
  const t = (direct && TEXTES_DIRECT[etat]) || TEXTES[etat];
  const bouton = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line text-muted transition hover:border-brand-300 hover:text-fg';
  return (
    <section aria-label="Conversation vocale" onKeyDown={(e) => { if (e.key === 'Escape') onFermer(); }}
      className="mx-auto flex w-full max-w-3xl items-center gap-4 border-t border-line bg-surface px-3 py-3">
      <button ref={cercle} type="button" autoFocus onClick={onToucher} data-etat={etat}
        className="cercle-vocal shrink-0" aria-label={t.geste} title={t.geste} />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-fg" aria-live="polite">{t.titre}</p>
        <p className="line-clamp-2 text-sm text-muted">{etat === 'reflexion' && etape ? etape : t.aide}</p>
        {phrase && (direct || etat === 'reflexion' || etat === 'reponse') && <p className="truncate text-sm italic text-muted">« {phrase} »</p>}
        {enAttente > 0 && (etat === 'ecoute' || etat === 'reponse') && (
          <p className="text-sm text-brand-600 dark:text-brand-400">
            {enAttente > 1 ? `${enAttente} actions à valider` : 'Une action à valider'} à l'écran, ci-dessus.
          </p>
        )}
        {erreur && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{erreur}</p>}
      </div>
      <button type="button" onClick={onMuet} aria-pressed={muet} className={bouton}
        title={muet ? 'Lire les réponses à voix haute' : 'Ne plus lire les réponses à voix haute'}>
        {muet ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
      </button>
      <button type="button" onClick={onFermer} className={bouton} title="Quitter le mode vocal (Échap)">
        <X className="h-5 w-5" />
      </button>
    </section>
  );
}
