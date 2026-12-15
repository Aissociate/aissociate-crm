import type { Facture, Financeur, FinancementType } from './database.types';

/**
 * Factures émises hors du CRM (numéros AA-MM-rang) : lecture et contrôle des
 * valeurs saisies ou importées, et calcul du cadre C du bilan pédagogique et
 * financier. Aucune dépendance au navigateur ni à la base : tout est testable.
 */

// ── Financement ────────────────────────────────────────────────────────────

export const FINANCEMENT_LABELS: Record<FinancementType, string> = {
  entreprise: 'Entreprise (fonds propres)',
  opco: 'OPCO',
  transition_pro: 'Transitions Pro',
  cpf: 'CPF',
  france_travail: 'France Travail',
  pole_emploi: 'Pôle emploi',
  conseil_regional: 'Conseil régional',
  agefice: 'AGEFICE / fonds de non-salariés',
  particulier: 'Particulier (fonds propres)',
  autre: 'Autre',
};
/** Types proposés à la saisie (Pôle emploi est l'ancien nom de France Travail). */
export const FINANCEMENT_TYPES: FinancementType[] = [
  'entreprise', 'opco', 'cpf', 'agefice', 'france_travail', 'conseil_regional', 'transition_pro', 'particulier', 'autre',
];

const sansAccent = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Mots qui désignent un type de financement dans un tableau de factures.
const FINANCEMENT_MOTS: [RegExp, FinancementType][] = [
  [/\b(opco|akto|atlas|opcommerce|constructys|afdas|ocapiat|uniformation|opco ?ep|opco ?2i|opco mobilites|opco sante)\b/, 'opco'],
  [/\b(cpf|compte personnel|caisse des depots|mon compte formation)\b/, 'cpf'],
  [/\b(agefice|fifpl|fif pl|fafcea|vivea|faf)\b/, 'agefice'],
  [/\b(france travail|pole emploi)\b/, 'france_travail'],
  [/\b(region|conseil regional)\b/, 'conseil_regional'],
  [/\b(transition|transitions) pro\b/, 'transition_pro'],
  [/\b(particulier|stagiaire|personnel|individuel)\b/, 'particulier'],
  [/\b(entreprise|societe|employeur|fonds propres|direct)\b/, 'entreprise'],
  [/\bautre\b/, 'autre'],
];

/** Reconnaît un type de financement dans un texte libre (« OPCO EP », « cpf »…). */
export function lireFinancement(texte: string): FinancementType | null {
  const t = sansAccent(texte ?? '');
  if (!t) return null;
  const cle = t.replace(/ /g, '_') as FinancementType;
  if (cle in FINANCEMENT_LABELS) return cle;
  for (const [re, type] of FINANCEMENT_MOTS) if (re.test(t)) return type;
  return null;
}

// ── Lecture des valeurs ────────────────────────────────────────────────────

/** Numéro des factures émises hors CRM : année, mois, rang (26-08-6). */
export const NUMERO_HORS_CRM = /^(\d{2})-(\d{2})-(\d+)$/;

/** Retire espaces et tirets typographiques : « 26 – 08 – 6 » → « 26-08-6 ». */
export function normaliserNumero(brut: string): string {
  return (brut ?? '').replace(/[‐-―−]/g, '-').replace(/\s+/g, '').trim();
}

/** « 1 234,56 € », « 1,234.56 », « 1234 » → nombre ; illisible → null. */
export function lireMontant(brut: string): number | null {
  let s = (brut ?? '').replace(/[\s  €]/g, '').replace(/(eur|ht|ttc)$/i, '');
  if (!s) return null;
  const virgule = s.lastIndexOf(',');
  const point = s.lastIndexOf('.');
  if (virgule !== -1 && point !== -1) {
    // Le dernier des deux est le séparateur décimal, l'autre sépare les milliers.
    s = virgule > point ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (virgule !== -1) {
    s = s.replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s) * 100) / 100;
}

/** « 14/09/2026 », « 14-09-26 », « 2026-09-14 » → « 2026-09-14 » ; illisible → null. */
export function lireDate(brut: string): string | null {
  const s = (brut ?? '').trim();
  if (!s) return null;
  let a: number, m: number, j: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (r) { a = +r[1]; m = +r[2]; j = +r[3]; }
  else {
    r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
    if (!r) return null;
    j = +r[1]; m = +r[2]; a = r[3].length === 2 ? 2000 + +r[3] : +r[3];
  }
  const d = new Date(Date.UTC(a, m - 1, j));
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== j) return null;
  return `${a}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
}

/** Taux de TVA en % : vide, « exonéré » ou « 0 » → 0 ; « 8,5 % » → 8.5. */
export function lireTauxTva(brut: string): number | null {
  const s = sansAccent(brut ?? '');
  if (!s || /exon|sans|non/.test(s)) return 0;
  const n = lireMontant((brut ?? '').replace('%', ''));
  return n === null || n < 0 || n > 100 ? null : n;
}

/** « oui », « réglée », « payé », « x », « 1 » → true ; « non », « en attente », vide → false. */
export function lireRegle(brut: string): boolean | null {
  const s = sansAccent(brut ?? '');
  if (!s) return false;
  if (/^(oui|o|x|1|vrai|true|ok|regle|reglee|paye|payee|solde|soldee|encaisse|encaissee)$/.test(s)) return true;
  if (/^(non|n|0|faux|false|en attente|a regler|impaye|impayee|non regle|non reglee|non paye|non payee|envoyee|du|due)$/.test(s)) return false;
  return null;
}

// ── Contrôle d'une facture ─────────────────────────────────────────────────

/** Valeurs telles que saisies ou lues dans un fichier (tout en texte). */
export type FactureBrute = {
  numero: string;
  date_emission: string;
  client: string;
  montant_ht: string;
  tva?: string;
  financement?: string;
  regle?: string;
  date_reglement?: string;
  objet?: string;
};

/** Facture contrôlée, prête à être enregistrée. */
export type FacturePrete = {
  numero: string;
  date_emission: string;
  client_nom: string;
  total_ht: number;
  tva_taux: number;
  tva_exoneree: boolean;
  total_tva: number;
  total_ttc: number;
  financement_type: FinancementType | null;
  statut: 'payee' | 'envoyee';
  date_reglement: string | null;
  objet: string | null;
  origine: 'hors_crm';
};

export type Controle = {
  /** Empêchent l'enregistrement. */
  erreurs: string[];
  /** À vérifier, sans empêcher l'enregistrement. */
  alertes: string[];
  facture: FacturePrete | null;
};

const arrondi = (n: number) => Math.round(n * 100) / 100;

/**
 * Contrôle une facture saisie ou importée.
 * `numerosPris` : numéros déjà enregistrés (ou déjà vus plus haut dans le même
 * fichier). `financementConnu` : la facture est déjà rattachée à un financeur
 * du CRM, le type de financement n'a donc pas à être lu dans le texte.
 */
export function controlerFacture(
  b: FactureBrute,
  opts: { numerosPris?: Set<string>; financementConnu?: boolean } = {},
): Controle {
  const erreurs: string[] = [];
  const alertes: string[] = [];

  const numero = normaliserNumero(b.numero);
  const num = NUMERO_HORS_CRM.exec(numero);
  if (!numero) erreurs.push('Numéro manquant');
  else if (!num) erreurs.push(`Numéro « ${numero} » : attendu sous la forme AA-MM-rang (ex. 26-08-6)`);
  else if (+num[2] < 1 || +num[2] > 12) erreurs.push(`Numéro « ${numero} » : le mois doit être entre 01 et 12`);
  if (numero && opts.numerosPris?.has(numero)) erreurs.push(`Numéro « ${numero} » déjà présent`);

  const date = lireDate(b.date_emission);
  if (!b.date_emission?.trim()) erreurs.push('Date de facture manquante');
  else if (!date) erreurs.push(`Date « ${b.date_emission} » illisible (attendu JJ/MM/AAAA)`);
  if (date && num && (date.slice(2, 4) !== num[1] || date.slice(5, 7) !== num[2])) {
    alertes.push(`Le numéro ${numero} ne correspond pas au mois de la date (${date.slice(5, 7)}/${date.slice(0, 4)})`);
  }

  const client = (b.client ?? '').trim();
  if (!client) erreurs.push('Client manquant');

  const ht = lireMontant(b.montant_ht);
  if (!b.montant_ht?.trim()) erreurs.push('Montant HT manquant');
  else if (ht === null) erreurs.push(`Montant « ${b.montant_ht} » illisible`);
  else if (ht === 0) erreurs.push('Montant HT nul');
  else if (ht < 0) alertes.push('Montant négatif : compté comme un avoir');

  const taux = lireTauxTva(b.tva ?? '');
  if (taux === null) erreurs.push(`TVA « ${b.tva} » illisible (attendu un taux en %, ex. 0 ou 8,5)`);

  let financement: FinancementType | null = null;
  if (!opts.financementConnu) {
    financement = lireFinancement(b.financement ?? '');
    if (!b.financement?.trim()) erreurs.push('Financeur manquant');
    else if (!financement) erreurs.push(`Financeur « ${b.financement} » non reconnu`);
  }

  const dateReglement = b.date_reglement?.trim() ? lireDate(b.date_reglement) : null;
  if (b.date_reglement?.trim() && !dateReglement) erreurs.push(`Date de règlement « ${b.date_reglement} » illisible`);
  const regleLu = lireRegle(b.regle ?? '');
  if (regleLu === null) erreurs.push(`Statut « ${b.regle} » non reconnu (attendu réglée / non réglée)`);
  // Une date de règlement vaut « réglée », même si la colonne du statut est vide.
  const regle = regleLu === true || (!!dateReglement && !(b.regle ?? '').trim());
  if (dateReglement && regleLu === false && (b.regle ?? '').trim()) {
    alertes.push('Date de règlement renseignée sur une facture marquée non réglée : date ignorée');
  }
  if (regle && dateReglement && date && dateReglement < date) alertes.push('Règlement antérieur à la date de facture');
  if (regle && !dateReglement) alertes.push('Réglée, sans date de règlement');

  if (erreurs.length || ht === null || taux === null || !date) return { erreurs, alertes, facture: null };

  const tva = arrondi(ht * taux / 100);
  return {
    erreurs, alertes,
    facture: {
      numero, date_emission: date, client_nom: client,
      total_ht: ht, tva_taux: taux, tva_exoneree: taux === 0, total_tva: tva, total_ttc: arrondi(ht + tva),
      financement_type: financement,
      statut: regle ? 'payee' : 'envoyee',
      date_reglement: regle ? dateReglement : null,
      objet: b.objet?.trim() || null,
      origine: 'hors_crm',
    },
  };
}

/**
 * Numéro proposé pour la prochaine facture : année et mois de la date, rang
 * suivant le plus grand rang déjà connu sur l'année (le rang ne repart pas à
 * zéro chaque mois : 26-01-1 … 26-08-6).
 */
export function numeroSuivant(numeros: string[], dateIso: string): string {
  const aa = dateIso.slice(2, 4);
  const mm = dateIso.slice(5, 7);
  let max = 0;
  for (const n of numeros) {
    const r = NUMERO_HORS_CRM.exec(n);
    if (r && r[1] === aa) max = Math.max(max, +r[3]);
  }
  return `${aa}-${mm}-${max + 1}`;
}

// ── Bilan pédagogique et financier, cadre C ────────────────────────────────

/** Rubriques du cadre C du Cerfa 10443, par type de financement. */
export const BPF_RUBRIQUES: { code: string; label: string; types: FinancementType[] }[] = [
  { code: 'C.1', label: 'Entreprises (fonds propres)', types: ['entreprise'] },
  { code: 'C.2', label: 'OPCO / dispositifs paritaires', types: ['opco', 'transition_pro'] },
  { code: 'C.3', label: 'CPF (Caisse des dépôts)', types: ['cpf'] },
  { code: 'C.4', label: 'Pouvoirs publics (France Travail, Région…)', types: ['france_travail', 'pole_emploi', 'conseil_regional'] },
  { code: 'C.5', label: "Fonds d'assurance formation de non-salariés (AGEFICE…)", types: ['agefice'] },
  { code: 'C.6', label: 'Particuliers (fonds propres)', types: ['particulier'] },
  { code: 'C.7', label: 'Autres origines', types: ['autre'] },
];

type FactureBilan = Pick<Facture, 'date_emission' | 'statut' | 'total_ht' | 'financeur_id' | 'financement_type'>;

/** Une facture compte dans le bilan si elle a réellement été émise. */
export const estEmise = (f: Pick<Facture, 'statut'>) => f.statut !== 'brouillon' && f.statut !== 'annulee';

/** Type de financement d'une facture : celui du financeur rattaché, sinon celui saisi. */
export function typeFinancement(
  f: Pick<Facture, 'financeur_id' | 'financement_type'>,
  financeurs: Map<string, Pick<Financeur, 'type'>>,
): FinancementType | null {
  return (f.financeur_id ? financeurs.get(f.financeur_id)?.type : undefined) ?? f.financement_type ?? null;
}

/**
 * Cadre C : produits de l'exercice (factures émises dans l'année, hors
 * brouillons et annulées), ventilés par rubrique. Une facture sans financement
 * connu est comptée en C.6 (particulier / règlement direct).
 */
export function produitsCadreC(
  factures: FactureBilan[],
  financeurs: Pick<Financeur, 'id' | 'type'>[],
  annee: number,
) {
  const finById = new Map(financeurs.map((f) => [f.id, f]));
  const y = String(annee);
  const factAnnee = factures.filter((f) => f.date_emission.startsWith(y) && estEmise(f));
  const produits = BPF_RUBRIQUES.map((r) => {
    const rows = factAnnee.filter((f) => {
      const t = typeFinancement(f, finById);
      return t ? r.types.includes(t) : r.code === 'C.6';
    });
    return { ...r, montant: arrondi(rows.reduce((s, f) => s + (Number(f.total_ht) || 0), 0)), nb: rows.length };
  });
  return { produits, total: arrondi(produits.reduce((s, p) => s + p.montant, 0)), nb: factAnnee.length };
}

/** Dernière facture émise connue (toutes années), pour repérer un trou de saisie. */
export function derniereFacture<T extends Pick<Facture, 'date_emission' | 'statut'>>(factures: T[]): T | null {
  let der: T | null = null;
  for (const f of factures) if (estEmise(f) && (!der || f.date_emission > der.date_emission)) der = f;
  return der;
}

/** Nombre de jours entiers écoulés depuis une date « AAAA-MM-JJ ». */
export function joursDepuis(dateIso: string, aujourdhui = new Date()): number {
  const d = new Date(`${dateIso.slice(0, 10)}T00:00:00`);
  const t = new Date(aujourdhui.getFullYear(), aujourdhui.getMonth(), aujourdhui.getDate());
  return Math.round((t.getTime() - d.getTime()) / 86_400_000);
}

/** Au-delà de ce délai sans nouvelle facture, la page du bilan le signale. */
export const SEUIL_TROU_SAISIE_JOURS = 45;
