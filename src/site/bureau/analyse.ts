/**
 * Bureau virtuel de la page d'accueil : qui travaille sur une demande, et dans quel ordre.
 * Aucun appel à l'IA : la demande du visiteur est lue par mots-clés, pour que les
 * déplacements et les bulles de la scène correspondent à ce qu'il a écrit.
 */

export type AgentId = 'lea' | 'hugo' | 'sam' | 'ines' | 'mael' | 'nora' | 'theo';
export type Specialiste = Exclude<AgentId, 'lea'>;

export const EQUIPE: Record<AgentId, { prenom: string; metier: string; couleur: string }> = {
  lea: { prenom: 'Léa', metier: 'Assistante', couleur: '#ea6a1e' },
  hugo: { prenom: 'Hugo', metier: 'Marketing', couleur: '#ec4899' },
  sam: { prenom: 'Sam', metier: 'Commercial', couleur: '#3b82f6' },
  ines: { prenom: 'Inès', metier: 'SEO', couleur: '#10b981' },
  mael: { prenom: 'Maël', metier: 'Juridique', couleur: '#8b5cf6' },
  nora: { prenom: 'Nora', metier: 'RH', couleur: '#eab308' },
  theo: { prenom: 'Théo', metier: 'Comptabilité', couleur: '#0891b2' },
};

/** Une étape du parcours : l'agent, sa bulle pendant qu'il travaille, ce qu'il apporte au résultat. */
export type Etape = { agent: Specialiste; action: string; livrable: string };

type Variante = { si?: RegExp; action: string; livrable: string };
type Regle = { agent: Specialiste; mots: RegExp; variantes: Variante[] };

// Le texte est comparé sans accents ni majuscules (voir `simplifier`).
const REGLES: Regle[] = [
  {
    agent: 'hugo',
    mots: /\b(posts?|reseaux?|facebook|instagram|linkedin|tiktok|visuels?|videos?|marketing|publications?|publier|editorial|newsletter|campagnes?|pub|publicites?|stor(y|ies)|reels?)\b/,
    variantes: [
      { si: /\b(visuels?|images?|affiches?)\b/, action: 'Je crée le visuel', livrable: 'Le visuel, prêt à publier' },
      { si: /\b(videos?|reels?)\b/, action: 'Je monte la vidéo', livrable: 'La courte vidéo pour les réseaux' },
      { si: /\b(calendrier|planning|editorial)\b/, action: 'Je cale le calendrier', livrable: 'Le calendrier éditorial du mois' },
      { action: 'Je rédige les posts', livrable: 'Les posts, dans votre ton' },
    ],
  },
  {
    agent: 'sam',
    mots: /\b(prospects?|prospection|clients?|ventes?|vendre|devis|commercial|commerciale|appels?|objections?|sequences?|closing|leads?)\b/,
    variantes: [
      { si: /\b(prospects?|prospection|leads?)\b/, action: 'Je cherche des prospects', livrable: 'La liste de prospects et la séquence de messages' },
      { si: /\bobjections?\b/, action: 'Je prépare les réponses', livrable: 'Trois réponses à l’objection' },
      { si: /\b(devis|relances?)\b/, action: 'Je rédige la relance', livrable: 'La relance du devis' },
      { si: /\bappels?\b/, action: 'J’écris le script d’appel', livrable: 'Le script d’appel' },
      { action: 'Je prépare l’argumentaire', livrable: 'L’argumentaire commercial' },
    ],
  },
  {
    agent: 'ines',
    mots: /\b(seo|google|referencement|articles?|blog|site|mots?-?cles?|pages?|web)\b/,
    variantes: [
      { si: /\b(articles?|blog)\b/, action: 'J’écris l’article', livrable: 'L’article optimisé pour Google' },
      { si: /\b(audit|pages?)\b/, action: 'J’audite la page', livrable: 'L’audit de la page et les textes réécrits' },
      { action: 'Je cherche les mots-clés', livrable: 'Les mots-clés classés par intention' },
    ],
  },
  {
    agent: 'mael',
    mots: /\b(juridique|cgv|contrats?|rgpd|mentions|impayes?|mise en demeure|courriers?|legal|legale|legales|conformite|conditions generales)\b/,
    variantes: [
      { si: /\b(cgv|conditions generales)\b/, action: 'Je rédige les CGV', livrable: 'Le modèle de CGV' },
      { si: /\b(impayes?|mise en demeure)\b/, action: 'Je prépare le courrier', livrable: 'La relance d’impayé' },
      { si: /\brgpd\b/, action: 'Je dresse la check-list', livrable: 'La check-list RGPD' },
      { si: /\bcontrats?\b/, action: 'Je relis le contrat', livrable: 'Les points du contrat à négocier' },
      { action: 'Je prépare le document', livrable: 'Le document administratif' },
    ],
  },
  {
    agent: 'nora',
    mots: /\b(recrut\w*|embauch\w*|annonces?|entretiens?|formations?|rh|salaries?|candidats?|opco|cpf|integration)\b/,
    variantes: [
      { si: /\bentretiens?\b/, action: 'Je bâtis la grille d’entretien', livrable: 'La grille d’entretien' },
      { si: /\b(formations?|opco|cpf)\b/, action: 'Je cherche les financements', livrable: 'Les financements mobilisables' },
      { action: 'Je rédige l’annonce', livrable: 'L’annonce de recrutement' },
    ],
  },
  {
    agent: 'theo',
    mots: /\b(factures?|facturation|devis|compta\w*|tresorerie|previsionnel|marges?|tva|prix de revient|budgets?|chiffres?|rentabilite)\b/,
    variantes: [
      { si: /\b(tresorerie|previsionnel|budgets?)\b/, action: 'Je monte le prévisionnel', livrable: 'Le prévisionnel de trésorerie' },
      { si: /\b(marges?|prix de revient|rentabilite)\b/, action: 'Je calcule la marge', livrable: 'Le prix de revient et la marge' },
      { si: /\bdevis\b/, action: 'Je chiffre le devis', livrable: 'Le devis chiffré, TVA comprise' },
      { action: 'Je prépare la facture', livrable: 'La facture conforme' },
    ],
  },
];

export const simplifier = (texte: string) =>
  texte.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ');

/**
 * Les spécialistes concernés, dans l'ordre où la demande les évoque. Un contenu destiné
 * au public repasse par Inès (mots-clés) puis par Maël (mentions légales), comme dans le Studio
 * où un agent passe la main au bon collègue. Liste vide : Léa traite la demande seule.
 */
export function planifier(demande: string): Etape[] {
  const texte = simplifier(demande);
  const trouves = REGLES
    .map((r) => ({ r, position: texte.search(r.mots) }))
    .filter((t) => t.position >= 0)
    .sort((a, b) => a.position - b.position);

  const etapes: Etape[] = trouves.map(({ r }) => {
    const v = r.variantes.find((x) => !x.si || x.si.test(texte))!;
    return { agent: r.agent, action: v.action, livrable: v.livrable };
  });
  const a = (id: Specialiste) => etapes.some((e) => e.agent === id);

  if (a('hugo') && !a('ines')) {
    etapes.push({ agent: 'ines', action: 'J’ajoute mots-clés et hashtags', livrable: 'Les mots-clés et les hashtags' });
  }
  if ((a('hugo') || a('ines') || a('sam')) && !a('mael')) {
    etapes.push({ agent: 'mael', action: 'Je vérifie les mentions légales', livrable: 'La vérification des mentions légales' });
  }
  return etapes;
}
