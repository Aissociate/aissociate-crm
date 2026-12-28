// Fichiers joints au prochain message de l'assistant : état de l'envoi et de la
// lecture par l'IA, avec retrait possible avant l'envoi.
import { FileText, TriangleAlert, X } from 'lucide-react';
import { Spinner } from '@/components/ui';
import type { FichierJoint } from '@/hooks/useFichiersAssistant';

export default function FichiersAssistant({ fichiers, onRetirer }: { fichiers: FichierJoint[]; onRetirer: (f: FichierJoint) => void }) {
  if (!fichiers.length) return null;
  return (
    <ul className="mx-auto flex w-full max-w-3xl flex-wrap gap-2 border-t border-line px-3 py-2" aria-label="Fichiers joints">
      {fichiers.map((f) => (
        <li key={f.cle} title={f.detail ?? f.nom}
          className={`flex max-w-full items-center gap-2 rounded-lg border bg-surface px-2 py-1 text-sm ${f.etat === 'erreur' ? 'border-red-500/40' : 'border-line'}`}>
          {f.etat === 'erreur' ? <TriangleAlert className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            : f.etat === 'pret' ? <FileText className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" />
              : <Spinner className="h-4 w-4 shrink-0" />}
          <span className="min-w-0">
            <span className="block max-w-[14rem] truncate text-fg">{f.nom}</span>
            <span className={`block max-w-[14rem] truncate text-xs ${f.etat === 'erreur' ? 'text-red-600 dark:text-red-400' : 'text-muted'}`}>
              {f.etat === 'envoi' ? 'Envoi…' : f.etat === 'lecture' ? 'Lecture par l\'IA…' : f.detail ?? 'Lu'}
            </span>
          </span>
          <button type="button" onClick={() => onRetirer(f)} aria-label={`Retirer ${f.nom}`}
            className="rounded p-1 text-muted hover:text-red-600"><X className="h-4 w-4" /></button>
        </li>
      ))}
    </ul>
  );
}
