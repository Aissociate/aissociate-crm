import { supabase } from './supabase';

/**
 * Pièces justificatives générées par défaut à la création d'un dossier
 * (checklist Qualiopi / financeur). Partagé avec la page « Dossiers » ; même liste
 * dans le déclencheur SQL `participant_lier_dossier`, qui ouvre le dossier seul.
 */
export const DEFAULT_PIECES = [
  'Devis signé', 'Programme de formation', 'Convention / contrat de formation',
  "Pièce d'identité du bénéficiaire", "Justificatif d'éligibilité", 'Demande de prise en charge',
  // Exigées au remboursement par l'AGEFICE, produites en fin de parcours.
  "Feuille d'émargement", "Attestation d'assiduité",
  // Ticket Benjamin « Dossiers : ajouter pièces standard ».
  'Attestation CPF', 'RIB', 'Avis Sirene',
];

export type DossierRef = { id: string; reference: string; intitule: string };

/**
 * Dossier existant d'un contact : celui de la formation demandée, sinon son
 * unique dossier. Ne crée jamais rien : un dossier ne s'ouvre seul qu'à
 * l'inscription du contact à une session (déclencheur SQL `participant_lier_dossier`),
 * qui y rattache alors les devis et plans restés sans dossier.
 */
export async function trouverDossierClient(
  contactId: string | null | undefined, formationId?: string | null,
): Promise<DossierRef | null> {
  if (!contactId) return null;
  const { data } = await supabase.from('dossiers').select('id, reference, intitule, formation_id')
    .eq('contact_id', contactId).order('created_at');
  const liste = data ?? [];
  const exact = liste.find((d) => d.formation_id === (formationId ?? null));
  return exact ?? (liste.length === 1 ? liste[0] : null);
}
