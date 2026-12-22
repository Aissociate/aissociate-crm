import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { QualiopiCritere } from '@/lib/database.types';
import type { LigneGrille } from '../../../supabase/functions/_shared/qualiopi_referentiel';

function Ligne({ ligne }: { ligne: LigneGrille }) {
  const [ouvert, setOuvert] = useState(false);
  const { indicateur: i, applicable } = ligne;
  return (
    <li className="px-5 py-3">
      <button type="button" onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert} className="flex w-full items-start gap-3 text-left">
        <span className={cn('w-6 shrink-0 text-sm font-semibold', applicable ? 'text-brand-600 dark:text-brand-400' : 'text-muted')}>{i.numero}</span>
        <span className="min-w-0 flex-1">
          <span className={cn('block text-sm', applicable ? 'text-fg' : 'text-muted')}>{i.intitule}</span>
          {ligne.raison && <span className="block text-xs text-muted">{ligne.raison}</span>}
          {ligne.amenagement && <span className="block text-xs text-sky-600 dark:text-sky-400">{ligne.amenagement}</span>}
          {ligne.note && <span className="block text-xs text-muted">{ligne.note}</span>}
        </span>
        {!applicable && <Badge tone="neutral" className="shrink-0">Non applicable</Badge>}
        <ChevronDown className={cn('mt-0.5 h-4 w-4 shrink-0 text-muted transition', ouvert && 'rotate-180')} />
      </button>
      {ouvert && (
        <dl className="mt-3 space-y-2 bg-surface-2 p-4 text-xs text-muted">
          <div><dt className="font-semibold text-fg">Exigence</dt><dd>{i.exigence}</dd></div>
          <div><dt className="font-semibold text-fg">Exemples de preuves</dt><dd>{i.preuves}</dd></div>
          <div>
            <dt className="font-semibold text-fg">En cas d'écart</dt>
            <dd>{i.mineure ? `Mineure : ${i.mineure} Sinon majeure.` : 'Toujours une non-conformité majeure, même si l\'écart est partiel.'}</dd>
          </div>
        </dl>
      )}
    </li>
  );
}

/** Grille de l'audit, critère par critère, déduite du cadrage. */
export function GrilleIndicateurs({ grille, criteres }: { grille: LigneGrille[]; criteres: QualiopiCritere[] }) {
  return (
    <div className="space-y-4">
      {[1, 2, 3, 4, 5, 6, 7].map((n) => {
        const lignes = grille.filter((l) => l.indicateur.critere === n);
        return (
          <section key={n} className="card">
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
              <h3 className="text-sm font-semibold text-fg">Critère {n}{criteres.find((c) => c.numero === n) ? ` : ${criteres.find((c) => c.numero === n)?.libelle}` : ''}</h3>
              <span className="shrink-0 text-xs text-muted">{lignes.filter((l) => l.applicable).length} sur {lignes.length}</span>
            </div>
            <ul className="divide-y divide-line">{lignes.map((l) => <Ligne key={l.indicateur.numero} ligne={l} />)}</ul>
          </section>
        );
      })}
    </div>
  );
}
