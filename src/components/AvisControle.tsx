import { ShieldAlert } from 'lucide-react';
import type { Controle } from '@/lib/controleEnvoi';

/** Remarques du contrôleur indépendant sur un message arrêté avant envoi. */
export function AvisControle({ controle }: { controle: Controle }) {
  const bloquants = controle.problemes.filter((p) => p.gravite === 'bloquant');
  const autres = controle.problemes.filter((p) => p.gravite !== 'bloquant');
  return (
    <div role="alert" className="rounded-md border border-red-500/40 bg-red-500/5 p-3 text-sm text-fg">
      <p className="flex items-center gap-2 font-semibold text-red-600 dark:text-red-400">
        <ShieldAlert className="h-4 w-4 shrink-0" /> Envoi arrêté par le contrôleur : rien n'est parti
      </p>
      <ul className="mt-2 space-y-2">
        {[...bloquants, ...autres].map((p, i) => (
          <li key={i}>
            {p.extrait && <span className="break-words font-medium">« {p.extrait} » : </span>}
            {p.explication}
            {p.gravite !== 'bloquant' && <span className="text-muted"> (à vérifier, non bloquant)</span>}
            {p.correction && <span className="block text-muted">{p.correction}</span>}
          </li>
        ))}
      </ul>
      {!controle.forcable && <p className="mt-2 text-muted">Corrigez le message pour pouvoir l'envoyer.</p>}
    </div>
  );
}
