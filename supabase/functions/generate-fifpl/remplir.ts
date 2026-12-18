// Impression des champs sur le formulaire officiel du FIF PL.
//
// Le PDF publié par le FIF PL (attestation_unique.pdf, version de mai 2026) est
// un document plat, sans champ de formulaire : on écrit donc chaque valeur à
// l'emplacement de sa case, par-dessus la page d'origine laissée intacte. Les
// coordonnées ci-dessous sont celles de cette version ; si le FIF PL republie
// un formulaire à la mise en page différente, elles sont à relever de nouveau.
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "npm:pdf-lib@1.17.1";
import type { Champs } from "./champs.ts";
import { apposerCachet, type ImagesCachet } from "../_shared/cachet.ts";

// Les polices standard PDF sont encodées WinAnsi : on retire ce qui n'y entre pas.
function clean(s: unknown): string {
  return String(s ?? "")
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-")
    .replace(/…/g, "...").replace(/[  ]/g, " ")
    .replace(/[^\x20-\xFF€]/g, "");
}

const ENCRE = rgb(0.04, 0.06, 0.22);

/** Bornes horizontales des colonnes des parties 1 et 2 (cases blanches). */
const COL = { a: [127.6, 255.2], b: [269.1, 396.8], c: [410.7, 538.3] } as const;
/** Cases des lignes « Année / Nbre de jours / Nbre d'heures ». */
const COL_AN = { annee: [150.5, 255.2], jours: [311, 396.8], heures: [455.5, 538.3] } as const;

/**
 * `cachet` : cachet de l'organisme et signature du responsable choisi. Le formulaire du
 * FIF PL a deux cadres distincts : le cachet va dans « Cachet obligatoire de
 * l'organisme de formation », la signature dans le cadre du responsable, sous
 * son nom. Rien n'est apposé si `c.cachet` vaut « non ».
 */
export async function remplirAttestation(gabarit: Uint8Array, c: Champs, cachet: ImagesCachet | null = null): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(gabarit);
  const page = pdf.getPage(0);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  /** Texte calé à gauche ; le corps se réduit, puis le texte est coupé, pour tenir dans `maxW`. */
  const ecrire = (valeur: string, x: number, y: number, maxW: number, o: { size?: number; f?: PDFFont } = {}) => {
    let t = clean(valeur).trim();
    if (!t) return;
    const f = o.f ?? font;
    let size = o.size ?? 9.5;
    while (size > 6.5 && f.widthOfTextAtSize(t, size) > maxW) size -= 0.25;
    while (t.length > 1 && f.widthOfTextAtSize(t, size) > maxW) t = t.slice(0, -1);
    page.drawText(t, { x, y, size, font: f, color: ENCRE });
  };
  /** Texte centré dans la case [x0, x1]. */
  const centrer = (valeur: string, x0: number, x1: number, y: number, o: { size?: number; f?: PDFFont } = {}) => {
    let t = clean(valeur).trim();
    if (!t) return;
    const f = o.f ?? font;
    let size = o.size ?? 9.5;
    const maxW = x1 - x0 - 4;
    while (size > 6 && f.widthOfTextAtSize(t, size) > maxW) size -= 0.25;
    while (t.length > 1 && f.widthOfTextAtSize(t, size) > maxW) t = t.slice(0, -1);
    page.drawText(t, { x: x0 + (x1 - x0 - f.widthOfTextAtSize(t, size)) / 2, y, size, font: f, color: ENCRE });
  };
  /** Date « AAAA-MM-JJ » → jour, mois, année dans trois cases. */
  const dateEnCases = (iso: string, bornes: [number, number, number, number], y: number) => {
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return;
    centrer(m[3], bornes[0], bornes[1], y);
    centrer(m[2], bornes[1], bornes[2], y);
    centrer(m[1], bornes[2], bornes[3], y);
  };
  const dateFr = (iso: string) => {
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  };

  // ── En-tête : signataire, organisme, stagiaire ──
  ecrire(c.signataire, 91, 636, 194, { f: bold });
  ecrire(c.fonction, 339, 636, 207);
  ecrire(c.organisme, 142, 609.5, 404, { f: bold });

  // N° de déclaration d'activité : onze cases, un chiffre par case.
  const chiffres = c.nda.replace(/\D/g, "").slice(0, 11);
  const X0 = 304.2, PAS = (546.3 - 304.2) / 11;
  [...chiffres].forEach((ch, i) => centrer(ch, X0 + i * PAS, X0 + (i + 1) * PAS, 583, { size: 10.5 }));

  ecrire(c.stagiaire, 143.5, 548.5, 402, { f: bold });

  // Intitulé : cadre de deux lignes (trois en corps réduit si le titre est long).
  {
    const t = clean(c.intitule).trim();
    const maxW = 494;
    const couper = (size: number): string[] => {
      const lignes: string[] = [];
      let ln = "";
      for (const mot of t.split(/\s+/)) {
        const essai = ln ? `${ln} ${mot}` : mot;
        if (font.widthOfTextAtSize(essai, size) > maxW && ln) { lignes.push(ln); ln = mot; }
        else ln = essai;
      }
      if (ln) lignes.push(ln);
      return lignes;
    };
    let size = 10, lignes = couper(size);
    if (lignes.length > 2) { size = 8; lignes = couper(size); }
    lignes = lignes.slice(0, 3);
    const pas = lignes.length > 2 ? 8.2 : 11.5;
    const haut = lignes.length === 1 ? 513.5 : lignes.length === 2 ? 519 : 521;
    lignes.forEach((l, i) => ecrire(l, 45, haut - i * pas, maxW + 2, { size }));
  }

  // Dates de la formation
  dateEnCases(c.date_debut, [284.7, 313.7, 342.1, 394.3], 489.3);
  dateEnCases(c.date_fin, [436.1, 464.5, 492.8, 546.3], 489.3);

  // ── Partie 1 (présentiel) / Partie 2 (e-learning) ──
  const lignesAnnee = (p: "p1" | "p2", ys: [number, number]) => {
    ([1, 2] as const).forEach((i, k) => {
      const annee = c[`${p}_annee${i}`], jours = c[`${p}_jours${i}`], heures = c[`${p}_heures${i}`];
      centrer(annee, COL_AN.annee[0], COL_AN.annee[1], ys[k], { size: 8.5 });
      centrer(jours, COL_AN.jours[0], COL_AN.jours[1], ys[k], { size: 8.5 });
      centrer(heures, COL_AN.heures[0], COL_AN.heures[1], ys[k], { size: 8.5 });
    });
  };
  if (c.modalite !== "elearning") {
    centrer(c.p1_jours, COL.a[0], COL.a[1], 435.6, { size: 10.5, f: bold });
    centrer(c.p1_demi_journees, COL.b[0], COL.b[1], 435.6, { size: 10.5, f: bold });
    centrer(c.p1_heures, COL.c[0], COL.c[1], 435.6, { size: 10.5, f: bold });
    lignesAnnee("p1", [396.9, 384.1]);
  }
  if (c.modalite !== "presentiel") {
    centrer(c.p2_heures, COL.a[0], COL.a[1], 325.6, { size: 10.5, f: bold });
    centrer(c.p2_etapes, COL.b[0], COL.b[1], 325.6, { size: 10.5, f: bold });
    centrer(dateFr(c.p2_date_evaluation), COL.c[0], COL.c[1], 325.6, { size: 10.5, f: bold });
    lignesAnnee("p2", [295.7, 282.9]);
  }

  // ── Règlement ──
  centrer(c.montant_ht, 170.7, 259, 235.6, { size: 10, f: bold });
  centrer(c.montant_ttc, 295, 383.3, 235.6, { size: 10, f: bold });

  // ── Signature ──
  ecrire(c.fait_a, 66, 166, 132);
  ecrire(dateFr(c.fait_le), 54, 145.6, 144);
  // Nom du signataire en tête du cadre de signature, la place restant à la signature.
  ecrire(c.signataire_nom, 404, 104.5, 127, { size: 8.5 });

  // ── Cachet et signature de l'organisme, chacun dans son cadre ──
  if (c.cachet !== "non" && cachet) {
    if (cachet.cachet?.length) {
      await apposerCachet(pdf, page, { cachet: cachet.cachet, signature: null }, { x: 228, y: 83, largeur: 132, hauteur: 72 });
    }
    if (cachet.signature?.length) {
      await apposerCachet(pdf, page, { cachet: null, signature: cachet.signature }, { x: 404, y: 74, largeur: 128, hauteur: 26, haut: true });
    }
  }

  return await pdf.save();
}
