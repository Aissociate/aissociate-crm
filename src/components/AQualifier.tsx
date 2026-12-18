import type { MouseEvent } from 'react';
import { Check } from 'lucide-react';
import { Button, EmptyState, Modal } from '@/components/ui';
import { estDemoSite, TYPE_LABELS, versChamp } from '@/lib/agenda';
import type { AgendaLigne, AgendaType } from '@/lib/database.types';

const quand = (l: AgendaLigne) => {
  const d = versChamp(l.debut);
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11)}`;
};

/** Ce dont l'heure est passée sans qu'on sache si cela a eu lieu. */
export default function AQualifier({ lignes, nomsDe, onRealise, onAutre, onOuvrir, onClose }: {
  lignes: AgendaLigne[];
  nomsDe: (l: AgendaLigne) => string;
  onRealise: (l: AgendaLigne) => void;
  /** Ouvre le menu des statuts au point cliqué. */
  onAutre: (ev: MouseEvent, l: AgendaLigne) => void;
  onOuvrir: (l: AgendaLigne) => void;
  onClose: () => void;
}) {
  return (
    <Modal open onClose={onClose} wide title={`À qualifier (${lignes.length})`}>
      <p className="mb-3 text-sm text-muted">L'heure est passée : est-ce que cela a eu lieu ? Les six derniers mois sont affichés, les absences n'y sont pas.</p>
      {lignes.length === 0 ? <EmptyState title="Tout est à jour" message="Aucun rendez-vous ni aucune session en attente d'issue." /> : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {lignes.map((l) => (
            <li key={`${l.source}-${l.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
              <span className="w-32 shrink-0 text-sm tabular-nums text-muted">{quand(l)}</span>
              <button type="button" onClick={() => onOuvrir(l)} className="min-w-[180px] flex-1 text-left">
                <span className="block text-sm font-medium text-fg hover:underline">{l.contact_nom ?? l.titre}</span>
                <span className="block text-xs text-muted">
                  {[l.source === 'session' ? 'Formation' : l.type === 'rdv' ? 'Rendez-vous' : TYPE_LABELS[l.type as AgendaType] ?? 'Appel', l.contact_nom && l.titre, nomsDe(l)].filter(Boolean).join(' · ')}
                </span>
              </button>
              {estDemoSite(l) ? (
                <Button variant="secondary" onClick={() => onOuvrir(l)}>Venu ou absent : voir la fiche</Button>
              ) : (
                <>
                  <Button variant="secondary" onClick={() => onRealise(l)}><Check className="h-4 w-4" /> {l.source === 'action' ? 'Fait' : 'Réalisé'}</Button>
                  {l.source !== 'action' && <Button variant="ghost" onClick={(ev) => onAutre(ev, l)}>Autre…</Button>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
