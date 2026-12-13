/**
 * Sessions d'un dossier.
 *
 * Une session réunit plusieurs personnes, chacune avec son dossier : le lien
 * est donc porté par le participant (`session_participants.dossier_id`), pas
 * par la session. Ce fichier regroupe les règles qui disent ce qui appartient
 * à un dossier : ses inscriptions, puis les évaluations et émargements des
 * sessions correspondantes.
 */
import type { EmargementCreneau, EmargementSignature, SessionParticipant } from './database.types';

/**
 * Sépare les inscriptions du dossier de celles qui restent à rattacher.
 *
 * - `parDossier` : inscriptions portant ce dossier ; `null` quand la colonne
 *   n'existe pas encore en base (migration non appliquée) : on retombe alors
 *   sur l'ancien comportement, toutes les inscriptions du bénéficiaire.
 * - `parContact` : inscriptions du bénéficiaire du dossier, tous dossiers confondus.
 */
export function repartirParticipations(
  parDossier: SessionParticipant[] | null,
  parContact: SessionParticipant[],
): { duDossier: SessionParticipant[]; aRattacher: SessionParticipant[] } {
  if (parDossier === null) return { duDossier: parContact, aRattacher: [] };
  return { duDossier: parDossier, aRattacher: parContact.filter((p) => !p.dossier_id) };
}

export type PerimetreDossier = {
  dossierId: string;
  /** Bénéficiaire du dossier. */
  contactId: string | null;
  /** Sessions où le dossier a une inscription. */
  sessionIds: ReadonlySet<string>;
  /** Vrai quand le bénéficiaire n'a pas d'autre dossier : rien à départager. */
  seulDossierDuContact: boolean;
};

/**
 * Une évaluation (ou son lien d'envoi) appartient-elle à ce dossier ?
 *
 * 1. Elle porte un dossier : c'est lui qui décide.
 * 2. Sinon elle doit être celle du bénéficiaire, et :
 *    - si elle porte une session, cette session doit être une de celles du dossier ;
 *    - si elle ne porte ni dossier ni session, on ne la garde que lorsque le
 *      bénéficiaire n'a qu'un dossier (sinon on ne sait pas auquel la ranger).
 */
export function appartientAuDossier(
  ligne: { dossier_id: string | null; session_id: string | null; contact_id: string | null },
  p: PerimetreDossier,
): boolean {
  if (ligne.dossier_id) return ligne.dossier_id === p.dossierId;
  if (!p.contactId || ligne.contact_id !== p.contactId) return false;
  if (ligne.session_id) return p.sessionIds.has(ligne.session_id);
  return p.seulDossierDuContact;
}

export type ResumeEmargement = { creneaux: number; presents: number; absents: number; excuses: number };

/** Présence d'un participant sur les demi-journées de sa session. */
export function resumeEmargement(
  participation: Pick<SessionParticipant, 'id' | 'session_id'>,
  creneaux: Pick<EmargementCreneau, 'id' | 'session_id'>[],
  signatures: Pick<EmargementSignature, 'creneau_id' | 'participant_id' | 'statut'>[],
): ResumeEmargement {
  const ids = new Set(creneaux.filter((c) => c.session_id === participation.session_id).map((c) => c.id));
  const miennes = signatures.filter((s) => s.participant_id === participation.id && ids.has(s.creneau_id));
  return {
    creneaux: ids.size,
    presents: miennes.filter((s) => s.statut === 'present').length,
    absents: miennes.filter((s) => s.statut === 'absent').length,
    excuses: miennes.filter((s) => s.statut === 'excuse').length,
  };
}

/** « 3 demi-journées signées sur 4 · 1 absence » ; vide quand l'émargement n'est pas ouvert. */
export function texteEmargement(r: ResumeEmargement): string {
  if (!r.creneaux) return '';
  const morceaux = [`${r.presents} demi-journée${r.presents > 1 ? 's' : ''} signée${r.presents > 1 ? 's' : ''} sur ${r.creneaux}`];
  if (r.absents) morceaux.push(`${r.absents} absence${r.absents > 1 ? 's' : ''}`);
  if (r.excuses) morceaux.push(`${r.excuses} excusée${r.excuses > 1 ? 's' : ''}`);
  return morceaux.join(' · ');
}
