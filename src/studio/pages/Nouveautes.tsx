// « Nouveautés » : ce qui a changé dans le Studio, expliqué au client (contenu : ../nouveautes.ts).
// Ouvrir la page marque tout comme vu ; les entrées nouvelles à l'arrivée gardent leur
// pastille « Nouveau » le temps de la visite.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dateNouveaute, NOUVEAUTES } from '../nouveautes';
import { useNouveautes } from '../useNouveautes';

export default function Nouveautes() {
  const { nonLues, marquerVues } = useNouveautes();
  const [nouvelles] = useState(() => new Set(nonLues.map((n) => n.id)));
  useEffect(() => { void marquerVues(); }, [marquerVues]);

  return (
    <div className="flex max-w-[760px] flex-col gap-7 text-[17px] leading-normal text-[#17120E]">
      <header className="flex flex-col gap-2">
        <h1 className="text-[clamp(28px,3.2vw,38px)] font-extrabold leading-[1.08] tracking-[-0.03em]">Nouveautés</h1>
        <p className="text-base text-[#615850]">Ce qui a changé dans votre Studio, et comment vous en servir.</p>
      </header>
      {NOUVEAUTES.length === 0 && <p className="text-[15px] text-[#615850]">Aucune nouveauté pour l'instant.</p>}
      <ol className="flex flex-col gap-4">
        {NOUVEAUTES.map((n) => (
          <li key={n.id}>
            <article className="flex flex-col gap-3 border border-[#E6DCD2] bg-white p-[22px]">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs uppercase tracking-[0.08em] text-[#615850]">
                <time dateTime={n.date}>{dateNouveaute(n.date)}</time>
                {nouvelles.has(n.id) && <span className="bg-[#EA6A1E] px-2 py-0.5 font-bold text-[#17120E]">Nouveau</span>}
                {n.demande && <span className="border border-[#E6DCD2] px-2 py-0.5 text-[#B24A0C]">À votre demande</span>}
              </p>
              <h2 className="text-[21px] font-bold leading-snug">{n.titre}</h2>
              {n.texte.map((p) => <p key={p} className="text-base leading-[1.55]">{p}</p>)}
              {n.lien && (
                <Link to={n.lien.to} className="inline-flex min-h-[44px] items-center self-start text-[15px] font-medium text-[#B24A0C] underline underline-offset-[3px] hover:text-[#17120E]">
                  {n.lien.label}
                </Link>
              )}
            </article>
          </li>
        ))}
      </ol>
    </div>
  );
}
