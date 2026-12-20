// Cachet et signature de l'organisme, apposés sur les documents produits
// (attestations, certificats, feuilles d'émargement, conventions…).
//
// Deux images, réglées dans Paramètres → Organisme :
//   • `signature_url` — le cachet (ou une image « cachet + signature » déjà
//     composée, comme c'était le cas jusqu'ici) ;
//   • `signature_manuscrite_url` — la signature seule, facultative : elle est
//     alors posée PAR-DESSUS le cachet, comme sur un document signé à la main.
// Sans image, rien n'est dessiné : le document garde sa zone de signature vide.
import type { PDFDocument, PDFImage, PDFPage } from "npm:pdf-lib@1.17.1";
import type { Signataire } from "./signataires.ts";

// deno-lint-ignore no-explicit-any
type Sb = any;

export type ImagesCachet = { cachet: Uint8Array | null; signature: Uint8Array | null };

async function telecharger(url: string | null | undefined): Promise<Uint8Array | null> {
  if (!url) return null;
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    const png = b[0] === 0x89 && b[1] === 0x50, jpg = b[0] === 0xff && b[1] === 0xd8;
    return png || jpg ? b : null;
  } catch (e) { console.error("cachet", e); return null; }
}

/**
 * Images du cachet et de la signature. Le cachet vient des paramètres de
 * l'organisme, à défaut du document « cachet + signature … » de la base
 * documentaire (comportement historique des documents Qualiopi).
 */
export async function chargerCachet(sb: Sb, org: Record<string, string>): Promise<ImagesCachet> {
  let url: string | undefined = org.signature_url || undefined;
  if (!url) {
    try {
      const { data } = await sb.from("documents").select("fichier_url")
        .ilike("titre", "%cachet%signature%").eq("statut", "actif")
        .order("updated_at", { ascending: false }).limit(1).maybeSingle();
      url = (data?.fichier_url as string | undefined) ?? undefined;
    } catch (e) { console.error("cachet (base documentaire)", e); }
  }
  const [cachet, signature] = await Promise.all([telecharger(url), telecharger(org.signature_manuscrite_url)]);
  return { cachet, signature };
}

/**
 * Images d'un document signé par une personne précise : sa signature, et le
 * cachet de l'organisme (à défaut, le document « cachet » de la base
 * documentaire). Sans signataire choisi, le cachet seul : on n'appose jamais
 * la signature de quelqu'un sous le nom d'un autre.
 */
export async function chargerCachetSignataire(sb: Sb, org: Record<string, string>, s: Signataire | null): Promise<ImagesCachet> {
  let url: string | undefined = s?.cachet_url || org.signature_url || undefined;
  if (!url) {
    const { data, error } = await sb.from("documents").select("fichier_url")
      .ilike("titre", "cachet").eq("statut", "actif")
      .order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (error) console.error("cachet (base documentaire)", error.message);
    url = (data?.fichier_url as string | undefined) ?? undefined;
  }
  const [cachet, signature] = await Promise.all([telecharger(url), telecharger(s?.signature_url)]);
  return { cachet, signature };
}

async function incorporer(pdf: PDFDocument, b: Uint8Array | null): Promise<PDFImage | null> {
  if (!b?.length) return null;
  try { return b[0] === 0x89 ? await pdf.embedPng(b) : await pdf.embedJpg(b); }
  catch (e) { console.error("cachet (image illisible)", e); return null; }
}

/** Plus grande taille tenant dans la zone, proportions conservées. */
export function ajuster(img: { width: number; height: number }, largeur: number, hauteur: number): { w: number; h: number } {
  const k = Math.min(largeur / img.width, hauteur / img.height);
  return { w: img.width * k, h: img.height * k };
}

/** Zone réservée au cachet. `haut` : calé en haut de la zone (défaut : en bas). */
export type Zone = { x: number; y: number; largeur: number; hauteur: number; haut?: boolean };

/** Vrai s'il y a au moins une image à apposer. */
export const aUnCachet = (i: ImagesCachet | null | undefined): i is ImagesCachet => !!(i?.cachet?.length || i?.signature?.length);

/**
 * Dessine le cachet dans la zone (calé à gauche, en bas ou en haut), puis la signature
 * par-dessus, centrée sur le cachet et légèrement plus large que lui.
 * Renvoie la hauteur réellement occupée (0 si aucune image).
 */
export async function apposerCachet(pdf: PDFDocument, page: PDFPage, images: ImagesCachet, zone: Zone): Promise<number> {
  const [cachet, signature] = await Promise.all([incorporer(pdf, images.cachet), incorporer(pdf, images.signature)]);
  if (!cachet && !signature) return 0;
  let haut = 0;
  let centre = { x: zone.x + zone.largeur / 2, y: zone.y + zone.hauteur / 2 };
  if (cachet) {
    const { w, h } = ajuster(cachet, zone.largeur, zone.hauteur);
    const y = zone.haut ? zone.y + zone.hauteur - h : zone.y;
    page.drawImage(cachet, { x: zone.x, y, width: w, height: h });
    centre = { x: zone.x + w / 2, y: y + h / 2 };
    haut = h;
  }
  if (signature) {
    // La signature déborde un peu du cachet, comme un paraphe tracé dessus.
    const { w, h } = ajuster(signature, zone.largeur, zone.hauteur * 0.8);
    const x = Math.max(zone.x, Math.min(centre.x - w / 2, zone.x + zone.largeur - w));
    // Sans cachet, la signature seule suit le même calage que lui.
    const y = cachet ? centre.y - h / 2 : zone.haut ? zone.y + zone.hauteur - h : zone.y;
    page.drawImage(signature, { x, y, width: w, height: h });
    haut = Math.max(haut, h);
  }
  return haut;
}
