// Démo en visio du Studio IA : créneaux proposés, libellés et invitation d'agenda.
//
// Module pur (aucun import Deno) : la fonction `demo-rdv` s'en sert pour
// proposer les créneaux et vérifier celui que le visiteur renvoie.
//
// Les heures d'ouverture sont exprimées à La Réunion (UTC+4, sans heure d'été) ;
// les créneaux circulent en ISO UTC. Réglages modifiables sans redéploiement :
// table `parametres`, clé `demo_rdv` (toutes les clés sont facultatives).

export type ReglagesDemo = {
  /** Jours ouverts (0 = dimanche … 6 = samedi). */
  jours: number[];
  /** Plages horaires « HH:MM » à La Réunion. */
  plages: [string, string][];
  /** Écart entre deux créneaux, en minutes. */
  pas_min: number;
  /** Durée annoncée de la démo, en minutes. */
  duree_min: number;
  /** Délai minimal entre la réservation et le rendez-vous, en heures. */
  delai_heures: number;
  /** Nombre de jours proposés à partir d'aujourd'hui. */
  horizon_jours: number;
  /** Dates fermées « AAAA-MM-JJ » (congés, jours fériés mobiles…). */
  fermes: string[];
};

export const REGLAGES_DEFAUT: ReglagesDemo = {
  jours: [1, 2, 3, 4, 5],
  plages: [["09:00", "12:00"], ["14:00", "17:00"]],
  pas_min: 30,
  duree_min: 20,
  delai_heures: 4,
  horizon_jours: 14,
  fermes: [],
};

/** Jours fériés à date fixe (« MM-JJ »), 20 décembre réunionnais compris. Les fériés mobiles vont dans `fermes`. */
const FERIES_FIXES = new Set(["01-01", "05-01", "05-08", "07-14", "08-15", "11-01", "11-11", "12-20", "12-25"]);

const DECALAGE_MS = 4 * 3600_000; // La Réunion = UTC+4 toute l'année
const HEURE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const minutes = (hhmm: string) => { const m = HEURE.exec(hhmm)!; return Number(m[1]) * 60 + Number(m[2]); };
const borne = (v: unknown, min: number, max: number, defaut: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : defaut;
};

/** Réglages lus en base, complétés et bornés : une valeur absurde retombe sur le défaut. */
export function reglagesDemo(v: unknown): ReglagesDemo {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const d = REGLAGES_DEFAUT;
  const jours = Array.isArray(o.jours) ? o.jours.map(Number).filter((j) => Number.isInteger(j) && j >= 0 && j <= 6) : [];
  const plages = (Array.isArray(o.plages) ? o.plages : []).filter((p): p is [string, string] =>
    Array.isArray(p) && p.length === 2 && HEURE.test(String(p[0])) && HEURE.test(String(p[1])) && minutes(p[0]) < minutes(p[1]));
  return {
    jours: jours.length ? jours : d.jours,
    plages: plages.length ? plages : d.plages,
    pas_min: borne(o.pas_min, 10, 240, d.pas_min),
    duree_min: borne(o.duree_min, 10, 240, d.duree_min),
    delai_heures: borne(o.delai_heures, 0, 168, d.delai_heures),
    horizon_jours: borne(o.horizon_jours, 1, 60, d.horizon_jours),
    fermes: Array.isArray(o.fermes) ? o.fermes.map(String).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s)) : [],
  };
}

/** Date et heure à La Réunion d'un instant : { date: « AAAA-MM-JJ », heure: « HH:MM » }. */
export function localReunion(iso: string | Date): { date: string; heure: string } {
  const s = new Date(new Date(iso).getTime() + DECALAGE_MS).toISOString();
  return { date: s.slice(0, 10), heure: s.slice(11, 16) };
}

/**
 * Créneaux libres (ISO UTC, triés) : jours ouverts, hors fériés et dates
 * fermées, au-delà du délai minimal, moins ceux déjà pris.
 */
export function creneauxLibres(r: ReglagesDemo, maintenant: Date, pris: Iterable<string> = []): string[] {
  const occupes = new Set([...pris].map((p) => new Date(p).getTime()));
  const auPlusTot = maintenant.getTime() + r.delai_heures * 3600_000;
  const jour0 = new Date(`${localReunion(maintenant).date}T00:00:00Z`).getTime();
  const sortie: string[] = [];
  for (let j = 0; j <= r.horizon_jours; j++) {
    const minuit = new Date(jour0 + j * 86400_000); // minuit local, exprimé comme s'il était UTC
    const date = minuit.toISOString().slice(0, 10);
    if (!r.jours.includes(minuit.getUTCDay()) || FERIES_FIXES.has(date.slice(5)) || r.fermes.includes(date)) continue;
    for (const [de, a] of r.plages) {
      for (let m = minutes(de); m + r.duree_min <= minutes(a); m += r.pas_min) {
        const t = minuit.getTime() + m * 60_000 - DECALAGE_MS;
        if (t >= auPlusTot && !occupes.has(t)) sortie.push(new Date(t).toISOString());
      }
    }
  }
  return sortie.sort();
}

/** Le créneau demandé fait-il partie de ceux qu'on propose en ce moment ? */
export function creneauPropose(r: ReglagesDemo, debut: string, maintenant: Date, pris: Iterable<string> = []): boolean {
  const t = new Date(debut).getTime();
  return Number.isFinite(t) && creneauxLibres(r, maintenant, pris).some((c) => new Date(c).getTime() === t);
}

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** « mardi 16 décembre 2026 à 14 h 30 » (heure de La Réunion). */
export function libelleCreneau(iso: string | Date): string {
  const { date, heure } = localReunion(iso);
  const d = new Date(`${date}T00:00:00Z`);
  const [h, m] = heure.split(":");
  const jour = d.getUTCDate() === 1 ? "1er" : String(d.getUTCDate());
  return `${JOURS[d.getUTCDay()]} ${jour} ${MOIS[d.getUTCMonth()]} ${d.getUTCFullYear()} à ${Number(h)} h${m === "00" ? "" : ` ${m}`}`;
}

const horodatage = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const texteIcs = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");

export type InvitationDemo = {
  id: string; debut: string; duree_min: number; sequence: number;
  titre: string; description: string; lien: string; annule?: boolean;
};

/** Invitation d'agenda (.ics) : même UID à chaque version, SEQUENCE croissante, rappel 15 min avant. */
export function invitationIcs(i: InvitationDemo, maintenant: Date = new Date()): string {
  const debut = new Date(i.debut);
  const lignes = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Aissociate//Demo Studio IA//FR", "CALSCALE:GREGORIAN",
    `METHOD:${i.annule ? "CANCEL" : "PUBLISH"}`,
    "BEGIN:VEVENT",
    `UID:demo-${i.id}@aissociate.re`,
    `SEQUENCE:${i.sequence}`,
    `DTSTAMP:${horodatage(maintenant)}`,
    `DTSTART:${horodatage(debut)}`,
    `DTEND:${horodatage(new Date(debut.getTime() + i.duree_min * 60_000))}`,
    `SUMMARY:${texteIcs(i.titre)}`,
    `DESCRIPTION:${texteIcs(i.description)}`,
    `LOCATION:${texteIcs(i.lien)}`,
    `URL:${i.lien}`,
    `STATUS:${i.annule ? "CANCELLED" : "CONFIRMED"}`,
    ...(i.annule ? [] : ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Démo Studio IA dans 15 minutes", "TRIGGER:-PT15M", "END:VALARM"]),
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lignes.join("\r\n") + "\r\n";
}

/** Lien « Ajouter à Google Agenda » pour ceux qui n'ouvrent pas la pièce jointe. */
export function lienGoogleAgenda(i: Pick<InvitationDemo, "debut" | "duree_min" | "titre" | "description" | "lien">): string {
  const debut = new Date(i.debut);
  const q = new URLSearchParams({
    action: "TEMPLATE", text: i.titre,
    dates: `${horodatage(debut)}/${horodatage(new Date(debut.getTime() + i.duree_min * 60_000))}`,
    details: i.description, location: i.lien,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

export type RappelDu = "veille" | "heure" | null;

/**
 * Rappel à envoyer maintenant pour un rendez-vous confirmé :
 *   - « heure » : dans l'heure qui précède (une seule fois) ;
 *   - « veille » : entre 24 h et 3 h avant, mais pas dans les 3 h qui suivent
 *     la réservation (la confirmation vient de partir).
 */
export function rappelDu(
  rdv: { debut: string; created_at: string; rappel_veille_at: string | null; rappel_heure_at: string | null },
  maintenant: Date,
): RappelDu {
  const reste = new Date(rdv.debut).getTime() - maintenant.getTime();
  if (reste <= 0) return null;
  if (!rdv.rappel_heure_at && reste <= 65 * 60_000) return "heure";
  const anciennete = maintenant.getTime() - new Date(rdv.created_at).getTime();
  if (!rdv.rappel_veille_at && reste <= 24 * 3600_000 && reste > 3 * 3600_000 && anciennete >= 3 * 3600_000) return "veille";
  return null;
}
