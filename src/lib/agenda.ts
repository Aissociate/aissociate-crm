/**
 * Agenda unifié : types, statuts et heures.
 *
 * Les heures de l'agenda sont celles de La Réunion (UTC+4 toute l'année), quel
 * que soit le fuseau de l'ordinateur : une saisie faite en déplacement ne doit
 * pas décaler le planning de l'équipe.
 */
import type { AgendaLigne, AgendaStatut, AgendaType, AgendaMotif, ContactAction } from '@/lib/database.types';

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

/** Jour courant à La Réunion (AAAA-MM-JJ). */
export const aujourdhuiReunion = () => versChamp(new Date().toISOString()).slice(0, 10);

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** 555 → « 09:15 ». */
export const enHeure = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/**
 * Place d'un élément dans la journée, en minutes depuis minuit. `null` : journée
 * entière. Une formation de plusieurs jours revient chaque jour aux mêmes heures ;
 * un rendez-vous à cheval sur deux jours est coupé à minuit.
 */
export function creneauDuJour(l: Pick<AgendaLigne, 'source' | 'debut' | 'fin' | 'journee_entiere'>, jour: string): { debut: number; fin: number } | null {
  if (l.journee_entiere) return null;
  const d = versChamp(l.debut), f = versChamp(l.fin);
  const hd = minutes(d.slice(11)), hf = minutes(f.slice(11));
  if (l.source === 'session' && hf > hd) return { debut: hd, fin: hf };
  const debut = d.slice(0, 10) < jour ? 0 : hd;
  const fin = f.slice(0, 10) > jour ? 1440 : hf;
  return debut === 0 && fin === 1440 ? null : { debut, fin: Math.max(fin, debut + 5) };
}

/** Répartit côte à côte les éléments qui se chevauchent : rang dans la colonne et nombre de rangs. */
export function repartir<T extends { debut: number; fin: number }>(blocs: T[]): (T & { rang: number; rangs: number })[] {
  const tries = [...blocs].sort((a, b) => a.debut - b.debut || b.fin - a.fin);
  const sortie: (T & { rang: number; rangs: number })[] = [];
  let groupe: (T & { rang: number; rangs: number })[] = [];
  let fins: number[] = [];
  const clore = () => { groupe.forEach((b) => { b.rangs = fins.length; }); sortie.push(...groupe); groupe = []; fins = []; };
  for (const b of tries) {
    if (fins.length && b.debut >= Math.max(...fins)) clore();
    let rang = fins.findIndex((f) => f <= b.debut);
    if (rang < 0) rang = fins.length;
    fins[rang] = b.fin;
    groupe.push({ ...b, rang, rangs: 1 });
  }
  clore();
  return sortie;
}

/** Nom du jour férié à La Réunion, ou null. */
export function jourFerie(jour: string): string | null {
  const FIXES: Record<string, string> = {
    '01-01': "Jour de l'an", '05-01': 'Fête du Travail', '05-08': 'Victoire de 1945', '07-14': 'Fête nationale',
    '08-15': 'Assomption', '11-01': 'Toussaint', '11-11': 'Armistice', '12-20': "Abolition de l'esclavage", '12-25': 'Noël',
  };
  const fixe = FIXES[jour.slice(5)];
  if (fixe) return fixe;
  // Dimanche de Pâques (algorithme grégorien anonyme).
  const y = Number(jour.slice(0, 4));
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  const paques = `${y}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
  return jour === jourPlus(paques, 1) ? 'Lundi de Pâques' : jour === jourPlus(paques, 39) ? 'Ascension'
    : jour === jourPlus(paques, 50) ? 'Lundi de Pentecôte' : null;
}

/** Action d'une fiche contact, telle que la lit la colonne « À caser ». */
export type ActionACaser = Pick<ContactAction, 'id' | 'contact_id' | 'date_action' | 'heure_action' | 'type' | 'description' | 'auteur_id' | 'assigne_a' | 'duree_min' | 'heure_ferme'>
  & { contacts: { nom: string; prenom: string | null; telephone: string | null; responsable_id: string | null; owner_id: string | null } | null };
/** Personne chargée de l'action (même règle que `agenda_periode`). */
export const chargeDe = (a: ActionACaser) => a.assigne_a ?? a.contacts?.responsable_id ?? a.contacts?.owner_id ?? a.auteur_id;
/** Sans heure convenue, donc à caser. Un rendez-vous à l'heure, ou le double d'une session, n'en est pas. */
export const estACaser = (a: ActionACaser) =>
  !(a.heure_action && (a.type === 'rdv' || a.heure_ferme)) && !(a.type === 'rdv' && a.description.startsWith('Session — '));
/** Démo réservée sur le site : son horaire et son issue se gèrent depuis la fiche contact. */
export const estDemoSite = (l: AgendaLigne) => l.source === 'action' && l.type === 'presentation';

/**
 * `agenda_conflits` compare des périodes continues : une formation du lundi au
 * mercredi y occupe aussi les soirées. On ne garde que les chevauchements réels,
 * jour par jour.
 */
export function vraiConflit(c: { source: string; debut: string; fin: string }, debut: string, fin: string): boolean {
  if (c.source !== 'session') return true;
  const s = { source: 'session' as const, debut: c.debut, fin: c.fin, journee_entiere: false };
  const voulu = { source: 'evenement' as const, debut, fin, journee_entiere: false };
  const dernier = [versChamp(c.fin), versChamp(fin)].sort()[0].slice(0, 10);
  for (let j = [versChamp(c.debut), versChamp(debut)].sort()[1].slice(0, 10); j <= dernier; j = jourPlus(j, 1)) {
    // Fin à minuit pile : le jour suivant n'est pas occupé.
    if (deReunion(`${j}T00:00`) >= new Date(fin).toISOString()) break;
    const a = creneauDuJour(s, j), b = creneauDuJour(voulu, j);
    if (!a || !b || (a.debut < b.fin && b.debut < a.fin)) return true;
  }
  return false;
}
