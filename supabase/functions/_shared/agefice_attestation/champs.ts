// Champs de l'« Attestation d'assiduité de formation et de règlement » de
// l'AGEFICE (modèle 2025/2026), et les règles de calcul qui les pré-remplissent.
// Module pur (ni réseau ni base) : couvert par les tests, il sert au
// pré-remplissage, à la proposition de l'IA et à l'écriture dans le formulaire.

/** Tous les champs du formulaire, dans l'ordre de lecture du document. */
export const CLES = [
  // « Je soussigné … agissant en qualité de … de … »
  "responsable", "qualite", "organisme", "nda", "region",
  // Stagiaire
  "stagiaire", "entreprise",
  // Formation concernée
  "intitule", "date_debut", "date_fin", "formateur", "nb_participants",
  // Durée en heures : prévue / réalisée, pour chacune des quatre modalités
  "prevue_pres_ind", "realisee_pres_ind", "prevue_pres_col", "realisee_pres_col",
  "prevue_sync", "realisee_sync", "prevue_async", "realisee_async",
  // « Si la facture acquittée n'est pas transmise »
  "reglement", "montant", "montant_lettres", "mode_reglement", "date_reglement",
  // Signature
  "fait_a", "fait_le", "signataire_of", "signataire_stagiaire",
  // « oui » : le cachet et la signature de l'organisme sont apposés sur le document
  "cachet",
] as const;
export type Cle = typeof CLES[number];
export type Champs = Record<Cle, string>;

/** Les quatre lignes du tableau des durées, dans l'ordre du formulaire. */
export const LIGNES_DUREE = ["pres_ind", "pres_col", "sync", "async"] as const;
export type LigneDuree = typeof LIGNES_DUREE[number];
export const LIBELLE_DUREE: Record<LigneDuree, string> = {
  pres_ind: "présentiel individuel", pres_col: "présentiel collectif",
  sync: "distanciel synchrone", async: "distanciel asynchrone",
};

/** Champs au format « AAAA-MM-JJ ». */
export const CLES_DATE: Cle[] = ["date_debut", "date_fin", "fait_le"];
const CLES_DUREE: Cle[] = LIGNES_DUREE.flatMap((l) => [`prevue_${l}` as Cle, `realisee_${l}` as Cle]);
const CLES_NOMBRE: Cle[] = [...CLES_DUREE, "nb_participants", "montant"];

/**
 * Champs que l'IA a le droit de proposer : ce qui demande de lire le dossier
 * (intitulé, dates, formateur, effectif, durées, règlement). L'identité de
 * l'organisme, du signataire et du stagiaire vient toujours de la base.
 */
export const CLES_IA: Cle[] = [
  "intitule", "date_debut", "date_fin", "formateur", "nb_participants", ...CLES_DUREE,
  "montant", "mode_reglement", "date_reglement",
];

export function champsVides(): Champs {
  const c = Object.fromEntries(CLES.map((k) => [k, ""])) as Champs;
  c.reglement = "non";
  c.cachet = "oui";
  return c;
}

const estDateIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** « AAAA-MM-JJ » → « JJ/MM/AAAA » (toute autre valeur est rendue telle quelle). */
export function dateFr(iso: string): string {
  const m = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso ?? "");
}

/** « 3 » ou « 3,5 » : nombre à la française, sans décimales inutiles. */
export function nb(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "";
  return String(Math.round(n * 100) / 100).replace(".", ",");
}

/** « 1 200,00 » : montant à deux décimales. */
export function montant(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "";
  const [ent, dec] = (Math.round(n * 100) / 100).toFixed(2).split(".");
  return `${ent.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${dec}`;
}

/** « 1 200,50 » → 1200.5 ; 0 si la saisie n'est pas un nombre. */
export function lireNombre(s: string): number {
  const n = Number(String(s ?? "").replace(/[\s  €h]/gi, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

// ── Montant en toutes lettres ───────────────────────────────────────────────

const UNITES = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix",
  "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
const DIZAINES = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante", "quatre-vingt", "quatre-vingt"];

/** 0 à 99. */
function dizaines(n: number): string {
  if (n < 20) return UNITES[n];
  const d = Math.floor(n / 10), u = n % 10;
  if (d === 7 || d === 9) {
    // soixante-dix … soixante-dix-neuf, quatre-vingt-dix … quatre-vingt-dix-neuf
    if (d === 7 && u === 1) return "soixante et onze";
    return `${DIZAINES[d]}-${UNITES[10 + u]}`;
  }
  if (u === 0) return d === 8 ? "quatre-vingts" : DIZAINES[d];
  if (u === 1 && d !== 8) return `${DIZAINES[d]} et un`;
  return `${DIZAINES[d]}-${UNITES[u]}`;
}

/** 0 à 999 ; `final` : le nombre termine l'expression (accord de « cents »). */
function centaines(n: number, final: boolean): string {
  const c = Math.floor(n / 100), r = n % 100;
  if (c === 0) return dizaines(r);
  const tete = c === 1 ? "cent" : `${UNITES[c]} cent${r === 0 && final ? "s" : ""}`;
  return r === 0 ? tete : `${tete} ${dizaines(r)}`;
}

/** Entier positif en toutes lettres : 1200 → « mille deux cents ». */
export function entierEnLettres(n: number): string {
  const v = Math.floor(Math.abs(Number(n) || 0));
  if (v === 0) return "zéro";
  if (v >= 1_000_000_000) return String(v);
  const millions = Math.floor(v / 1_000_000), milliers = Math.floor((v % 1_000_000) / 1000), reste = v % 1000;
  const p: string[] = [];
  if (millions) p.push(`${centaines(millions, true)} million${millions > 1 ? "s" : ""}`);
  // « mille » est invariable, et « cent » ne s'accorde pas devant lui (deux cent mille).
  if (milliers) p.push(milliers === 1 ? "mille" : `${centaines(milliers, false).replace(/quatre-vingts$/, "quatre-vingt")} mille`);
  if (reste) p.push(centaines(reste, true));
  return p.join(" ");
}

/**
 * Montant en lettres, sans le mot « euros » : le formulaire l'imprime déjà
 * après le champ (« … euros payés par … »). 1200,5 → « mille deux cents virgule cinquante ».
 */
export function montantEnLettres(n: number): string {
  const v = Math.round((Number(n) || 0) * 100);
  if (v <= 0) return "";
  const euros = Math.floor(v / 100), centimes = v % 100;
  return centimes ? `${entierEnLettres(euros)} virgule ${centimes < 10 ? "zéro " : ""}${entierEnLettres(centimes)}` : entierEnLettres(euros);
}

// ── Saisie ──────────────────────────────────────────────────────────────────

/** Valeur quelconque → texte d'un champ (une ligne, longueur bornée). */
function texteChamp(v: unknown, max = 160): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? String(v).replace(".", ",") : String(v);
  return s.replace(/\s+/g, " ").trim().slice(0, max);
}

/** Jeu de champs complet et propre à partir d'une saisie (écran ou IA). */
export function normaliser(brut: unknown): Champs {
  const src = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const c = champsVides();
  for (const k of CLES) {
    const v = texteChamp(src[k], k === "intitule" ? 300 : 160);
    if (k === "reglement") c.reglement = v === "oui" ? "oui" : "non";
    else if (k === "cachet") c.cachet = v === "non" ? "non" : "oui";
    else if (CLES_DATE.includes(k)) c[k] = estDateIso(v) ? v : "";
    else c[k] = v;
  }
  return c;
}

// ── Durées par modalité ─────────────────────────────────────────────────────

/**
 * Ligne du tableau pour une session, d'après sa modalité et son effectif :
 * à distance en direct = synchrone, e-learning = asynchrone, en salle =
 * individuel (un seul stagiaire) ou collectif (plusieurs). Une session mixte
 * est rangée en présentiel : sa part à distance est à répartir à la main.
 */
export function ligneDe(modalite: string | null | undefined, nbParticipants: number): LigneDuree {
  const m = String(modalite ?? "").toLowerCase();
  if (m === "e-learning" || m === "elearning") return "async";
  if (m === "distanciel") return "sync";
  return nbParticipants > 1 ? "pres_col" : "pres_ind";
}

export type SessionDuree = {
  modalite: string | null; nbParticipants: number;
  /** Heures des demi-journées planifiées de la session. */
  heuresPlanifiees: number;
  /** Heures des demi-journées où le stagiaire a émargé « présent ». */
  heuresPresent: number;
  /** Nombre de demi-journées où le stagiaire a émargé (présent, absent ou excusé). */
  emargees: number;
};
export type Durees = Record<LigneDuree, { prevue: number; realisee: number }>;

/**
 * Répartit les heures prévues et réalisées dans les quatre lignes.
 *
 * Prévue : les demi-journées planifiées ; s'il n'y en a aucune, la durée du
 * plan (`dureePrevue`), portée par la modalité de la première session.
 * Réalisée : les demi-journées émargées « présent » ; pour une session sans
 * aucun émargement du stagiaire, on reprend la durée prévue (signalé par
 * `realiseeEstimee`, à vérifier avant de signer).
 */
export function repartirDurees(sessions: SessionDuree[], dureePrevue: number): { durees: Durees; realiseeEstimee: boolean; sansPlanning: boolean } {
  const durees = Object.fromEntries(LIGNES_DUREE.map((l) => [l, { prevue: 0, realisee: 0 }])) as Durees;
  const planifie = sessions.reduce((a, s) => a + (s.heuresPlanifiees || 0), 0);
  let realiseeEstimee = false;
  if (planifie > 0) {
    for (const s of sessions) {
      const l = ligneDe(s.modalite, s.nbParticipants);
      durees[l].prevue += s.heuresPlanifiees || 0;
      if (s.emargees > 0) durees[l].realisee += s.heuresPresent || 0;
      else if (s.heuresPlanifiees > 0) { durees[l].realisee += s.heuresPlanifiees; realiseeEstimee = true; }
    }
    return { durees, realiseeEstimee, sansPlanning: false };
  }
  const h = Number(dureePrevue) || 0;
  if (h > 0) {
    const s = sessions[0];
    const l = ligneDe(s?.modalite, s?.nbParticipants ?? 1);
    durees[l] = { prevue: h, realisee: h };
    realiseeEstimee = true;
  }
  return { durees, realiseeEstimee, sansPlanning: true };
}

/** Reporte les durées dans les champs (une ligne à zéro reste vide). */
export function poserDurees(c: Champs, d: Durees): void {
  for (const l of LIGNES_DUREE) {
    c[`prevue_${l}` as Cle] = nb(d[l].prevue);
    c[`realisee_${l}` as Cle] = nb(d[l].realisee);
  }
}

// ── Réponse de l'IA ─────────────────────────────────────────────────────────

/**
 * Applique la proposition de l'IA aux champs en cours : seuls les champs
 * autorisés (CLES_IA) sont repris, une valeur vide ou mal formée ne remplace
 * jamais une valeur existante. Renvoie la liste des champs réellement changés.
 */
export function fusionnerIA(actuels: Champs, proposes: Record<string, unknown>): { champs: Champs; modifies: Cle[] } {
  const champs = { ...actuels };
  const modifies: Cle[] = [];
  for (const k of CLES_IA) {
    if (!(k in proposes)) continue;
    let v = texteChamp(proposes[k], k === "intitule" ? 300 : 160);
    if (CLES_DATE.includes(k)) {
      const fr = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (fr) v = `${fr[3]}-${fr[2]}-${fr[1]}`;
      if (!estDateIso(v)) continue;
    } else if (CLES_NOMBRE.includes(k)) {
      v = v.replace(/\./g, ",").replace(/[^\d ,]/g, "").trim();
    }
    if (!v || v === champs[k]) continue;
    champs[k] = v;
    modifies.push(k);
  }
  // Le montant en lettres suit toujours le montant en chiffres.
  if (modifies.includes("montant")) champs.montant_lettres = montantEnLettres(lireNombre(champs.montant));
  return { champs, modifies };
}

/** Points bloquants avant impression (le formulaire n'a pas de sens sans eux). */
export function manquants(c: Champs): string[] {
  const m: string[] = [];
  if (!c.organisme) m.push("le nom de l'organisme de formation");
  if (!c.stagiaire) m.push("le nom et le prénom du stagiaire");
  if (!c.intitule) m.push("l'intitulé de la formation");
  if (!c.date_debut || !c.date_fin) m.push("les dates de démarrage et de fin");
  if (c.date_debut && c.date_fin && c.date_fin < c.date_debut) m.push("une date de fin postérieure à la date de démarrage");
  if (!CLES_DUREE.some((k) => k.startsWith("realisee_") && lireNombre(c[k]) > 0)) m.push("au moins une durée réalisée");
  if (c.reglement === "oui" && !lireNombre(c.montant)) m.push("le montant réglé (ou décochez l'attestation de règlement)");
  return m;
}
