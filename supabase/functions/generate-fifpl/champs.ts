// Champs de l'« Attestation de présence et de règlement » du FIF PL, et les
// règles de calcul qui les pré-remplissent. Module pur (aucun accès réseau ni
// base) : il est couvert par les tests et partagé par le pré-remplissage, la
// proposition de l'IA et l'impression sur le formulaire officiel.

/** Tous les champs du formulaire, dans l'ordre de lecture du document. */
export const CLES = [
  "signataire", "fonction", "organisme", "nda", "stagiaire", "intitule",
  "date_debut", "date_fin", "modalite",
  // Partie 1 — présentiel
  "p1_jours", "p1_demi_journees", "p1_heures",
  "p1_annee1", "p1_jours1", "p1_heures1", "p1_annee2", "p1_jours2", "p1_heures2",
  // Partie 2 — e-learning
  "p2_heures", "p2_etapes", "p2_date_evaluation",
  "p2_annee1", "p2_jours1", "p2_heures1", "p2_annee2", "p2_jours2", "p2_heures2",
  "montant_ht", "montant_ttc", "fait_a", "fait_le", "signataire_nom",
  // « oui » : le cachet et la signature de l'organisme sont apposés sur le document
  "cachet",
  // signataire choisi dans la liste des Paramètres (vide : nom saisi à la main)
  "signataire_id",
] as const;
export type Cle = typeof CLES[number];
export type Champs = Record<Cle, string>;

export const MODALITES = ["presentiel", "elearning", "blended"] as const;
export type Modalite = typeof MODALITES[number];

/** Champs au format « AAAA-MM-JJ ». */
export const CLES_DATE: Cle[] = ["date_debut", "date_fin", "p2_date_evaluation", "fait_le"];

/**
 * Champs que l'IA a le droit de proposer : ce qui demande de lire le dossier
 * (intitulé, dates, décompte des jours et des heures, montants). L'identité de
 * l'organisme, du signataire et du stagiaire vient toujours de la base.
 */
export const CLES_IA: Cle[] = CLES.filter((c) =>
  !["signataire", "fonction", "organisme", "nda", "stagiaire", "fait_a", "fait_le", "signataire_nom", "cachet", "signataire_id"].includes(c));

export function champsVides(): Champs {
  const c = Object.fromEntries(CLES.map((k) => [k, ""])) as Champs;
  c.modalite = "presentiel";
  c.cachet = "oui";
  return c;
}

const estDateIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** « 3 » ou « 3,5 » : nombre à la française, sans décimales inutiles. */
export function nb(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "";
  return String(Math.round(n * 100) / 100).replace(".", ",");
}

/** « 1 200,00 » : montant à deux décimales (espace simple, imprimable en WinAnsi). */
export function montant(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "";
  const [ent, dec] = (Math.round(n * 100) / 100).toFixed(2).split(".");
  return `${ent.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${dec}`;
}

/** Valeur quelconque → texte d'un champ (une ligne, longueur bornée). */
function texteChamp(v: unknown, max = 200): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? String(v).replace(".", ",") : String(v);
  return s.replace(/\s+/g, " ").trim().slice(0, max);
}

/** Jeu de champs complet et propre à partir d'une saisie (écran ou IA). */
export function normaliser(brut: unknown): Champs {
  const src = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const c = champsVides();
  for (const k of CLES) {
    const v = texteChamp(src[k], k === "intitule" ? 300 : 120);
    if (k === "modalite") c.modalite = (MODALITES as readonly string[]).includes(v) ? v : "presentiel";
    else if (k === "cachet") c.cachet = v === "non" ? "non" : "oui";
    else if (CLES_DATE.includes(k)) c[k] = estDateIso(v) ? v : "";
    else c[k] = v;
  }
  return c;
}

export type Creneau = { date: string; demi_journee: string; heures: number };
export type Decompte = {
  jours: number; demiJournees: number; heures: number;
  /** Répartition par année civile (une seule entrée si la formation tient sur une année). */
  parAnnee: { annee: string; jours: number; heures: number }[];
};

/**
 * Décompte FIF PL des demi-journées émargées : une journée dont les créneaux
 * totalisent 6 h ou plus est un « jour entier » ; sinon chaque créneau d'au
 * moins 3 h est une « demi-journée ». Les heures sont toujours additionnées.
 */
export function decompter(creneaux: Creneau[]): Decompte {
  const parJour = new Map<string, number[]>();
  for (const c of creneaux) {
    const d = String(c.date).slice(0, 10);
    const h = Number(c.heures) || 0;
    if (!d || h <= 0) continue;
    parJour.set(d, [...(parJour.get(d) ?? []), h]);
  }
  let jours = 0, demiJournees = 0, heures = 0;
  const annees = new Map<string, { jours: number; heures: number }>();
  for (const [date, hs] of [...parJour.entries()].sort()) {
    const total = hs.reduce((a, b) => a + b, 0);
    let j = 0, d = 0;
    if (total >= 6) j = 1;
    else d = Math.min(2, hs.filter((h) => h >= 3).length);
    jours += j; demiJournees += d; heures += total;
    const a = annees.get(date.slice(0, 4)) ?? { jours: 0, heures: 0 };
    a.jours += j + d / 2; a.heures += total;
    annees.set(date.slice(0, 4), a);
  }
  return {
    jours, demiJournees, heures,
    parAnnee: [...annees.entries()].sort().map(([annee, v]) => ({ annee, ...v })),
  };
}

/** À défaut d'émargement : journées de 7 h, le reste (3 h ou plus) en demi-journée. */
export function decompterDepuisDuree(heures: number): { jours: number; demiJournees: number } {
  const h = Number(heures) || 0;
  if (h <= 0) return { jours: 0, demiJournees: 0 };
  let jours = Math.floor(h / 7);
  let reste = h - jours * 7;
  if (reste >= 6) { jours += 1; reste = 0; }
  return { jours, demiJournees: reste >= 3 ? 1 : 0 };
}

/** Reporte un décompte dans les champs d'une partie (1 = présentiel, 2 = e-learning). */
export function poserDecompte(c: Champs, partie: 1 | 2, d: Decompte): void {
  if (partie === 1) {
    c.p1_jours = nb(d.jours); c.p1_demi_journees = nb(d.demiJournees); c.p1_heures = nb(d.heures);
  } else {
    c.p2_heures = nb(d.heures);
  }
  const p = partie === 1 ? "p1" : "p2";
  // Le détail par année n'est demandé que si la formation chevauche deux années civiles.
  const lignes = d.parAnnee.length === 2 ? d.parAnnee : [];
  for (const i of [1, 2] as const) {
    const l = lignes[i - 1];
    c[`${p}_annee${i}` as Cle] = l?.annee ?? "";
    c[`${p}_jours${i}` as Cle] = l ? nb(l.jours) : "";
    c[`${p}_heures${i}` as Cle] = l ? nb(l.heures) : "";
  }
}

// ── Réponse de l'IA ─────────────────────────────────────────────────────────

/**
 * Modèles à raisonnement : on retire les réflexions puis on extrait le dernier
 * objet JSON équilibré portant `champs`. Jamais de repli sur le texte brut.
 */
export function extraireJson(raw: string): { champs: Record<string, unknown>; remarques?: unknown } | null {
  const s = String(raw ?? "")
    .replace(/<(think|thinking|reasoning|analysis)>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(think|thinking|reasoning|analysis)>[\s\S]*$/i, "")
    .replace(/^[\s\S]*?<\/(think|thinking|reasoning|analysis)>/i, "")
    .replace(/```(?:json)?/gi, "")
    .trim();
  type R = { champs: Record<string, unknown>; remarques?: unknown };
  const ok = (o: unknown): o is R => !!o && typeof o === "object"
    && !!(o as R).champs && typeof (o as R).champs === "object" && !Array.isArray((o as R).champs);
  const essai = (t: string) => { try { return JSON.parse(t); } catch { return null; } };
  const direct = essai(s);
  if (ok(direct)) return direct;
  const candidats: string[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== "{") continue;
    let prof = 0, chaine = false, echap = false;
    for (let j = i; j < s.length; j++) {
      const ch = s[j];
      if (echap) { echap = false; continue; }
      if (ch === "\\") { echap = true; continue; }
      if (ch === '"') { chaine = !chaine; continue; }
      if (chaine) continue;
      if (ch === "{") prof++;
      else if (ch === "}") { prof--; if (prof === 0) { candidats.push(s.slice(i, j + 1)); i = j; break; } }
    }
  }
  for (const cand of candidats.reverse()) { const o = essai(cand); if (ok(o)) return o; }
  return null;
}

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
    let v = texteChamp(proposes[k], k === "intitule" ? 300 : 120);
    if (k === "modalite") {
      v = v.toLowerCase().replace("e-learning", "elearning");
      if (!(MODALITES as readonly string[]).includes(v)) continue;
    } else if (CLES_DATE.includes(k)) {
      // Tolère « JJ/MM/AAAA », fréquent dans les réponses.
      const fr = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (fr) v = `${fr[3]}-${fr[2]}-${fr[1]}`;
      if (!estDateIso(v)) continue;
    } else if (k !== "intitule") {
      // Nombres, années et montants : chiffres, espaces et virgule seulement.
      v = v.replace(/\./g, ",").replace(/[^\d ,]/g, "").trim();
    }
    if (!v || v === champs[k]) continue;
    champs[k] = v;
    modifies.push(k);
  }
  return { champs, modifies };
}

/** Points bloquants avant impression (le formulaire n'a pas de sens sans eux). */
export function manquants(c: Champs): string[] {
  const m: string[] = [];
  if (!c.organisme) m.push("la dénomination de l'organisme");
  if (!c.stagiaire) m.push("le nom et le prénom du stagiaire");
  if (!c.intitule) m.push("l'intitulé de la formation");
  if (!c.date_debut || !c.date_fin) m.push("les dates de début et de fin");
  if (c.date_debut && c.date_fin && c.date_fin < c.date_debut) m.push("une date de fin postérieure à la date de début");
  return m;
}
