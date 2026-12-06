// Fichiers tableur fabriqués par les agents (outil tableur_creer, outils.ts) : un vrai fichier
// .xlsx ou .csv, rangé dans « Mes ressources », que l'agent peut ensuite joindre à un e-mail
// (mail_proposer_envoi) ou déposer dans Google Drive / OneDrive (fichiers_deposer).
//
// Mêmes règles que les boutons « Excel » et « CSV » du navigateur (src/studio/exportDoc.ts) :
// nombres à la française devenus de vrais nombres, téléphones et codes gardés en texte, CSV au
// format qu'Excel ouvre en français, texte ressemblant à une formule neutralisé. La parité est
// vérifiée par tableur.test.ts. Module pur : le classeur .xlsx est assemblé dans outils.ts (ses
// cellules de texte sont typées « texte » : Excel n'y évalue aucune formule, pas d'apostrophe à ajouter).

/** Valeur d'une cellule : texte, nombre, ou nombre avec son format d'affichage (euros, pourcentage). */
export type Cellule = string | number | { v: number; z: string };
export type Feuille = { nom: string; lignes: Cellule[][] };

export const LIGNES_MAX = 5000;
export const COLONNES_MAX = 60;
export const FORMATS = ["xlsx", "csv"] as const;
export type Format = typeof FORMATS[number];
export const MIMES: Record<Format, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
};

/** Texte d'une cellule Markdown, sans sa mise en forme (gras, italique, code, lien). */
export function texteCellule(brut: string): string {
  return brut
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=$|[\s).,;:!?])/g, "$1$2")
    .replace(/(^|[\s(])_([^_\s][^_]*)_(?=$|[\s).,;:!?])/g, "$1$2")
    .replace(/\\\|/g, "|")
    .replace(/\s+/g, " ").trim();
}

/** Cellules d'une ligne de tableau Markdown (« \| » = barre verticale dans le texte). */
function cellulesLigne(ligne: string): string[] {
  const t = ligne.trim().replace(/^\|/, "").replace(/\|$/, "");
  return t.split(/(?<!\\)\|/).map(texteCellule);
}

/**
 * Nombre écrit à la française (« 1 234,50 € », « 12 % », « -3,5 ») → vrai nombre. Restent en
 * texte : ce qui commence par un zéro (téléphone, code postal) et les longues suites de chiffres.
 */
export function celluleExcel(texte: string): Cellule {
  const t = texte.replace(/[  ]/g, " ").trim();
  const m = /^(-?)\s?(\d{1,3}(?: \d{3})+|\d+)(?:[.,](\d+))?\s?(€|%)?$/.exec(t);
  if (!m) return t;
  const entier = m[2].replace(/ /g, "");
  if ((entier.length > 1 && entier.startsWith("0")) || entier.length > 11) return t;
  const v = Number(`${m[1]}${entier}${m[3] ? `.${m[3]}` : ""}`);
  if (m[4] === "€") return { v, z: m[3] ? '#,##0.00 "€"' : '#,##0 "€"' };
  if (m[4] === "%") {
    const dec = m[3]?.length ?? 0;
    return { v: Number((v / 100).toFixed(dec + 2)), z: dec ? `0.${"0".repeat(dec)}%` : "0%" };
  }
  return v;
}

const RE_TABLEAU = /^\s*\|.*\|\s*$/;
const RE_SEPARATEUR = /^\s*\|?[\s:-]+\|[\s|:-]*$/;

/** Tableaux d'un texte Markdown : une feuille par tableau, nommée d'après le titre qui le précède. */
export function feuillesDe(markdown: string): Feuille[] {
  const lignes = markdown.replace(/\r/g, "").split("\n");
  const feuilles: Feuille[] = [];
  const pris = new Set<string>();
  let titre = "";
  for (let i = 0; i < lignes.length; i++) {
    const l = lignes[i];
    const t = /^(#{1,4})\s+(.*)$/.exec(l);
    if (t) { titre = texteCellule(t[2]); continue; }
    if (!(RE_TABLEAU.test(l) && i + 1 < lignes.length && RE_SEPARATEUR.test(lignes[i + 1]))) continue;
    const tete = cellulesLigne(l);
    const rangs: Cellule[][] = [];
    for (i += 2; i < lignes.length && RE_TABLEAU.test(lignes[i]); i++) rangs.push(cellulesLigne(lignes[i]).map(celluleExcel));
    i--;
    // Nom de feuille Excel : 31 caractères au plus, sans [ ] : * ? / \, unique dans le classeur.
    const base = (titre || `Tableau ${feuilles.length + 1}`).replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || `Tableau ${feuilles.length + 1}`;
    let nom = base;
    for (let k = 2; pris.has(nom.toLowerCase()); k++) nom = `${base.slice(0, 31 - ` (${k})`.length)} (${k})`;
    pris.add(nom.toLowerCase());
    titre = "";
    feuilles.push({ nom, lignes: [tete, ...rangs] });
  }
  return feuilles;
}

/**
 * Cellule d'un CSV français : virgule décimale, sans séparateur de milliers, unité gardée.
 * Un texte qui ressemble à une formule (« =… », « @… », « + » / « - » suivi de lettres) est
 * précédé d'une apostrophe : les tableaux reprennent souvent des données de tiers.
 */
export function celluleCsv(c: Cellule): string {
  let t: string;
  if (typeof c === "number") t = String(c).replace(".", ",");
  else if (typeof c === "object") {
    const dec = /\.(0+)/.exec(c.z)?.[1].length ?? 0;
    t = c.z.includes("%") ? `${(c.v * 100).toFixed(dec).replace(".", ",")}%` : `${c.v.toFixed(dec).replace(".", ",")} €`;
  } else {
    t = c.replace(/\r?\n/g, " ");
    if (/^[=@\t]/.test(t) || /^[+-].*[A-Za-z(]/.test(t)) t = `'${t}`;
  }
  return /[;"]|^\s|\s$/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/** Contenu d'un fichier CSV : point-virgule, fins de ligne Windows, lignes complétées à la largeur du tableau. */
export function csvDe(f: Feuille): string {
  const largeur = Math.max(...f.lignes.map((l) => l.length));
  return f.lignes.map((l) => Array.from({ length: largeur }, (_, k) => celluleCsv(l[k] ?? "")).join(";")).join("\r\n") + "\r\n";
}

/** Octets d'un CSV : UTF-8 avec marque d'ordre, pour qu'Excel lise les accents. */
export function octetsCsv(f: Feuille): Uint8Array {
  return new TextEncoder().encode(`﻿${csvDe(f)}`);
}

/** Nom du fichier : le titre demandé, nettoyé, avec la bonne extension. */
export function nomTableur(titre: string, format: Format): string {
  const t = titre.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\.(xlsx?|csv)$/i, "").replace(/\s+/g, " ").trim().slice(0, 120) || "Tableau";
  return `${t}.${format}`;
}

export type Demande = { ok: true; feuilles: Feuille[]; format: Format; nom: string; lignes: number } | { ok: false; erreur: string };

/** Contrôle de la demande de l'agent : ce qu'il faut fabriquer, ou pourquoi c'est impossible (message pour lui). */
export function preparer(p: { titre: unknown; tableau: unknown; format: unknown }): Demande {
  const titre = String(p.titre ?? "").trim();
  if (!titre) return { ok: false, erreur: "Titre du fichier requis." };
  const format = String(p.format ?? "xlsx").toLowerCase().replace(/^\./, "");
  if (!(FORMATS as readonly string[]).includes(format)) return { ok: false, erreur: "Format inconnu : « xlsx » (Excel) ou « csv »." };
  const feuilles = feuillesDe(String(p.tableau ?? ""));
  if (!feuilles.length) return { ok: false, erreur: "Aucun tableau trouvé : passe un tableau Markdown complet (ligne d'en-têtes, ligne de tirets, puis une ligne par enregistrement)." };
  const lignes = feuilles.reduce((n, f) => n + f.lignes.length - 1, 0);
  if (!lignes) return { ok: false, erreur: "Le tableau n'a aucune ligne de données." };
  if (lignes > LIGNES_MAX) return { ok: false, erreur: `Tableau trop long (${lignes} lignes, ${LIGNES_MAX} au plus par fichier).` };
  if (feuilles.some((f) => f.lignes[0].length > COLONNES_MAX)) return { ok: false, erreur: `Trop de colonnes (${COLONNES_MAX} au plus).` };
  if (format === "csv" && feuilles.length > 1) {
    return { ok: false, erreur: `Un fichier CSV ne contient qu'un tableau, et tu en passes ${feuilles.length} : choisis « xlsx » (une feuille par tableau) ou appelle l'outil une fois par tableau.` };
  }
  return { ok: true, feuilles, format: format as Format, nom: nomTableur(titre, format as Format), lignes };
}
