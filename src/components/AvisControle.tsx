import { ShieldAlert } from 'lucide-react';
import type { Controle } from '@/lib/controleEnvoi';

/** Remarques du contrôleur indépendant : message arrêté avant envoi, ou envoyé avec une alerte. */
export function AvisControle({ controle }: { controle: Controle }) {
  const bloquants = controle.problemes.filter((p) => p.gravite === 'bloquant');
  const autres = controle.problemes.filter((p) => p.gravite !== 'bloquant');
  return (
    <div role="alert" className={`rounded-md border p-3 text-sm text-fg ${controle.ok ? 'border-amber-500/40 bg-amber-500/5' : 'border-red-500/40 bg-red-500/5'}`}>
      <p className={`flex items-center gap-2 font-semibold ${controle.ok ? 'text-amber-700 dark:text-amber-400' : 'text-red-600 dark:text-red-400'}`}>
        <ShieldAlert className="h-4 w-4 shrink-0" /> {controle.ok ? 'Message envoyé, à vérifier' : "Envoi arrêté par le contrôleur : rien n'est parti"}
      </p>
      <ul className="mt-2 space-y-2">
        {[...bloquants, ...autres].map((p, i) => (
          <li key={i}>
            {p.extrait && <span className="break-words font-medium">« {p.extrait} » : </span>}
            {p.explication}
            {!controle.ok && p.gravite !== 'bloquant' && <span className="text-muted"> (à vérifier, non bloquant)</span>}
            {p.correction && <span className="block text-muted">{p.correction}</span>}
          </li>
        ))}
      </ul>
      {!controle.forcable && <p className="mt-2 text-muted">Corrigez le message pour pouvoir l'envoyer.</p>}
    </div>
  );
}
