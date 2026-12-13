import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Loader2 } from 'lucide-react';
import { appelDemo, cleJour, libelleCreneau, libelleHeure, parJour } from '@/lib/demoRdv';

/**
 * Choix du créneau de la démo en visio : un jour, puis une heure.
 *
 * `creneaux` permet au parent de fournir la liste (page de gestion, liste
 * rafraîchie après un « créneau pris ») ; sinon le composant la charge.
 * `onIndisponible` prévient le parent quand la liste ne peut pas être chargée :
 * le formulaire retombe alors sur une simple demande de rappel.
 */
export default function ChoixCreneauDemo({ valeur, onChange, creneaux, onIndisponible }: {
  valeur: string | null;
  onChange: (debut: string | null) => void;
  creneaux?: string[];
  onIndisponible?: () => void;
}) {
  const [charges, setCharges] = useState<string[] | null>(creneaux ?? null);
  const [echec, setEchec] = useState(false);
  const [jour, setJour] = useState<string | null>(null);

  useEffect(() => { if (creneaux) setCharges(creneaux); }, [creneaux]);
  useEffect(() => {
    if (creneaux) return;
    let actif = true;
    appelDemo<{ creneaux: string[] }>('creneaux')
      .then((r) => { if (actif) setCharges(r.creneaux ?? []); })
      .catch(() => { if (actif) { setEchec(true); onIndisponible?.(); } });
    return () => { actif = false; };
    // Chargement unique : `onIndisponible` n'a pas à relancer la requête.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const jours = useMemo(() => parJour(charges ?? []).slice(0, 10), [charges]);
  const jourActif = jours.find((j) => j.cle === (jour ?? (valeur ? cleJour(valeur) : null))) ?? jours[0];

  // Le créneau choisi a disparu de la liste (pris entre-temps) : on le retire.
  useEffect(() => {
    if (valeur && charges && !charges.includes(valeur)) onChange(null);
  }, [valeur, charges, onChange]);

  if (echec) return null;
  if (!charges) {
    return <p className="flex items-center gap-2 text-sm text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> Chargement des créneaux…</p>;
  }
  if (!jours.length) {
    return <p className="text-sm text-neutral-600">Aucun créneau libre dans les prochains jours : laissez vos coordonnées, nous vous rappelons pour fixer la date.</p>;
  }

  return (
    <fieldset>
      <legend className="mb-2 flex items-center gap-2 text-sm font-medium">
        <CalendarDays className="h-4 w-4 text-orange-600" /> Choisissez votre créneau de démo
      </legend>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Jour">
        {jours.map((j) => {
          const on = j.cle === jourActif.cle;
          return (
            <button key={j.cle} type="button" aria-pressed={on} onClick={() => setJour(j.cle)}
              className={`shrink-0 rounded-xl border px-3 py-2 text-sm transition-colors ${on ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400'}`}>
              {j.libelle}
            </button>
          );
        })}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-4" role="group" aria-label="Heure">
        {jourActif.creneaux.map((c) => {
          const on = c === valeur;
          return (
            <button key={c} type="button" aria-pressed={on} onClick={() => onChange(on ? null : c)}
              className={`rounded-xl border py-2 text-sm font-medium tabular-nums transition-colors ${on ? 'border-orange-500 bg-orange-500 text-neutral-950' : 'border-neutral-200 bg-neutral-50 text-neutral-800 hover:border-neutral-400 hover:bg-white'}`}>
              {libelleHeure(c)}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-neutral-500" aria-live="polite">
        {valeur ? <>Créneau choisi : <b className="text-neutral-800">{libelleCreneau(valeur)}</b> (heure de La Réunion).</> : 'Heures de La Réunion. 20 minutes, en visio, sans installation.'}
      </p>
    </fieldset>
  );
}
