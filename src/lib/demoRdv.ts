/**
 * Démo en visio du Studio IA : appels à la fonction `demo-rdv` et libellés.
 *
 * Les créneaux circulent en ISO UTC et s'affichent toujours à l'heure de
 * La Réunion, quel que soit le fuseau du visiteur (c'est dit à l'écran).
 */
import { supabase } from '@/lib/supabase';

export type RdvDemo = {
  prenom: string; debut: string; duree_min: number; statut: 'confirme' | 'annule' | 'honore' | 'absent';
  lien_visio: string; presence_confirmee: boolean; passe: boolean;
};

/** Erreur métier renvoyée par la fonction (`code` : creneau_pris, saisie, introuvable, ferme, refus). */
export class ErreurDemo extends Error {
  constructor(message: string, readonly code: string, readonly donnees: Record<string, unknown> = {}) { super(message); }
}

export async function appelDemo<T>(action: string, corps: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('demo-rdv', { body: { action, ...corps } });
  if (error) throw new ErreurDemo('Service momentanément indisponible.', 'indisponible');
  if (data?.erreur) throw new ErreurDemo(String(data.erreur), String(data.code ?? 'erreur'), data);
  if (data?.error) throw new ErreurDemo(String(data.error), 'erreur');
  return data as T;
}

const FUSEAU = 'Indian/Reunion';
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, ...o });
const JOUR = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' });

/** Clé de regroupement par jour (à La Réunion). */
export const cleJour = (iso: string) => JOUR.format(new Date(iso));
/** « mar. 16 déc. » */
export const libelleJourCourt = (iso: string) => fmt({ weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
/** « 14 h 30 » */
export function libelleHeure(iso: string): string {
  const p = Object.fromEntries(fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${Number(p.hour)} h${p.minute === '00' ? '' : ` ${p.minute}`}`;
}
/** « mardi 16 décembre à 14 h 30 » */
export const libelleCreneau = (iso: string) =>
  `${fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso))} à ${libelleHeure(iso)}`;

/** Créneaux regroupés par jour, dans l'ordre. */
export function parJour(creneaux: string[]): { cle: string; libelle: string; creneaux: string[] }[] {
  const jours: { cle: string; libelle: string; creneaux: string[] }[] = [];
  for (const c of [...creneaux].sort()) {
    const cle = cleJour(c);
    const dernier = jours[jours.length - 1];
    if (dernier?.cle === cle) dernier.creneaux.push(c);
    else jours.push({ cle, libelle: libelleJourCourt(c), creneaux: [c] });
  }
  return jours;
}
