/**
 * Demandes toutes prêtes à l'assistant IA d'une fiche contact, lancées d'un clic
 * depuis n'importe quel bloc de la fiche (visio, démos…).
 *
 * Le bloc appelle `demanderAssistant` ; la fiche (ContactFiche) écoute, ouvre
 * l'onglet Assistant et envoie la demande. Rien n'est écrit sans validation :
 * l'assistant propose, l'utilisateur valide (ai_actions).
 */

export const EVENEMENT_ASSISTANT_CONTACT = 'crm:assistant-contact';
export type DemandeAssistant = { contactId: string; texte: string };

export const DEMANDE_PREPARER_RDV = [
  'Prépare mon rendez-vous avec ce contact.',
  "Lis sa fiche, l'historique de nos échanges (actions, e-mails, conversations et visios enregistrées) et ses opportunités,",
  'puis rends une fiche de préparation courte :',
  '1) qui il est et son entreprise ; 2) son besoin et où il en est ; 3) ce qui a déjà été dit ou promis ;',
  '4) les objections probables et quoi répondre ; 5) cinq questions à lui poser ;',
  "6) l'objectif à atteindre à la fin du rendez-vous.",
  "N'invente rien : signale ce qui manque dans la fiche.",
].join(' ');

export const DEMANDE_SUITE_RDV = [
  'Notre rendez-vous avec ce contact vient d\'avoir lieu.',
  "À partir du dernier compte-rendu enregistré sur sa fiche (ou de mes notes si rien n'a été enregistré), propose :",
  '1) la mise à jour de son besoin et de son statut ; 2) la prochaine action, datée ;',
  "3) un e-mail de suivi personnalisé qui récapitule ce qui a été dit et annonce la prochaine étape.",
  "Propose chaque écriture à ma validation : n'envoie rien sans mon accord.",
].join(' ');

export function demanderAssistant(contactId: string, texte: string): void {
  window.dispatchEvent(new CustomEvent<DemandeAssistant>(EVENEMENT_ASSISTANT_CONTACT, { detail: { contactId, texte } }));
}
