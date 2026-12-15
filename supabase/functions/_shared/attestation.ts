// Attestation de formation : règles de production et d'envoi.
//
//   • Production : session validée (ou réalisée) au calendrier et terminée.
//   • Envoi par e-mail : en plus, émargement complet du stagiaire, et toujours
//     après une validation humaine (écran Émargement, carte de l'assistant,
//     « VALIDÉ » du Studio).
//
// Module pur (aucun import Deno) : la même règle sert à l'écran, aux fonctions
// serveur et à l'assistant IA. Le contrôle qui fait foi est celui du serveur.

/** Ligne du dossier Qualiopi qui porte l'attestation. */
export const TYPE_ATTESTATION = "attestation_fin";

export type SessionAttestation = { date_debut: string | null; date_fin: string | null; statut?: string | null };
export type CreneauAttestation = { id: string; date: string; demi_journee: string; heures: number | string | null };
export type SignatureAttestation = { creneau_id: string; participant_id: string; statut: string };

export type EtatAttestation = {
  /** Motif qui empêche de produire l'attestation, ou null. */
  blocageProduction: string | null;
  /** Motif qui empêche de l'envoyer, ou null : émargement complet. */
  blocageEnvoi: string | null;
  /** Points à vérifier, non bloquants. */
  avertissements: string[];
  /** Jours où le stagiaire est présent sur au moins une demi-journée (AAAA-MM-JJ). */
  joursPresent: string[];
  heuresPresent: number;
  heuresPrevues: number;
  /** Demi-journées répondues (présent, absent ou excusé) sur le total. */
  repondues: number;
  total: number;
};

/** Jour calendaire à La Réunion (UTC+4) d'un horodatage ; une date seule est rendue telle quelle. */
export function jourLocal(valeur: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return valeur;
  const t = Date.parse(valeur);
  return Number.isNaN(t) ? valeur.slice(0, 10) : new Date(t + 4 * 3_600_000).toISOString().slice(0, 10);
}

const jjmm = (jour: string) => `${jour.slice(8, 10)}/${jour.slice(5, 7)}/${jour.slice(0, 4)}`;
const DEMI: Record<string, string> = { matin: "matin", apres_midi: "après-midi" };

/** Motif lié à la session elle-même, le même pour tous ses stagiaires. */
export function blocageSession(s: SessionAttestation, aujourdhui: string): string | null {
  if (s.statut === "envisage") return "la session est seulement envisagée au calendrier : validez ses dates d'abord";
  if (s.statut === "non_realise") return "la session est marquée « non réalisée » au calendrier";
  if (!s.date_debut) return "la session n'a pas de date";
  const fin = jourLocal(s.date_fin || s.date_debut);
  if (aujourdhui < fin) return `la session n'est pas terminée (dernier jour le ${jjmm(fin)})`;
  return null;
}

/** Jours ouvrés strictement entre deux bornes. */
function joursOuvresEntre(debut: string, fin: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${debut}T00:00:00Z`) + 86_400_000; t < Date.parse(`${fin}T00:00:00Z`) && out.length < 366; t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

const liste = (xs: string[], max = 4) => xs.length > max ? `${xs.slice(0, max).join(", ")} et ${xs.length - max} autre(s)` : xs.join(", ");

/**
 * État de l'attestation d'un stagiaire. L'émargement est complet quand le
 * premier et le dernier jour de la session ont leurs demi-journées, que chaque
 * demi-journée a une réponse du stagiaire, et qu'il est présent au moins une fois.
 * Une absence déclarée compte comme une réponse : elle n'entre pas dans les heures.
 */
export function etatAttestation(
  session: SessionAttestation, creneaux: CreneauAttestation[], signatures: SignatureAttestation[],
  participantId: string, aujourdhui: string,
): EtatAttestation {
  const tries = [...creneaux].sort((a, b) => a.date.localeCompare(b.date) || b.demi_journee.localeCompare(a.demi_journee));
  const statutDe = new Map(signatures.filter((s) => s.participant_id === participantId).map((s) => [s.creneau_id, s.statut]));
  const presents = tries.filter((c) => statutDe.get(c.id) === "present");
  const manquants = tries.filter((c) => !statutDe.has(c.id));
  const jours = new Set(tries.map((c) => c.date.slice(0, 10)));
  const somme = (cs: CreneauAttestation[]) => cs.reduce((t, c) => t + (Number(c.heures) || 0), 0);

  const blocage = blocageSession(session, aujourdhui);
  const avertissements: string[] = [];
  let emargement: string | null = null;
  if (!tries.length) {
    emargement = "aucune demi-journée d'émargement n'est créée";
  } else {
    const debut = session.date_debut ? jourLocal(session.date_debut) : null;
    const fin = session.date_fin ? jourLocal(session.date_fin) : debut;
    const bornes = [...new Set([debut, fin])].filter((j): j is string => !!j && !jours.has(j));
    if (bornes.length) emargement = `aucune demi-journée d'émargement le ${bornes.map(jjmm).join(" ni le ")}`;
    else if (manquants.length) {
      emargement = `émargement incomplet : ${liste(manquants.map((c) => `${jjmm(c.date)} ${DEMI[c.demi_journee] ?? c.demi_journee}`))}`;
    }
    if (debut && fin) {
      // Jours non consécutifs : normal pour une session en plusieurs fois, d'où un simple rappel.
      const trous = joursOuvresEntre(debut, fin).filter((j) => !jours.has(j));
      if (trous.length) avertissements.push(`pas de demi-journée d'émargement le ${liste(trous.map(jjmm))} : normal si la formation n'avait pas lieu ce jour-là`);
    }
  }
  // Toutes les réponses sont là et aucune n'est « présent » : il n'y a rien à attester.
  const aucunePresence = !emargement && presents.length === 0 ? "le stagiaire n'a été présent à aucune demi-journée" : null;
  const blocageProduction = blocage ?? aucunePresence;
  return {
    blocageProduction,
    blocageEnvoi: blocageProduction ?? emargement,
    avertissements,
    joursPresent: [...new Set(presents.map((c) => c.date.slice(0, 10)))],
    heuresPresent: somme(presents),
    heuresPrevues: somme(tries),
    repondues: tries.length - manquants.length,
    total: tries.length,
  };
}

/** « 14 h », « 3,5 h ». */
export const heuresCourtes = (h: number) => `${String(Math.round(h * 100) / 100).replace(".", ",")} h`;

/** Texte proposé pour l'e-mail ; l'utilisateur peut le retoucher avant d'envoyer. */
export function messageAttestation(titreSession: string): { objet: string; message: string } {
  return {
    objet: `Attestation de formation — ${titreSession}`,
    message: `Vous trouverez en pièce jointe votre attestation pour la formation « ${titreSession} ».\n\nConservez-la avec les documents de votre parcours.\n\nMerci pour votre participation.`,
  };
}
