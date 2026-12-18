import { useState } from 'react';
import { Button, Field, Modal } from '@/components/ui';
import { fullName } from '@/lib/utils';
import type { ActionACaser } from '@/lib/agenda';

/** Choix de l'heure d'un appel ou d'une tâche, sans glisser-déposer (clavier, téléphone). */
export default function PlacerAction({ action, personnes, profil, onPlacer, onClose }: {
  action: ActionACaser;
  /** Personnes à qui l'action peut être confiée. */
  personnes: { id: string; nom: string }[];
  profil: string;
  onPlacer: (profil: string, heure: string, duree: number) => void;
  onClose: () => void;
}) {
  const [heure, setHeure] = useState('');
  const [duree, setDuree] = useState(action.duree_min ?? 15);
  const [qui, setQui] = useState(profil);
  const durees = [...new Set([15, 30, 45, 60, 90, 120, duree])].sort((a, b) => a - b);
  return (
    <Modal open onClose={onClose} title={action.contacts ? fullName(action.contacts.prenom, action.contacts.nom) : 'Choisir l\'heure'}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Annuler</Button>
        <Button disabled={!heure || !qui} onClick={() => onPlacer(qui, heure, duree)}>Placer</Button>
      </>}>
      <p className="mb-4 text-sm text-muted">{action.description}</p>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Heure" required><input className="input" type="time" step={900} value={heure} onChange={(e) => setHeure(e.target.value)} /></Field>
        <Field label="Durée"><select className="input" value={duree} onChange={(e) => setDuree(Number(e.target.value))}>
          {durees.map((d) => <option key={d} value={d}>{d} min</option>)}
        </select></Field>
        <div className="col-span-2"><Field label="Pour"><select className="input" value={qui} onChange={(e) => setQui(e.target.value)}>
          {personnes.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
        </select></Field></div>
      </div>
    </Modal>
  );
}
