// Studio › Connecteurs › « Choisir les agendas » : agendas du compte connecté (principal,
// secondaires, partagés) que les agents consultent, et celui où ils créent les rendez-vous.
// Sans réglage : l'agenda principal seul. Réglage côté serveur : supabase/functions/studio/agendas.ts.
import { useState } from 'react';
import { CalendarDays, Loader2 } from 'lucide-react';
import { useStudio } from './StudioApp';
import { appel } from './api';
import { Bouton } from './composants';

type Agenda = { id: string; nom: string; principal: boolean; lecture_seule: boolean };
type Reglage = { lus: { id: string; nom: string; lecture_seule: boolean }[]; creation: string | null };
type Etat = { disponibles: Agenda[]; reglage: Reglage | null; max: number };

/** Choix de départ : le réglage enregistré, sinon l'agenda principal seul. */
// eslint-disable-next-line react-refresh/only-export-components
export function choixInitial(e: Pick<Etat, 'disponibles' | 'reglage'>): { lus: string[]; creation: string } {
  const presents = new Set(e.disponibles.map((a) => a.id));
  const principal = e.disponibles.find((a) => a.principal)?.id ?? '';
  if (!e.reglage) return { lus: principal ? [principal] : [], creation: '' };
  return {
    lus: e.reglage.lus.map((a) => a.id).filter((id) => presents.has(id)),
    creation: e.reglage.creation && presents.has(e.reglage.creation) ? e.reglage.creation : '',
  };
}

/** Résumé d'une ligne du réglage en place. */
// eslint-disable-next-line react-refresh/only-export-components
export function resumeReglage(r: Reglage | null): string {
  if (!r) return 'agenda principal';
  return r.lus.length === 1 ? r.lus[0].nom : `${r.lus.length} agendas`;
}

export function AgendasCompte({ compteId, nom }: { compteId: string; nom: string }) {
  const { gerer } = useStudio();
  const [etat, setEtat] = useState<Etat | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const [lus, setLus] = useState<string[]>([]);
  const [creation, setCreation] = useState('');
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState('');

  const recevoir = (e: Etat) => { setEtat(e); const c = choixInitial(e); setLus(c.lus); setCreation(c.creation); };
  const ouvrir = async () => {
    if (ouvert) { setOuvert(false); return; }
    setErreur(''); setOccupe(true);
    try { recevoir(await appel<Etat>('agendas_etat', { compte_id: compteId })); setOuvert(true); }
    catch (e) { setErreur(gerer(e)); } finally { setOccupe(false); }
  };
  const enregistrer = async (corps: Record<string, unknown>) => {
    setErreur(''); setOccupe(true);
    try { recevoir(await appel<Etat>('agendas_enregistrer', { compte_id: compteId, ...corps })); setOuvert(false); }
    catch (e) { setErreur(gerer(e)); } finally { setOccupe(false); }
  };
  const basculer = (a: Agenda) => {
    const coche = lus.includes(a.id);
    if (coche && creation === a.id) setCreation('');
    setLus(coche ? lus.filter((x) => x !== a.id) : [...lus, a.id]);
  };

  const modifiables = (etat?.disponibles ?? []).filter((a) => !a.lecture_seule && lus.includes(a.id));
  return (
    <div className="mt-2 text-xs">
      <button type="button" onClick={ouvrir} disabled={occupe} aria-expanded={ouvert}
        className="flex items-center gap-1.5 rounded-lg px-1 py-0.5 font-medium text-orange-600 hover:bg-orange-50 disabled:opacity-50">
        {occupe && !ouvert ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarDays className="h-3.5 w-3.5" />}
        Choisir les agendas{etat ? ` (${resumeReglage(etat.reglage)})` : ''}
      </button>
      {erreur && <p role="alert" className="mt-1 rounded-lg bg-red-50 px-2 py-1.5 text-red-700">{erreur}</p>}
      {ouvert && etat && (
        <div className="mt-1 rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
          <p className="mb-2 text-neutral-600">Agendas de <span className="font-medium text-neutral-900">{nom}</span> que vos agents consultent :</p>
          {etat.disponibles.length === 0 && <p className="text-neutral-500">Aucun agenda trouvé dans ce compte.</p>}
          <div className="space-y-1.5">
            {etat.disponibles.map((a) => (
              <label key={a.id} className="flex items-center gap-1.5">
                <input type="checkbox" checked={lus.includes(a.id)} onChange={() => basculer(a)} />
                <span className="min-w-0 truncate">{a.nom}</span>
                {a.principal && <span className="shrink-0 text-neutral-400">principal</span>}
                {a.lecture_seule && <span className="shrink-0 text-neutral-400">lecture seule</span>}
              </label>
            ))}
          </div>
          <label className="mt-3 block text-neutral-600">
            Nouveaux rendez-vous créés dans
            <select value={creation} onChange={(e) => setCreation(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-neutral-900">
              <option value="">Agenda principal</option>
              {modifiables.filter((a) => !a.principal).map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}
            </select>
          </label>
          <p className="mt-2 text-neutral-500">
            Un rendez-vous n'est créé qu'après votre validation ; l'agenda visé est indiqué dans la demande. {etat.max} agendas au plus.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Bouton variante="noir" className="px-3 py-1.5" disabled={occupe || lus.length === 0} onClick={() => enregistrer({ lus, creation: creation || null })}>
              {occupe && <Loader2 className="h-4 w-4 animate-spin" />} Enregistrer
            </Bouton>
            {etat.reglage && (
              <button type="button" disabled={occupe} onClick={() => enregistrer({ principal_seul: true })}
                className="rounded-lg px-2 py-1 font-medium text-neutral-600 hover:bg-neutral-100 disabled:opacity-50">
                Revenir à l'agenda principal seul
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
