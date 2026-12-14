// Grille « contrat de travail » du Studio (choix de l'abonnement, maquette du 23/11/2026).
//
// Un contrat (Stage gratuit, Temps partiel, Temps plein, Équipe complète) fixe les heures de
// travail, les badges d'accès aux outils, les responsables et le casier ; des avenants
// s'ajoutent à tout moment. CDD = mensuel sans engagement ; CDI = annuel, 2 mois offerts
// (prix annuel = 10 × le mensuel). Le Stage remplace l'essai gratuit de 7 jours.
//
// 14/12/2026 : Stage limité à 30 jours puis mise en sommeil (données gardées), sans visuels ni
// vidéos ; badge de découverte de 7 jours compté dès la première connexion d'un outil ; budget IA
// en euros par contrat ; le temps de travail s'affiche en missions (1 h = 20 missions).
//
// Fichier PUR (aucune dépendance) : le navigateur l'importe aussi pour calculer le bulletin
// (src/studio/pages/Contrat.tsx). Changer un montant impose une nouvelle version de clé Stripe
// (VERSION) : un prix Stripe ne se modifie pas.

export const VERSION = "v4"; // v4 (23/11) : nouveaux prix des avenants ; v3 encore lue
/** 1 heure de travail = 20 missions (= 20 demandes au quota du mois). */
export const ACTIONS_PAR_HEURE = 20;
/** Durée du Stage gratuit ; ensuite l'espace est mis en sommeil jusqu'à un contrat payant. */
export const STAGE_JOURS = 30;
/** Visuels et vidéos par mois : aucun en Stage, ceux-ci dans tout contrat payant. */
export const MEDIAS_STAGE = { visuels: 0, videos: 0 };
export const MEDIAS_CONTRAT = { visuels: 30, videos: 5 };
/** Budget IA du mois (coût réel des modèles, en euros) : 30 % du prix HT du contrat et de ses avenants. */
export const PART_BUDGET_IA = 0.3;
/** Budget IA du mois en Stage, en euros. */
export const BUDGET_IA_STAGE = 2;

const nombreFr = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 2 }).replace(/\u202f/g, "\u00a0");
/** Missions par mois pour un temps de travail donné. */
export const missions = (heures: number) => Math.round(heures * ACTIONS_PAR_HEURE);
/** « 1 500 missions par mois (75 h de travail) » : la mission d'abord, l'heure en repère. */
export const libelleTemps = (heures: number) => `${nombreFr(missions(heures))} missions par mois (${nombreFr(heures)} h de travail)`;
/** CDI : 12 mois pour le prix de 10. */
export const MOIS_PAYES_CDI = 10;
export const INTEGRATION_HT = 490;

export type ContratId = "stage" | "partiel" | "plein" | "equipe";
export type Contrat = {
  id: ContratId; nom: string; rythme: string; prix: number; heures: number; badges: number; responsables: number;
  go: number; expert: boolean; astreinte: boolean; sav: boolean; reco?: boolean; accroche: string; points: string[];
};

export const CONTRATS: Contrat[] = [
  {
    id: "stage", nom: "Stage", rythme: `Gratuit pendant ${STAGE_JOURS} jours`, prix: 0, heures: 10, badges: 0, responsables: 1, go: 1,
    expert: false, astreinte: false, sav: false, accroche: "Pour découvrir, avec un de vos outils relié 7 jours",
    points: ["Agents illimités, modèle standard", libelleTemps(10), "1 badge d'accès offert 7 jours, dès votre première connexion d'outil", "Pas de visuels ni de vidéos", "1 responsable, casier de 1 Go"],
  },
  {
    id: "partiel", nom: "Temps partiel", rythme: "Mi-temps", prix: 59, heures: 75, badges: 3, responsables: 1, go: 25,
    expert: false, astreinte: false, sav: false, accroche: "Pour déléguer les tâches répétitives",
    points: [libelleTemps(75), "30 visuels et 5 vidéos par mois", "3 badges d'accès à vos outils", "Formation continue incluse", "1 responsable, casier de 25 Go"],
  },
  {
    id: "plein", nom: "Temps plein", rythme: "35 heures", prix: 149, heures: 151.67, badges: 6, responsables: 2, go: 25,
    expert: true, astreinte: true, sav: false, reco: true, accroche: "Pour piloter l'entreprise au quotidien",
    points: [libelleTemps(151.67), "30 visuels et 5 vidéos par mois", "6 badges d'accès à vos outils", "Qualification Expert et astreinte", "2 responsables, casier de 25 Go"],
  },
  {
    id: "equipe", nom: "Équipe complète", rythme: "Temps plein renforcé", prix: 287, heures: 201.67, badges: 12, responsables: 3, go: 100,
    expert: true, astreinte: true, sav: true, accroche: "Avec un interlocuteur SAV dédié",
    points: [`${libelleTemps(201.67)}, dont 50 h supplémentaires`, "30 visuels et 5 vidéos par mois", "12 badges d'accès à vos outils", "Qualification Expert et astreinte", "Accès premium au SAV : un interlocuteur dédié, réponse sous 4 h ouvrée", "3 responsables, archives de 100 Go"],
  },
];

export type CompteurId = "heures" | "badges" | "responsables" | "archives";
export type InterrupteurId = "expert" | "astreinte";
export type Avenant = { id: CompteurId | InterrupteurId; nom: string; description: string; prix: number; unite: string; libelle: string };

/** Avenants à quantité. */
export const COMPTEURS: (Avenant & { id: CompteurId })[] = [
  { id: "heures", nom: "Heures supplémentaires", description: "Par lot de 20 h (400 missions), quand vos agents dépassent leur temps de travail", prix: 19.9, unite: "/ lot de 20 h / mois", libelle: "lot d'heures supplémentaires" },
  { id: "badges", nom: "Badges d'accès supplémentaires", description: "Un outil de plus ouvert à vos agents : messagerie, agenda, logiciel de caisse…", prix: 9.9, unite: "/ badge / mois", libelle: "badge d'accès" },
  { id: "responsables", nom: "Responsables supplémentaires", description: "Un membre de votre équipe qui donne des consignes aux agents", prix: 14.9, unite: "/ responsable / mois", libelle: "responsable" },
  { id: "archives", nom: "Armoire d'archives", description: "100 Go de plus pour vos documents", prix: 9.9, unite: "/ 100 Go / mois", libelle: "armoire d'archives" },
];
export const HEURES_PAR_LOT = 20;
export const GO_PAR_ARMOIRE = 100;

/** Avenants oui / non (inclus d'office dans certains contrats). */
export const INTERRUPTEURS: (Avenant & { id: InterrupteurId })[] = [
  { id: "expert", nom: "Promotion : qualification Expert", description: "Vos agents passent sur le modèle d'IA supérieur pour les tâches délicates", prix: 29.9, unite: "/ mois", libelle: "qualification Expert" },
  { id: "astreinte", nom: "Astreinte", description: "Une personne d'Aissociate répond en priorité, sous 4 h ouvrées", prix: 29.9, unite: "/ mois", libelle: "astreinte" },
];

export type Choix = {
  contrat: ContratId; cdi: boolean;
  heures: number; badges: number; responsables: number; archives: number;
  expert: boolean; astreinte: boolean;
};

export const CHOIX_STAGE: Choix = { contrat: "stage", cdi: false, heures: 0, badges: 0, responsables: 0, archives: 0, expert: false, astreinte: false };

export const contrat = (id: string): Contrat => CONTRATS.find((c) => c.id === id) ?? CONTRATS[0];
const entier = (v: unknown, max = 50) => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)));

/** Choix reçu du navigateur : bornes, avenants inclus au contrat retirés. */
export function normaliser(v: unknown): Choix {
  const o = (v ?? {}) as Record<string, unknown>;
  const c = contrat(String(o.contrat ?? ""));
  return {
    contrat: c.id, cdi: o.cdi === true,
    heures: entier(o.heures), badges: entier(o.badges), responsables: entier(o.responsables, 20), archives: entier(o.archives, 20),
    expert: !c.expert && o.expert === true, astreinte: !c.astreinte && o.astreinte === true,
  };
}

const arrondi = (n: number) => Math.round(n * 100) / 100;

export type Ligne = { cle: string; libelle: string; detail: string; quantite: number; mensuel_ht: number; montant_ht: number };

/**
 * Bulletin mensuel : une ligne par élément facturé. `mensuel_ht` est le prix unitaire mensuel ;
 * `montant_ht` le total de la ligne. La remise CDI est une ligne à part (négative), lissée au mois.
 */
export function bulletin(ch: Choix) {
  const c = contrat(ch.contrat);
  const lignes: Ligne[] = [{ cle: `contrat_${c.id}`, libelle: "Salaire de base", detail: `Contrat ${c.nom.toLowerCase()}`, quantite: 1, mensuel_ht: c.prix, montant_ht: c.prix }];
  for (const a of COMPTEURS) {
    const q = ch[a.id];
    if (q > 0) lignes.push({ cle: `avenant_${a.id}`, libelle: a.nom, detail: `${q} × ${a.prix.toFixed(2).replace(".", ",")} €`, quantite: q, mensuel_ht: a.prix, montant_ht: arrondi(q * a.prix) });
  }
  for (const a of INTERRUPTEURS) {
    if (ch[a.id] && !c[a.id]) lignes.push({ cle: `avenant_${a.id}`, libelle: a.nom, detail: "Avenant", quantite: 1, mensuel_ht: a.prix, montant_ht: a.prix });
  }
  const brut = arrondi(lignes.reduce((t, l) => t + l.montant_ht, 0));
  const remise = ch.cdi && brut > 0 ? arrondi(brut * (12 - MOIS_PAYES_CDI) / 12) : 0;
  const mensuel = arrondi(brut - remise);
  return { lignes, brut_ht: brut, remise_cdi_ht: remise, mensuel_ht: mensuel, annuel_ht: ch.cdi ? arrondi(brut * MOIS_PAYES_CDI) : null, payant: brut > 0 };
}

/**
 * Budget IA du mois en euros : plafond du coût réel des modèles (OpenRouter), pour qu'un usage
 * intensif (Expert notamment) ne fasse pas passer un contrat à perte. Au-delà, les agents
 * s'arrêtent jusqu'au mois suivant ou jusqu'à un avenant.
 */
export function budgetIaMois(ch: Choix): number {
  const brut = bulletin(ch).brut_ht;
  return brut > 0 ? arrondi(brut * PART_BUDGET_IA) : BUDGET_IA_STAGE;
}

/** Ce que le contrat ouvre réellement dans l'espace (appliqué par le Studio). */
export function droits(ch: Choix) {
  const c = contrat(ch.contrat);
  const heures = arrondi(c.heures + ch.heures * HEURES_PAR_LOT);
  const medias = c.prix > 0 ? MEDIAS_CONTRAT : MEDIAS_STAGE;
  return {
    heures,
    missions: missions(heures),
    quota_messages_mois: missions(heures),
    quota_images_mois: medias.visuels,
    quota_videos_mois: medias.videos,
    budget_ia_mois_eur: budgetIaMois(ch),
    connecteurs_max: c.badges + ch.badges,
    max_utilisateurs: c.responsables + ch.responsables,
    stockage_go: c.go + ch.archives * GO_PAR_ARMOIRE,
    expert: c.expert || ch.expert,
    astreinte: c.astreinte || ch.astreinte,
    sav: c.sav,
  };
}

// ─── Badge de découverte du Stage ────────────────────────────────────────────
// Le Stage n'a aucun badge d'accès, sauf un, offert pendant 7 jours à partir de la première
// connexion d'un outil (colonne decouverte_debut, posée au premier lien autorisé). Tant
// qu'aucun outil n'a été relié, le badge attend. Ensuite, sans contrat ni avenant « badge », la
// connexion reste en place mais les agents ne l'utilisent plus (un contrat la rend aussitôt).

export const BADGE_DECOUVERTE_JOURS = 7;
export const BADGES_DECOUVERTE = 1;

// Option Prospection de Sam (prospection_option.ts) : contacts prépayés, hors contrat et hors avenants.
// Valeurs par défaut du pack (réglables dans studio_config) et cadeau du Stage ; reprises par le site et les CGV.
export const PROSPECTION = { prix: 15, contacts: 1000, offertsStage: 10 };

/** Ce qu'il faut de l'espace pour compter ses badges (studio_workspaces). */
export type EspaceBadges = { contrat?: string | null; connecteurs_max?: number | null; decouverte_debut?: string | null };

/** Fin du badge de découverte ; null hors Stage ou tant qu'aucun outil n'a été relié. */
export function finDecouverte(ws: EspaceBadges): Date | null {
  if (ws.contrat !== "stage" || !ws.decouverte_debut) return null;
  const debut = new Date(ws.decouverte_debut).getTime();
  return Number.isFinite(debut) ? new Date(debut + BADGE_DECOUVERTE_JOURS * 86_400_000) : null;
}

/** Badge de découverte utilisable : pas encore commencé, ou dans ses 7 jours. */
export function decouverteEnCours(ws: EspaceBadges, maintenant = new Date()): boolean {
  if (ws.contrat !== "stage") return false;
  if (!ws.decouverte_debut) return true;
  const fin = finDecouverte(ws);
  return fin !== null && maintenant < fin;
}

/** Badges utilisables aujourd'hui : ceux du contrat, plus celui de découverte ; null = sans limite. */
export function badgesEffectifs(ws: EspaceBadges, maintenant = new Date()): number | null {
  if (ws.connecteurs_max == null) return null;
  return ws.connecteurs_max + (decouverteEnCours(ws, maintenant) ? BADGES_DECOUVERTE : 0);
}

/** Stage sans aucun badge utilisable : les connexions de l'espace sont suspendues pour les agents. */
export function connexionsSuspendues(ws: EspaceBadges, maintenant = new Date()): boolean {
  return ws.contrat === "stage" && badgesEffectifs(ws, maintenant) === 0;
}

/** Le premier lien autorisé doit-il démarrer les 7 jours du badge de découverte ? */
export function demarreDecouverte(ws: EspaceBadges): boolean {
  return ws.contrat === "stage" && !ws.decouverte_debut;
}

/** État du badge de découverte pour l'écran ; null hors Stage. `fin` null : pas encore commencé. */
export function etatDecouverte(ws: EspaceBadges, maintenant = new Date()) {
  if (ws.contrat !== "stage") return null;
  const fin = finDecouverte(ws);
  if (!fin) return { fin: null, jours_restants: BADGE_DECOUVERTE_JOURS, termine: false, commence: false };
  const reste = fin.getTime() - maintenant.getTime();
  return { fin: fin.toISOString(), jours_restants: Math.max(0, Math.ceil(reste / 86_400_000)), termine: reste <= 0, commence: true };
}

// ─── Durée du Stage ──────────────────────────────────────────────────────────

/** Fin du Stage d'un espace créé maintenant. */
export const finStage = (depuis = new Date()) => new Date(depuis.getTime() + STAGE_JOURS * 86_400_000).toISOString();

// ─── Stripe ──────────────────────────────────────────────────────────────────

/** Clé de prix Stripe (lookup_key) d'un élément de la grille, mensuel ou annuel. */
export const clePrix = (element: string, cdi: boolean) => `studio_${VERSION}_${element}_${cdi ? "an" : "mois"}`;

/** Éléments payants à souscrire (le contrat à 0 € n'a pas de ligne Stripe). */
export function articles(ch: Choix): { element: string; nom: string; quantite: number; centimes: number }[] {
  const facteur = ch.cdi ? MOIS_PAYES_CDI : 1;
  return bulletin(ch).lignes.filter((l) => l.mensuel_ht > 0).map((l) => ({
    element: l.cle, nom: l.cle.startsWith("contrat_") ? `Studio IA — contrat ${contrat(ch.contrat).nom.toLowerCase()}` : `Studio IA — ${l.libelle.toLowerCase()}`,
    quantite: l.quantite, centimes: Math.round(l.mensuel_ht * facteur * 100),
  }));
}

/** Choix reconstitué depuis les articles d'un abonnement Stripe ; null si ce n'est pas un contrat de cette grille. */
export function choixDepuisArticles(items: { lookup_key?: string | null; quantite: number }[]): Choix | null {
  const re = new RegExp(`^studio_(?:v3|${VERSION})_(contrat_[a-z]+|avenant_[a-z]+)_(mois|an)$`);
  const ch: Choix = { ...CHOIX_STAGE };
  let trouve = false;
  for (const it of items) {
    const m = re.exec(String(it.lookup_key ?? ""));
    if (!m) continue;
    trouve = true;
    ch.cdi = m[2] === "an";
    const [genre, id] = m[1].split("_");
    if (genre === "contrat") ch.contrat = contrat(id).id;
    else if (id === "expert" || id === "astreinte") ch[id] = true;
    else if (id === "heures" || id === "badges" || id === "responsables" || id === "archives") ch[id] = it.quantite;
  }
  return trouve ? normaliser(ch) : null;
}

// ── Responsables (responsables.ts) : règle pure, testée ici ──
export type Responsable = {
  id: string; email: string; prenom: string | null; nom: string | null; role: string; actif: boolean; created_at: string;
};

/**
 * Comptes à désactiver pour revenir à `max` comptes actifs : le propriétaire est toujours gardé,
 * puis les membres les plus anciens. Renvoie les identifiants des membres en trop, du plus récent au plus ancien.
 */
export function enTrop(comptes: Responsable[], max: number): string[] {
  const actifs = comptes.filter((c) => c.actif);
  const limite = Math.max(1, Math.floor(max));
  if (actifs.length <= limite) return [];
  const ordre = [...actifs].sort((a, b) =>
    (a.role === "proprietaire" ? 0 : 1) - (b.role === "proprietaire" ? 0 : 1) || a.created_at.localeCompare(b.created_at));
  return ordre.slice(limite).filter((c) => c.role !== "proprietaire").reverse().map((c) => c.id);
}
