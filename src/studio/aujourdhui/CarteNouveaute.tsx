// Carte « Nouveau dans votre Studio » en tête d'« Aujourd'hui » : la dernière nouveauté pas
// encore vue. « Lire » ouvre la page (qui marque tout comme vu), la croix la referme pour de bon.
import { Link } from 'react-router-dom';
import { Sparkles, X } from 'lucide-react';
import { useNouveautes } from '../useNouveautes';

export default function CarteNouveaute() {
  const { nonLues, marquerVues } = useNouveautes();
  const n = nonLues[0];
  if (!n) return null;
  const autres = nonLues.length - 1;
  return (
    <aside aria-label="Nouveauté du Studio" className="flex items-start gap-3 border border-[#E6DCD2] bg-white px-[18px] py-3.5">
      <Sparkles className="mt-1 h-5 w-5 shrink-0 text-[#B24A0C]" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-xs uppercase tracking-[0.08em] text-[#B24A0C]">Nouveau dans votre Studio</p>
        <p className="mt-0.5 text-base font-semibold">{n.titre}</p>
        <Link to="/studio/nouveautes" className="inline-flex min-h-[44px] items-center text-[15px] font-medium text-[#B24A0C] underline underline-offset-[3px] hover:text-[#17120E]">
          {autres > 0 ? `Lire, avec ${autres} autre${autres > 1 ? 's' : ''} nouveauté${autres > 1 ? 's' : ''}` : "Lire l'explication"}
        </Link>
      </div>
      <button type="button" onClick={() => void marquerVues()} aria-label="Ne plus afficher cette nouveauté"
        className="flex h-11 w-11 shrink-0 items-center justify-center text-[#615850] hover:bg-[#F2ECE4] hover:text-[#17120E]">
        <X className="h-5 w-5" aria-hidden />
      </button>
    </aside>
  );
}
