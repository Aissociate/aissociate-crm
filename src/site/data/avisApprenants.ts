/**
 * Note moyenne et extraits d'avis affichés sur le site public.
 *
 * Tout vient des questionnaires remplis par les apprenants (CRM, page
 * « Synthèse des évaluations »). Règles :
 *   - la note est celle du questionnaire À CHAUD, en fin de formation, et se
 *     présente comme telle : aucune réponse à froid (J+30) n'existait au relevé ;
 *   - les extraits sont repris mot pour mot (seules les coquilles sont
 *     corrigées), sans nom ni fonction : les apprenants n'ont pas donné leur
 *     accord pour une publication nominative ;
 *   - à mettre à jour ici quand la moyenne change. Relevé du 19/12/2026.
 */
export const NOTE_APPRENANTS = { valeur: 4.8, sur: 5, moment: 'en fin de formation' };

export const NOTE_TEXTE = NOTE_APPRENANTS.valeur.toLocaleString('fr-FR');

export const AVIS_APPRENANTS = {
  clarte: 'Les échanges, la clarté du contenu.',
  formateur: 'La maîtrise du sujet par le formateur, et sa vision 360 du sujet.',
  pedagogie: "La pertinence des informations, la richesse des échanges, l'humour du formateur permettant une vulgarisation du sujet. Les mises en situation et la progression des notions.",
  adaptation: "Les échanges, l'adaptation de la formation à mes besoins.",
  enrichissante: "J'ai beaucoup apprécié cette formation, qui était très intéressante et enrichissante.",
} as const;

export type CleAvis = keyof typeof AVIS_APPRENANTS;

/** Extrait montré sur une page formation : stable pour une même page, varié d'une page à l'autre. */
export function avisPour(id: string): CleAvis {
  const cles: CleAvis[] = ['adaptation', 'formateur', 'enrichissante', 'pedagogie'];
  return cles[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % cles.length];
}
