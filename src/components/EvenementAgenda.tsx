import { useState } from 'react';
import { format } from 'date-fns';
import { Trash2, Video } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Field, Modal } from '@/components/ui';
import { fullName } from '@/lib/utils';
import { genererLienVisio, lienVisioValide } from '@/lib/visio';
import {
  FAMILLES, MOTIFS, STATUTS, TYPE_LABELS, bornes, enReunion, estPersonnel, estRdvClient, jourPlus, versChamp, vraiConflit,
} from '@/lib/agenda';
import type { AgendaCanal, AgendaEvenement, AgendaMotif, AgendaStatut, AgendaType, Contact, Profile } from '@/lib/database.types';

/** « AAAA-MM-JJTHH:MM » une heure plus tard. */
const uneHeureApres = (debut: string) => new Date(new Date(`${debut}:00Z`).getTime() + 3600_000).toISOString().slice(0, 16);

type Form = {
  type: AgendaType; titre: string; debut: string; fin: string; journee: boolean;
  profile_id: string; participants: string[]; contact_id: string;
  canal: AgendaCanal | ''; lieu: string; lien_visio: string;
  statut: AgendaStatut; motif: AgendaMotif | ''; motif_detail: string; notes: string;
};

/** Ce que l'on sait déjà d'un nouvel événement : type choisi, créneau et colonne cliqués. */
export type DefautEvenement = { type?: AgendaType; heure?: string; profil?: string };

function formInitial(e: AgendaEvenement | null, jour: string, moi: string, defaut: DefautEvenement = {}): Form {
  if (!e) {
    const debut = `${jour}T${defaut.heure ?? '09:00'}`;
    return {
      type: defaut.type ?? 'decouverte', titre: '', debut, fin: uneHeureApres(debut),
      journee: defaut.type === 'absence' && !defaut.heure,
      profile_id: defaut.profil ?? moi, participants: [], contact_id: '', canal: '', lieu: '', lien_visio: '',
      statut: 'valide', motif: '', motif_detail: '', notes: '',
    };
  }
  const fin = versChamp(e.fin);
  return {
    type: e.type, titre: e.titre, debut: versChamp(e.debut), journee: e.journee_entiere,
    // Journée entière : la fin enregistrée est minuit le lendemain ; on affiche le dernier jour.
    fin: e.journee_entiere ? `${jourPlus(fin.slice(0, 10), -1)}T17:00` : fin,
    profile_id: e.profile_id, participants: e.participants, contact_id: e.contact_id ?? '',
    canal: e.canal ?? '', lieu: e.lieu ?? '', lien_visio: e.lien_visio ?? '',
    statut: e.statut, motif: e.motif ?? '', motif_detail: e.motif_detail ?? '', notes: e.notes ?? '',
  };
}

/** Création, modification et issue d'un rendez-vous, d'une réunion ou d'une absence. */
export default function EvenementAgenda({ initial, defaut, reporter = false, jour, moi, isManager, profils, contacts, onClose, onSaved }: {
  /** Événement à modifier ; null = création le `jour` (AAAA-MM-JJ). */
  initial: AgendaEvenement | null;
  defaut?: DefautEvenement;
  /** Ouvre la fiche prête pour un report : il reste à choisir la nouvelle date. */
  reporter?: boolean;
  jour: string;
  moi: string;
  isManager: boolean;
  profils: Profile[];
  contacts: Contact[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState<Form>(() => ({
    ...formInitial(initial, jour, moi, defaut), ...(reporter ? { statut: 'non_realise', motif: 'reporte' } as const : {}),
  }));
  const [occupe, setOccupe] = useState(false);
  const set = (v: Partial<Form>) => setF((p) => ({ ...p, ...v }));

  const modifiable = !initial || isManager || initial.profile_id === moi;
  const perso = estPersonnel(f.type);
  const client = estRdvClient(f.type);
  // Reporter un événement encore ouvert : les dates saisies deviennent celles du nouveau.
  const report = !!initial && (initial.statut === 'envisage' || initial.statut === 'valide')
    && f.statut === 'non_realise' && f.motif === 'reporte';
  const actifs = profils.filter((p) => (p.actif && p.approved) || p.id === f.profile_id);

  /** Vrai s'il n'y a pas de chevauchement, ou si l'utilisateur l'accepte. */
  const conflitsAcceptes = async (b: { debut: string; fin: string }) => {
    const { data: tous, error } = await supabase.rpc('agenda_conflits', {
      p_profils: [f.profile_id, ...(perso ? [] : f.participants)], p_debut: b.debut, p_fin: b.fin, p_sauf: initial?.id ?? null,
    });
    if (error) return confirm(`Disponibilités non vérifiées (${error.message}). Enregistrer quand même ?`);
    const data = (tous ?? []).filter((c) => vraiConflit(c, b.debut, b.fin));
    if (!data.length) return true;
    const liste = data.slice(0, 5).map((c) => `• ${format(enReunion(c.debut), 'dd/MM HH:mm')} ${c.titre}${c.statut === 'envisage' ? ' (envisagé)' : ''}`);
    return confirm(`Ce créneau est déjà occupé :\n${liste.join('\n')}\n\nEnregistrer quand même ?`);
  };

  const enregistrer = async () => {
    const b = bornes(f.debut, f.fin, f.journee);
    const lien = f.canal === 'visio' && !perso ? f.lien_visio.trim() : '';
    if (b.fin <= b.debut) { alert('La fin doit être après le début.'); return; }
    if (f.statut === 'non_realise' && !f.motif) { alert("Indiquez pourquoi cela n'a pas eu lieu."); return; }
    if (f.statut === 'realise' && new Date(b.debut) > new Date()) { alert('Un événement à venir ne peut pas être déjà réalisé.'); return; }
    if (report && new Date(b.debut).getTime() === new Date(initial.debut).getTime()) { alert('Choisissez la nouvelle date du report.'); return; }
    if (lien && !lienVisioValide(lien)) { alert('Le lien de visio doit commencer par https://'); return; }
    setOccupe(true);
    try {
      const ouvert = report || f.statut === 'envisage' || f.statut === 'valide';
      if (ouvert && !(await conflitsAcceptes(b))) return;
      if (report) {
        const { error } = await supabase.rpc('agenda_reporter', {
          p_id: initial.id, p_debut: b.debut, p_fin: b.fin, p_detail: f.motif_detail || null,
        });
        if (error) { alert(error.message); return; }
      } else {
        const clos = f.statut === 'non_realise';
        const ligne = {
          type: f.type, titre: f.titre.trim() || TYPE_LABELS[f.type], ...b, journee_entiere: f.journee,
          profile_id: f.profile_id, participants: perso ? [] : f.participants.filter((p) => p !== f.profile_id),
          contact_id: client ? f.contact_id || null : null, canal: perso ? null : f.canal || null,
          lieu: f.lieu.trim() || null, lien_visio: lien || null,
          statut: f.statut, motif: clos ? f.motif || null : null,
          motif_detail: clos ? f.motif_detail.trim() || null : null, notes: f.notes.trim() || null,
        };
        const { data, error } = initial
          ? await supabase.from('agenda_evenements').update(ligne).eq('id', initial.id).select('id')
          : await supabase.from('agenda_evenements').insert(ligne).select('id');
        if (error || !data?.length) { alert(`Non enregistré : ${error?.message ?? 'cet événement ne vous appartient pas.'}`); return; }
      }
      onSaved();
    } finally {
      setOccupe(false);
    }
  };

  const supprimer = async () => {
    if (!initial || !confirm("Supprimer définitivement cet événement ? S'il n'a pas eu lieu, choisissez plutôt « Non réalisé » pour en garder la trace.")) return;
    const { data, error } = await supabase.from('agenda_evenements').delete().eq('id', initial.id).select('id');
    if (error || !data?.length) { alert(`Non supprimé : ${error?.message ?? 'cet événement ne vous appartient pas.'}`); return; }
    onSaved();
  };

  const changerType = (type: AgendaType) => set({ type, ...(!initial ? { journee: type === 'absence' } : {}) });
  /** La fin suit le début quand elle passerait avant lui (une heure plus tard). */
  const changerDebut = (debut: string) => {
    if (!debut || f.fin > debut) { set({ debut }); return; }
    set({ debut, fin: uneHeureApres(debut) });
  };
  const changerCanal = (canal: AgendaCanal | '') => set({
    canal, ...(canal === 'visio' && !f.lien_visio ? { lien_visio: genererLienVisio(f.titre || TYPE_LABELS[f.type]) } : {}),
  });
  const typeChamp = f.journee ? 'date' : 'datetime-local';
  const salle = lienVisioValide(f.lien_visio);

  return (
    <Modal open onClose={onClose} wide title={initial ? TYPE_LABELS[initial.type] : 'Nouveau rendez-vous ou absence'}
      footer={
        <>
          {initial && modifiable && <Button variant="danger" className="mr-auto" onClick={() => void supprimer()}><Trash2 className="h-4 w-4" /> Supprimer</Button>}
          <Button variant="secondary" onClick={onClose}>Fermer</Button>
          {modifiable && (
            <Button disabled={occupe || !f.debut || !f.fin} onClick={() => void enregistrer()}>
              {occupe ? 'Enregistrement…' : report ? 'Reporter' : 'Enregistrer'}
            </Button>
          )}
        </>
      }>
      <fieldset disabled={!modifiable} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Type" required><select className="input" value={f.type} onChange={(e) => changerType(e.target.value as AgendaType)}>
          {FAMILLES.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.types.map((t) => <option key={t.v} value={t.v}>{t.label}</option>)}
            </optgroup>
          ))}
        </select></Field>
        <Field label="Titre" hint={perso ? 'Visible par vous et les responsables ; vos collègues voient « Indisponible ».' : undefined}>
          <input className="input" value={f.titre} placeholder={TYPE_LABELS[f.type]} onChange={(e) => set({ titre: e.target.value })} />
        </Field>
        <Field label="Pour"><select className="input" value={f.profile_id} disabled={!isManager} onChange={(e) => set({ profile_id: e.target.value })}>
          {actifs.map((p) => <option key={p.id} value={p.id}>{fullName(p.prenom, p.nom)}</option>)}
        </select></Field>
        {client ? (
          <Field label="Contact"><select className="input" value={f.contact_id} onChange={(e) => set({ contact_id: e.target.value })}>
            <option value="">—</option>
            {contacts.map((c) => <option key={c.id} value={c.id}>{fullName(c.prenom, c.nom)}</option>)}
          </select></Field>
        ) : <div className="hidden sm:block" />}

        <label className="flex items-center gap-2 text-sm text-fg sm:col-span-2">
          <input type="checkbox" checked={f.journee} onChange={(e) => set({ journee: e.target.checked })} /> Journée entière
        </label>
        <Field label={report ? 'Nouveau début' : 'Début'} required>
          <input className="input" type={typeChamp} value={f.journee ? f.debut.slice(0, 10) : f.debut}
            onChange={(e) => changerDebut(f.journee && e.target.value ? `${e.target.value}T09:00` : e.target.value)} />
        </Field>
        <Field label={report ? 'Nouvelle fin' : 'Fin'} required hint="Heure de La Réunion">
          <input className="input" type={typeChamp} value={f.journee ? f.fin.slice(0, 10) : f.fin}
            onChange={(e) => set({ fin: f.journee && e.target.value ? `${e.target.value}T17:00` : e.target.value })} />
        </Field>

        {!perso && (
          <>
            <Field label="Comment"><select className="input" value={f.canal} onChange={(e) => changerCanal(e.target.value as AgendaCanal | '')}>
              <option value="">—</option><option value="sur_place">Sur place</option>
              <option value="visio">Visio</option><option value="telephone">Téléphone</option>
            </select></Field>
            {f.canal === 'visio' ? (
              <Field label="Lien de visio"><div className="flex gap-2">
                <input className="input min-w-0 flex-1" type="url" value={f.lien_visio} onChange={(e) => set({ lien_visio: e.target.value })} />
                {salle && <a className="btn-secondary" href={salle} target="_blank" rel="noopener noreferrer" title="Ouvrir la salle"><Video className="h-4 w-4" /></a>}
              </div></Field>
            ) : (
              <Field label="Lieu"><input className="input" value={f.lieu} onChange={(e) => set({ lieu: e.target.value })} /></Field>
            )}
            <div className="sm:col-span-2">
              <span className="label">Avec (collègues)</span>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {actifs.filter((p) => p.id !== f.profile_id).map((p) => (
                  <label key={p.id} className="flex items-center gap-1.5 text-sm text-fg">
                    <input type="checkbox" checked={f.participants.includes(p.id)}
                      onChange={(e) => set({ participants: e.target.checked ? [...f.participants, p.id] : f.participants.filter((x) => x !== p.id) })} />
                    {fullName(p.prenom, p.nom)}
                  </label>
                ))}
              </div>
            </div>
          </>
        )}

        <Field label="Statut"><select className="input" value={f.statut} onChange={(e) => set({ statut: e.target.value as AgendaStatut })}>
          {STATUTS.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
        </select></Field>
        {f.statut === 'non_realise' && (
          <>
            <Field label="Pourquoi ?" required
              hint={report ? 'Indiquez la nouvelle date ci-dessus : un nouvel événement « envisagé » sera créé.' : undefined}>
              <select className="input" value={f.motif} onChange={(e) => set({ motif: e.target.value as AgendaMotif | '' })}>
                <option value="">Choisir…</option>
                {MOTIFS.map((m) => <option key={m.v} value={m.v}>{m.label}</option>)}
              </select>
            </Field>
            <div className="sm:col-span-2"><Field label="Précision">
              <input className="input" value={f.motif_detail} onChange={(e) => set({ motif_detail: e.target.value })} />
            </Field></div>
          </>
        )}
        <div className="sm:col-span-2"><Field label="Notes">
          <textarea className="input" rows={2} value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field></div>
      </fieldset>
    </Modal>
  );
}
