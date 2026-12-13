import type { CandidatStatut } from '@/lib/database.types';

/** Un candidat est « validé » quand son statut est Retenu ou Onboarding. */
const VALIDES: CandidatStatut[] = ['retenu', 'onboarding'];
export const estValide = (s: CandidatStatut) => VALIDES.includes(s);
