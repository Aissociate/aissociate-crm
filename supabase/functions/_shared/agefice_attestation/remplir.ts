// Remplissage du modèle officiel AGEFICE « Attestation d'assiduité de formation
// et de règlement » (2025/2026, version éditable publiée par l'AGEFICE).
//
// Le PDF est un vrai formulaire : chaque valeur est écrite dans son champ, la
// page d'origine reste intacte. Le formulaire N'EST PAS aplati : le document
// produit reste modifiable à la main dans un lecteur PDF (version manuelle),
// puis s'imprime pour signature et cachet.
//
// Seul ajout par-dessus la page : l'en-tête de l'organisme, que le modèle
// demande à la place du cadre « En-tête de l'organisme de formation ».
import { PDFDocument, StandardFonts, rgb, type PDFImage } from "npm:pdf-lib@1.17.1";
import { dateFr, lireNombre, LIGNES_DUREE, type Champs, type Cle, type LigneDuree } from "./champs.ts";
import { apposerCachet, type ImagesCachet } from "../cachet.ts";
import { tailleLogo } from "../marque.ts";

// Les polices standard PDF sont encodées WinAnsi : on retire ce qui n'y entre pas.
function clean(s: unknown): string {
  return String(s ?? "")
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-")
    .replace(/…/g, "...").replace(/[  ]/g, " ")
    .replace(/[^\x20-\xFF€]/g, "");
}

/** Comparaison tolérante des noms de champs (le modèle écrit « Int i tu l é de format i on »). */
const cle = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

/** Nom du champ dans le PDF pour chaque ligne du tableau des durées. */
const NOM_DUREE: Record<LigneDuree, string> = {
  pres_ind: "Durée en présentiel Individuel", pres_col: "Durée en présentiel Collectif",
  sync: "Durée en FOAD Synchrone", async: "Durée en FOAD Asynchrone",
};

export type EnTete = {
  nom?: string; adresse?: string; code_postal?: string; ville?: string;
  telephone?: string; email?: string; site_web?: string; nda?: string; siret?: string;
  /** Logo déjà téléchargé (PNG ou JPEG) ; facultatif. */
  logo?: Uint8Array | null;
  /** Cachet et signature de l'organisme, apposés si `champs.cachet` vaut « oui ». */
  cachet?: ImagesCachet | null;
};

export async function remplirAttestationAgefice(gabarit: Uint8Array, c: Champs, org: EnTete = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(gabarit, { ignoreEncryption: true });
  const form = pdf.getForm();
  const page = pdf.getPage(0);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const index = new Map<string, string>();
  for (const f of form.getFields()) index.set(cle(f.getName()), f.getName());

  /** Écrit (ou vide) un champ du formulaire ; un champ introuvable est signalé, jamais bloquant. */
  const poser = (nomChamp: string, valeur: string) => {
    const reel = index.get(cle(nomChamp));
    if (!reel) { console.error(`attestation AGEFICE : champ absent du modèle : ${nomChamp}`); return; }
    try {
      const tf = form.getTextField(reel);
      const v = clean(valeur).trim();
      // Corps fixe (réduit pour un texte long). Plusieurs champs du modèle n'ont
      // pas d'apparence par défaut : on la pose, sans quoi pdf-lib refuse d'écrire.
      tf.acroField.setDefaultAppearance(`/Helv ${v.length > 60 ? 8 : 9.5} Tf 0 g`);
      tf.setText(v || undefined);
    } catch (e) { console.error(`attestation AGEFICE : champ ${nomChamp}`, e); }
  };
  const heures = (v: string) => (lireNombre(v) > 0 ? `${v.replace(/\s*h$/i, "")} h` : "");

  // ── Déclarant ──
  poser("Nom Prénom responsable OF", c.responsable);
  poser("Qualité responsable OF", c.qualite);
  poser("Raison sociale de l'organisme de formation", c.organisme);
  poser("Numéro de déclaration d'activité", c.nda);
  poser("Région", c.region);

  // ── Stagiaire ──
  poser("Nom Prénom Stagiaire", c.stagiaire);
  poser("Raison sociale entreprise", c.entreprise);

  // ── Formation concernée ──
  poser("Intitulé de formation", c.intitule);
  poser("Date de démarrage", dateFr(c.date_debut));
  poser("Date de fin", dateFr(c.date_fin));
  poser("Nom et qualité du formateur", c.formateur);
  poser("Nombre de participants", c.nb_participants);

  // ── Durées prévues / réalisées ──
  for (const l of LIGNES_DUREE) {
    poser(`Prévue${NOM_DUREE[l]}`, heures(c[`prevue_${l}` as Cle]));
    poser(`Réalisée${NOM_DUREE[l]}`, heures(c[`realisee_${l}` as Cle]));
  }

  // ── Règlement : rempli seulement si l'organisme l'atteste. Sinon les champs
  // sont vidés (le modèle y porte des textes d'exemple entre crochets).
  const atteste = c.reglement === "oui";
  poser("Somme chiffres", atteste ? c.montant : "");
  poser("Somme lettres", atteste ? c.montant_lettres : "");
  poser("Mode règlement", atteste ? c.mode_reglement : "");
  poser("Date règlement", atteste ? c.date_reglement : "");

  // ── Signature ──
  poser("Lieu de délivrance attestation", c.fait_a);
  poser("Date de délivrance attestation_es_:date", dateFr(c.fait_le));
  poser("Nom Prénom Qualité responsable OF", c.signataire_of);
  poser("Nom Prénom Qualité stagiaire", c.signataire_stagiaire);

  // ── En-tête de l'organisme, à la place du cadre prévu par le modèle ──
  const lignes = [
    [org.adresse, [org.code_postal, org.ville].filter(Boolean).join(" ")].filter(Boolean).join(" - "),
    [org.telephone ? `Tél. ${org.telephone}` : "", org.email, org.site_web].filter(Boolean).join(" - "),
    [org.nda ? `Déclaration d'activité n° ${org.nda}` : "", org.siret ? `SIRET ${org.siret}` : ""].filter(Boolean).join(" - "),
  ].map(clean).filter(Boolean);
  if (org.nom || lignes.length) {
    const { width, height } = page.getSize();
    // Cadre « En-tête de l'organisme de formation » du modèle : recouvert de blanc.
    page.drawRectangle({ x: 30, y: height - 58, width: width - 60, height: 46, color: rgb(1, 1, 1) });
    let x = 37;
    let logo: PDFImage | null = null;
    if (org.logo?.length) {
      try {
        logo = org.logo[0] === 0x89 ? await pdf.embedPng(org.logo) : org.logo[0] === 0xff ? await pdf.embedJpg(org.logo) : null;
      } catch (e) { console.error("attestation AGEFICE : logo", e); }
    }
    if (logo) {
      const { w, h } = tailleLogo(logo, 130, 30);
      page.drawImage(logo, { x, y: height - 20 - h, width: w, height: h });
      x += w + 10;
    }
    let y = height - 25;
    const encre = rgb(0.15, 0.15, 0.18), gris = rgb(0.38, 0.38, 0.42);
    if (org.nom) { page.drawText(clean(org.nom), { x, y, size: 11, font: bold, color: encre }); y -= 10.5; }
    for (const l of lignes) { page.drawText(l, { x, y, size: 7.5, font, color: gris }); y -= 9; }
  }

  // ── Cachet et signature de l'organisme, sous « L'organisme de formation » ──
  if (c.cachet !== "non" && org.cachet) {
    // Le modèle laisse peu de place avant les notes de bas de page : le cachet
    // recouvre la mention « Signature et cachet », comme un tampon réel.
    await apposerCachet(pdf, page, org.cachet, { x: 110, y: 87, largeur: 140, hauteur: 44 });
  }

  // Apparence des champs dessinée dans le fichier (lisible partout, y compris à
  // l'impression), SANS aplatir : le document reste complétable à la main.
  form.updateFieldAppearances(font);
  return await pdf.save();
}
