// Référentiel national qualité (Qualiopi), guide de lecture V10 de novembre 2026.
// Source unique des règles de l'audit blanc : indicateurs applicables selon le
// périmètre visé, gravité possible d'un écart, aménagements des nouveaux entrants.
// Ces règles sont appliquées par le code, jamais laissées à l'appréciation de l'IA.
//
// `exigence` et `preuves` résument le guide : le texte officiel fait foi.
// Un audit garde sa version (`audits_blancs.referentiel_version`) : pour une V11,
// ajouter une version au lieu de modifier celle-ci.

export const VERSION_REFERENTIEL = "V10";

export type Categorie = "formation" | "bilan" | "vae" | "apprentissage";
export type TypeAudit = "initial" | "surveillance" | "renouvellement";
export type Gravite = "mineure" | "majeure";
/** Condition d'application, en plus de la catégorie d'actions. */
type Condition = "certifiante" | "duree" | "alternance" | "entreprise" | "sous_traitance";

export const CATEGORIES: { id: Categorie; label: string; aide: string }[] = [
  { id: "formation", label: "Actions de formation", aide: "Stages, formations courtes ou longues, présentiel ou distance" },
  { id: "bilan", label: "Bilans de compétences", aide: "Centre de bilans de compétences" },
  { id: "vae", label: "VAE", aide: "Accompagnement à la validation des acquis de l'expérience" },
  { id: "apprentissage", label: "Apprentissage", aide: "Centre de formation d'apprentis (CFA)" },
];
export const TYPES_AUDIT: { id: TypeAudit; label: string }[] = [
  { id: "initial", label: "Audit initial" },
  { id: "surveillance", label: "Audit de surveillance" },
  { id: "renouvellement", label: "Audit de renouvellement" },
];

export type Indicateur = {
  numero: number;
  critere: number;
  intitule: string;
  exigence: string;
  preuves: string;
  /** Catégories concernées ; absent = indicateur commun à toutes. */
  categories?: Categorie[];
  condition?: Condition;
  /** Ce qui caractérise une non-conformité mineure ; absent = tout écart est majeur. */
  mineure?: string;
  /** Aménagement des nouveaux entrants à l'audit initial. */
  nouvelEntrant?: "processus" | "surveillance";
  /** Prestation réalisée pour le compte d'un autre organisme. */
  donneurOrdre?: "non_applicable" | "selon_missions";
};

const OF_CFA: Categorie[] = ["formation", "apprentissage"];
const CERTIFIANTES: Categorie[] = ["formation", "vae", "apprentissage"];
const CFA: Categorie[] = ["apprentissage"];

export const INDICATEURS: Indicateur[] = [
  { numero: 1, critere: 1, intitule: "Information du public sur les prestations", exigence: "Information accessible, complète et à jour sur chaque prestation : prérequis, objectifs, reconnaissance, durée, modalités, financements, délais d'accès, tarifs, contacts, méthodes, évaluation, accessibilité. Aucune mention trompeuse.", preuves: "Site internet, plaquettes, réseaux sociaux, conditions générales, propositions commerciales.", mineure: "Information partiellement accessible ou pouvant induire en erreur, ou absence ponctuelle de certains éléments.", donneurOrdre: "non_applicable" },
  { numero: 2, critere: 1, intitule: "Diffusion des indicateurs de résultats", exigence: "Résultats chiffrés adaptés aux prestations et aux publics, avec leur méthode de calcul.", preuves: "Taux de satisfaction, d'abandon, de réalisation des heures, de retour des enquêtes, publiés avec leur mode de calcul.", mineure: "Information insuffisamment détaillée.", nouvelEntrant: "processus", donneurOrdre: "non_applicable" },
  { numero: 3, critere: 1, intitule: "Information sur les certifications préparées", exigence: "Taux d'obtention, blocs de compétences, équivalences, passerelles, suites de parcours, poursuites d'études et débouchés. Des résultats déclaratifs doivent être présentés comme tels.", preuves: "Taux d'obtention et de présentation à l'examen, taux d'insertion, supports d'information.", categories: CERTIFIANTES, condition: "certifiante", mineure: "Information partiellement accessible ou absence ponctuelle de certains éléments, hors taux d'obtention.", nouvelEntrant: "processus", donneurOrdre: "non_applicable" },
  { numero: 4, critere: 2, intitule: "Analyse du besoin du bénéficiaire", exigence: "Démontrer comment le besoin est analysé selon la finalité de la prestation, en lien avec l'entreprise ou le financeur.", preuves: "Grille d'analyse, diagnostic préalable, compte rendu d'entretien, dossier d'admission." },
  { numero: 5, critere: 2, intitule: "Objectifs opérationnels et évaluables", exigence: "Objectifs propres à la prestation, définis et évaluables.", preuves: "Programme, convention, compétences visées, indicateurs de suivi.", donneurOrdre: "selon_missions" },
  { numero: 6, critere: 2, intitule: "Contenus et modalités adaptés aux objectifs et aux publics", exigence: "Contenus et modalités de mise en œuvre adaptés aux objectifs et aux bénéficiaires.", preuves: "Déroulé pédagogique, séquences, grilles d'évaluation, modalités d'accompagnement." },
  { numero: 7, critere: 2, intitule: "Adéquation des contenus à la certification visée", exigence: "Contenus conformes aux compétences et aux épreuves de la certification, et capacité prouvée à la préparer.", preuves: "Tableau croisé contenus et référentiel, habilitation ou convention avec le certificateur.", categories: OF_CFA, condition: "certifiante", donneurOrdre: "selon_missions" },
  { numero: 8, critere: 2, intitule: "Positionnement et évaluation des acquis à l'entrée", exigence: "Procédures de positionnement et d'évaluation des acquis adaptées aux publics et aux modalités.", preuves: "Test, questionnaire, entretien, auto-positionnement, vérification des prérequis.", categories: OF_CFA, mineure: "Dispositif existant mais incomplet." },
  { numero: 9, critere: 3, intitule: "Information sur les conditions de déroulement", exigence: "Modalités d'accueil et conditions de déroulement formalisées et diffusées.", preuves: "Règlement intérieur, livret d'accueil, convocation, noms des référents, modalités d'accès à la plateforme.", mineure: "Information incomplète.", donneurOrdre: "selon_missions" },
  { numero: 10, critere: 3, intitule: "Adaptation de la prestation et du suivi", exigence: "Contenus, accompagnement et suivi adaptés aux profils quand l'analyse du besoin le justifie.", preuves: "Livret de suivi, groupes de niveaux, entretiens, aménagements, emplois du temps." },
  { numero: 11, critere: 3, intitule: "Évaluation de l'atteinte des objectifs", exigence: "Processus d'évaluation formalisé et mis en œuvre, qui mesure l'atteinte des objectifs.", preuves: "Évaluations en cours et en fin de prestation, bilans, comptes rendus, livret de compétences.", nouvelEntrant: "processus" },
  { numero: 12, critere: 3, intitule: "Engagement, prévention des ruptures et des violences", exigence: "Mesures formalisées et appliquées contre l'abandon ; prévention et traitement des violences, du harcèlement et des discriminations.", preuves: "Procédure d'abandon et de relance, procédure de signalement portée à la connaissance de tous, référent désigné, suivi des signalements.", condition: "duree", mineure: "Mise en œuvre partielle des mesures définies." },
  { numero: 13, critere: 3, intitule: "Coordination de l'alternance avec l'entreprise", exigence: "Processus formalisé d'articulation des apprentissages entre le centre et l'entreprise.", preuves: "Carnet de liaison, comptes rendus de visite, plannings, référent identifié.", categories: OF_CFA, condition: "alternance", mineure: "Mise en œuvre partielle des processus définis.", nouvelEntrant: "processus", donneurOrdre: "selon_missions" },
  { numero: 14, critere: 3, intitule: "Accompagnement socio-professionnel et citoyen", exigence: "Accompagnement formalisé et projets mis en place ; traitement sans délai des ruptures liées à des violences ou discriminations.", preuves: "Projets, aides, intervenants sociaux, procédure de traitement des ruptures.", categories: CFA, nouvelEntrant: "processus" },
  { numero: 15, critere: 3, intitule: "Information sur les droits et devoirs des apprentis", exigence: "Apprentis informés de leurs droits et devoirs, de la santé et sécurité, des signalements possibles et du médiateur.", preuves: "Règlement intérieur du CFA, livret d'accueil, réunions d'information, coordonnées du médiateur.", categories: CFA },
  { numero: 16, critere: 3, intitule: "Conditions de présentation à la certification", exigence: "Exigences formelles de l'autorité de certification respectées.", preuves: "Inscriptions aux sessions, règlement d'examen, convention avec le certificateur, procès-verbaux.", categories: CERTIFIANTES, condition: "certifiante", donneurOrdre: "selon_missions" },
  { numero: 17, critere: 4, intitule: "Moyens humains, techniques et environnement", exigence: "Locaux, équipements et moyens humains en adéquation avec les objectifs. À distance : infrastructure technique et accès de l'auditeur à l'environnement d'apprentissage.", preuves: "Bail, registre d'accessibilité, document unique, matériel, CV, compte observateur sur la plateforme.", mineure: "Défaut de moyens ponctuel et non répétitif." },
  { numero: 18, critere: 4, intitule: "Mobilisation et coordination des intervenants", exigence: "Intervenants identifiés par fonction et coordonnés.", preuves: "Organigramme, liste des intervenants, contrats, fiches de poste, comptes rendus de réunion.", mineure: "Défaut ponctuel de coordination." },
  { numero: 19, critere: 4, intitule: "Ressources pédagogiques et appropriation", exigence: "Ressources cohérentes, disponibles et appropriables ; suivi effectif des modules à distance ; référent pédagogique par formation au-delà du seuil d'intervenants fixé par arrêté.", preuves: "Supports, modalités d'accès, assistance, statistiques de connexion, relances, liste des référents.", mineure: "Défaut ponctuel et non répétitif dans les ressources et moyens.", nouvelEntrant: "processus" },
  { numero: 20, critere: 4, intitule: "Référents, conseil de perfectionnement et gouvernance", exigence: "Personnel dédié à la mobilité, référent handicap, conseil de perfectionnement, participation à la gouvernance ; supervision renforcée sous le seuil d'intervenants permanents.", preuves: "Composition et procès-verbal du conseil, noms des référents, actions menées, plan de supervision.", categories: CFA },
  { numero: 21, critere: 5, intitule: "Compétences des intervenants", exigence: "Compétences requises définies en amont, adaptées aux prestations, et maîtrise vérifiée.", preuves: "CV, diplômes, modalités de recrutement, entretiens, évaluation des intervenants." },
  { numero: 22, critere: 5, intitule: "Développement des compétences du personnel", exigence: "Leviers de formation et de professionnalisation mobilisés pour l'ensemble du personnel. Un indépendant démontre sa formation continue.", preuves: "Plan de développement des compétences, attestations de formation, échanges de pratiques.", nouvelEntrant: "surveillance" },
  { numero: 23, critere: 6, intitule: "Veille légale et réglementaire", exigence: "Veille en place, prise en compte et communiquée en interne ; dépôt des comptes vérifié s'il est obligatoire.", preuves: "Registre de veille, abonnements, actualisation des supports, diffusion interne, preuve de dépôt des comptes.", mineure: "Veille en place mais non exploitée. Le non-respect du dépôt des comptes est majeur." },
  { numero: 24, critere: 6, intitule: "Veille sur les métiers et les compétences", exigence: "Veille sur les métiers, emplois et compétences, et effet éventuel sur les prestations.", preuves: "Registre de veille, salons, réseau professionnel, évolutions apportées aux contenus.", mineure: "Veille en place mais non exploitée.", nouvelEntrant: "processus" },
  { numero: 25, critere: 6, intitule: "Veille pédagogique et technologique", exigence: "Veille sur les innovations pédagogiques et technologiques, et effet éventuel sur les prestations.", preuves: "Registre de veille, conférences, évolutions des modalités ou outils.", mineure: "Veille en place mais non exploitée.", nouvelEntrant: "processus" },
  { numero: 26, critere: 6, intitule: "Réseau et accompagnement handicap", exigence: "Réseau de partenaires du handicap identifié et mobilisable ; mesures précisées en cas d'accueil.", preuves: "Liste de partenaires (Agefiph, Cap emploi, MDPH), échanges, référent handicap, Ressource Handicap Formation.", nouvelEntrant: "processus", donneurOrdre: "selon_missions" },
  { numero: 27, critere: 6, intitule: "Conformité des sous-traitants et salariés portés", exigence: "Respect du référentiel vérifié chez le sous-traitant ou le salarié porté, et tracé dans les contrats.", preuves: "Contrats de sous-traitance, processus de sélection et de pilotage, justificatifs reçus.", condition: "sous_traitance" },
  { numero: 28, critere: 6, intitule: "Réseau de partenaires pour les périodes en entreprise", exigence: "Réseau de partenaires socio-économiques mobilisé tout au long de la prestation.", preuves: "Conventions, liste d'entreprises partenaires, comités de pilotage, livret d'alternance.", categories: OF_CFA, condition: "entreprise", mineure: "Défaut ponctuel et non répétitif dans la mobilisation des partenaires.", donneurOrdre: "selon_missions" },
  { numero: 29, critere: 6, intitule: "Insertion professionnelle et poursuite d'études", exigence: "Actions en faveur de l'insertion ou de la poursuite d'études, et liens avec les acteurs locaux de l'emploi ou de l'orientation.", preuves: "Salons, visites d'entreprise, ateliers, partenariats, réseau d'anciens.", categories: CFA },
  { numero: 30, critere: 7, intitule: "Recueil des appréciations", exigence: "Bénéficiaires, financeurs, équipes pédagogiques et entreprises sollicités à une fréquence pertinente, avec relances et libre expression.", preuves: "Questionnaires à chaud et à froid, sollicitation annuelle des financeurs, comptes rendus, analyse.", mineure: "Une partie prenante n'est pas sollicitée.", donneurOrdre: "selon_missions" },
  { numero: 31, critere: 7, intitule: "Traitement des difficultés, réclamations et aléas", exigence: "Modalités de traitement des difficultés, des réclamations et des aléas en place.", preuves: "Procédure, accusés de réception, réponses, tableau de suivi des réclamations." },
  { numero: 32, critere: 7, intitule: "Amélioration continue et analyse des risques", exigence: "Démarche d'amélioration fondée sur les appréciations et réclamations, avec une analyse des risques sur la qualité.", preuves: "Plan d'amélioration, suivi des mesures, causes d'abandon, analyse des risques, audit interne.", nouvelEntrant: "surveillance" },
  { numero: 33, critere: 7, intitule: "Évaluation des enseignements par les apprenants", exigence: "Évaluation continue des contenus et enseignements, distincte de la satisfaction générale, partagée avec les équipes et suivie d'améliorations.", preuves: "Dispositif de recueil, transmission aux équipes, plans d'actions, mesure de l'efficacité.", categories: CFA, mineure: "Défaut du dispositif d'évaluation des contenus et des enseignements." },
];

export type Cadrage = {
  categories: Categorie[];
  type_audit: TypeAudit;
  /** Formation préparant à une certification RNCP ou RS. */
  certifiante: boolean;
  /** Contrats de professionnalisation ou autre alternance, hors apprentissage. */
  alternance: boolean;
  /** Stages en entreprise ou AFEST. */
  periode_entreprise: boolean;
  /** Au moins une formation de plus de 2 jours. */
  plus_de_deux_jours: boolean;
  /** Recours à des sous-traitants ou au portage salarial. */
  recours_sous_traitance: boolean;
  /** Interventions pour le compte d'un autre organisme. */
  pour_donneur_ordre: "non" | "en_partie" | "exclusivement";
  /** Première année d'activité comme organisme de formation. */
  premiere_annee: boolean;
  /** Catégories débutées récemment par un organisme déjà en activité. */
  nouvelles_categories: Categorie[];
  presentiel: boolean;
  distanciel_synchrone: boolean;
  distanciel_asynchrone: boolean;
  accueil_handicap: boolean;
  /** Sessions ou dossiers à contrôler, en clair. */
  echantillon: string;
};

export const CADRAGE_VIDE: Cadrage = {
  categories: [], type_audit: "initial", certifiante: false, alternance: false, periode_entreprise: false,
  plus_de_deux_jours: true, recours_sous_traitance: false, pour_donneur_ordre: "non", premiere_annee: false,
  nouvelles_categories: [], presentiel: true, distanciel_synchrone: false, distanciel_asynchrone: false,
  accueil_handicap: false, echantillon: "",
};

const estCategorie = (v: unknown): v is Categorie => CATEGORIES.some((c) => c.id === v);

/** Relit un cadrage enregistré : champs manquants ou illisibles = valeur par défaut. */
export function lireCadrage(brut: unknown): Cadrage {
  const b = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const oui = (cle: keyof Cadrage) => typeof b[cle] === "boolean" ? b[cle] as boolean : CADRAGE_VIDE[cle] as boolean;
  const cats = (v: unknown) => CATEGORIES.map((c) => c.id).filter((id) => Array.isArray(v) && v.filter(estCategorie).includes(id));
  const categories = cats(b.categories);
  return {
    categories,
    type_audit: TYPES_AUDIT.find((t) => t.id === b.type_audit)?.id ?? CADRAGE_VIDE.type_audit,
    certifiante: oui("certifiante"), alternance: oui("alternance"), periode_entreprise: oui("periode_entreprise"),
    plus_de_deux_jours: oui("plus_de_deux_jours"), recours_sous_traitance: oui("recours_sous_traitance"),
    pour_donneur_ordre: b.pour_donneur_ordre === "en_partie" || b.pour_donneur_ordre === "exclusivement" ? b.pour_donneur_ordre : "non",
    premiere_annee: oui("premiere_annee"),
    nouvelles_categories: cats(b.nouvelles_categories).filter((c) => categories.includes(c)),
    presentiel: oui("presentiel"), distanciel_synchrone: oui("distanciel_synchrone"),
    distanciel_asynchrone: oui("distanciel_asynchrone"), accueil_handicap: oui("accueil_handicap"),
    echantillon: typeof b.echantillon === "string" ? b.echantillon : "",
  };
}

/** Condition remplie pour UNE catégorie. L'apprentissage est toujours certifiant et en alternance ; la VAE vise toujours une certification. */
function conditionRemplie(condition: Condition | undefined, cat: Categorie, c: Cadrage): boolean {
  switch (condition) {
    case undefined: return true;
    case "certifiante": return cat !== "formation" || c.certifiante;
    case "alternance": return cat === "apprentissage" || c.alternance;
    case "entreprise": return cat === "apprentissage" || c.alternance || c.periode_entreprise;
    // Le guide vise les formations de plus de 2 jours : les autres catégories restent contrôlées par prudence.
    case "duree": return cat !== "formation" || c.plus_de_deux_jours;
    case "sous_traitance": return c.recours_sous_traitance;
  }
}

const RAISONS: Record<Condition, string> = {
  certifiante: "Aucune formation certifiante déclarée",
  alternance: "Aucune formation en alternance déclarée",
  entreprise: "Aucune période en entreprise déclarée",
  duree: "Aucune formation de plus de 2 jours déclarée",
  sous_traitance: "Aucun recours à la sous-traitance ou au portage déclaré",
};

export type LigneGrille = {
  indicateur: Indicateur;
  applicable: boolean;
  /** Pourquoi l'indicateur est écarté. */
  raison?: string;
  /** Exigence réduite d'un nouvel entrant à l'audit initial. */
  amenagement?: string;
  note?: string;
};

/** Les 33 indicateurs, avec leur application au périmètre décrit. */
export function construireGrille(c: Cadrage): LigneGrille[] {
  return INDICATEURS.map((indicateur): LigneGrille => {
    const visees = c.categories.filter((cat) => !indicateur.categories || indicateur.categories.includes(cat));
    if (!visees.length) {
      return { indicateur, applicable: false, raison: c.categories.length ? "Hors des catégories d'actions visées" : "Aucune catégorie d'actions choisie" };
    }
    const retenues = visees.filter((cat) => conditionRemplie(indicateur.condition, cat, c));
    if (!retenues.length) return { indicateur, applicable: false, raison: RAISONS[indicateur.condition as Condition] };
    if (indicateur.donneurOrdre === "non_applicable" && c.pour_donneur_ordre === "exclusivement") {
      return { indicateur, applicable: false, raison: "À la charge du donneur d'ordre" };
    }

    const ligne: LigneGrille = { indicateur, applicable: true };
    // Une catégorie déjà exercée impose l'exigence complète, même si une autre débute.
    const nouveau = c.type_audit === "initial" && (c.premiere_annee || retenues.every((cat) => c.nouvelles_categories.includes(cat)));
    if (nouveau && indicateur.nouvelEntrant) {
      ligne.amenagement = indicateur.nouvelEntrant === "surveillance"
        ? "Contrôlé à l'audit de surveillance"
        : "Processus formalisé suffisant, mise en œuvre contrôlée à l'audit de surveillance";
    }
    if (indicateur.donneurOrdre && c.pour_donneur_ordre !== "non") {
      ligne.note = indicateur.donneurOrdre === "non_applicable"
        ? "Non applicable aux prestations réalisées pour un donneur d'ordre"
        : "Selon les missions confiées par le donneur d'ordre";
    }
    return ligne;
  });
}

/** Gravités qu'un écart peut recevoir sur cet indicateur. */
export function gravitesPossibles(numero: number): Gravite[] {
  const i = INDICATEURS.find((x) => x.numero === numero);
  if (!i) return [];
  return i.mineure ? ["mineure", "majeure"] : ["majeure"];
}
