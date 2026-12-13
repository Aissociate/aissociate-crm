// Marque Aissociate sur les documents produits (charte : docs/charte).
//
// Le logo des documents vient de l'espace documentaire : le document actif
// portant l'étiquette « logo-documents » (catégorie « marque »). Le changer
// là-bas change tous les documents produits ensuite. À défaut (aucun document,
// fichier injoignable ou illisible), le logo de la charte embarqué avec le code
// est utilisé : un document ne sort jamais avec un ancien logo, ni sans logo.
// L'ancien réglage `parametres.organisme.logo_url` n'est plus lu ici.
import type { PDFDocument, PDFImage } from "npm:pdf-lib@1.17.1";

// deno-lint-ignore no-explicit-any
type Sb = any;

/** Étiquette du document de l'espace documentaire qui sert de logo aux documents produits. */
export const ETIQUETTE_LOGO = "logo-documents";

/** Couleurs de la charte (fond clair), en composantes 0–1 pour pdf-lib. */
export const COULEURS = {
  orange: [0.918, 0.416, 0.118], orangeTexte: [0.698, 0.29, 0.047],
  encre: [0.09, 0.071, 0.055], encreDouce: [0.38, 0.345, 0.314],
  filet: [0.902, 0.863, 0.824], sable: [0.949, 0.925, 0.894], taupe: [0.282, 0.235, 0.196],
} as const;

const estImage = (b: Uint8Array) => (b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8);

let embarque: Uint8Array | null = null;
/** Logo de la charte livré avec le code (PNG à fond transparent). */
async function logoEmbarque(): Promise<Uint8Array> {
  embarque ??= await Deno.readFile(new URL("./marque/logo.png", import.meta.url));
  return embarque;
}

/** Image (PNG ou JPEG) du logo à poser sur les documents produits. */
export async function logoDocuments(sb: Sb): Promise<Uint8Array> {
  try {
    const { data } = await sb.from("documents").select("fichier_url")
      .contains("tags", [ETIQUETTE_LOGO]).eq("statut", "actif")
      .order("updated_at", { ascending: false }).limit(1).maybeSingle();
    const url = data?.fichier_url as string | undefined;
    if (url && /^https?:\/\//i.test(url)) {
      const r = await fetch(url);
      if (r.ok) {
        const b = new Uint8Array(await r.arrayBuffer());
        if (estImage(b)) return b;
      }
    }
  } catch (e) { console.error("logo des documents (espace documentaire)", e); }
  return await logoEmbarque();
}

/** Incorpore le logo dans un PDF ; null seulement si l'image est illisible. */
export async function incorporerLogo(pdf: PDFDocument, octets: Uint8Array | null | undefined): Promise<PDFImage | null> {
  if (!octets?.length) return null;
  try { return octets[0] === 0x89 ? await pdf.embedPng(octets) : await pdf.embedJpg(octets); }
  catch (e) { console.error("logo des documents (image illisible)", e); return null; }
}

/** Plus grande taille tenant dans la boîte, proportions conservées. */
export function tailleLogo(img: { width: number; height: number }, largeurMax: number, hauteurMax: number): { w: number; h: number } {
  const k = Math.min(largeurMax / img.width, hauteurMax / img.height);
  return { w: img.width * k, h: img.height * k };
}
