/**
 * Agenda unifié : types, statuts et heures.
 *
 * Les heures de l'agenda sont celles de La Réunion (UTC+4 toute l'année), quel
 * que soit le fuseau de l'ordinateur : une saisie faite en déplacement ne doit
 * pas décaler le planning de l'équipe.
 */
import type { AgendaStatut, AgendaType, AgendaMotif } from '@/lib/database.types';

export const FAMILLES: { label: string; types: { v: AgendaType; label: string }[] }[] = [
  { label: 'Rendez-vous client', types: [
    { v: 'decouverte', label: 'Découverte' }, { v: 'presentation', label: 'Présentation / démo' },
    { v: 'signature', label: 'Signature' }, { v: 'suivi', label: 'Suivi client' },
  ] },
  { label: 'Interne', types: [{ v: 'reunion', label: 'Réunion' }, { v: 'partenaire', label: 'Partenaire / réseau' }] },
  { label: 'Personnel', types: [{ v: 'absence', label: 'Absence' }, { v: 'rdv_perso', label: 'Rendez-vous perso' }] },
];
export const TYPE_LABELS = Object.fromEntries(FAMILLES.flatMap((f) => f.types.map((t) => [t.v, t.label]))) as Record<AgendaType, string>;
export const estPersonnel = (t: AgendaType) => t === 'absence' || t === 'rdv_perso';
export const estRdvClient = (t: AgendaType) => FAMILLES[0].types.some((x) => x.v === t);

export const STATUTS: { v: AgendaStatut; label: string }[] = [
  { v: 'envisage', label: 'Envisagé' }, { v: 'valide', label: 'Validé' },
  { v: 'realise', label: 'Réalisé' }, { v: 'non_realise', label: 'Non réalisé' },
];
export const MOTIFS: { v: AgendaMotif; label: string }[] = [
  { v: 'client_absent', label: 'Client absent' }, { v: 'annule_client', label: 'Annulé par le client' },
  { v: 'annule_nous', label: 'Annulé par nous' }, { v: 'reporte', label: 'Reporté' },
  { v: 'empechement', label: 'Empêchement' }, { v: 'autre', label: 'Autre' },
];
/** « Non réalisé (Client absent) » */
export const libelleStatut = (statut: AgendaStatut, motif?: AgendaMotif | null) => {
  const m = motif && MOTIFS.find((x) => x.v === motif)?.label;
  return `${STATUTS.find((x) => x.v === statut)?.label ?? statut}${m ? ` (${m})` : ''}`;
};

/** Statuts proposés dans le calendrier : « Réalisé » attend que l'événement ait commencé. */
export const choixStatuts = (debut: string, maintenant = new Date()) => STATUTS.map((s) => ({
  ...s,
  bloque: s.v === 'realise' && new Date(debut) > maintenant ? 'Pas encore commencé' : null,
  ...(s.v === 'non_realise' ? { suite: { titre: 'Pourquoi ?', options: MOTIFS } } : {}),
}));

const DECALAGE_MS = 4 * 3600_000;

/** Instant ISO → Date dont les champs LOCAUX (heure, jour) sont ceux de La Réunion : pour l'affichage seulement. */
export function enReunion(iso: string): Date {
  const d = new Date(new Date(iso).getTime() + DECALAGE_MS);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
}
/** « AAAA-MM-JJTHH:MM » lu à La Réunion → ISO UTC. */
export const deReunion = (local: string) => new Date(`${local.slice(0, 16)}:00+04:00`).toISOString();
/** ISO → valeur d'un champ datetime-local, à l'heure de La Réunion ; vide si absent. */
export const versChamp = (iso: string | null | undefined) =>
  iso ? new Date(new Date(iso).getTime() + DECALAGE_MS).toISOString().slice(0, 16) : '';

/** « AAAA-MM-JJ » décalé de n jours. */
export function jourPlus(jour: string, n: number): string {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Bornes enregistrées : une journée entière va de minuit à minuit, dernier jour compris. */
export function bornes(debut: string, fin: string, journeeEntiere: boolean): { debut: string; fin: string } {
  return journeeEntiere
    ? { debut: deReunion(`${debut.slice(0, 10)}T00:00`), fin: deReunion(`${jourPlus(fin.slice(0, 10), 1)}T00:00`) }
    : { debut: deReunion(debut), fin: deReunion(fin) };
}
