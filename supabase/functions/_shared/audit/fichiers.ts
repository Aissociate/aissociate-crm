// Audit blanc : contrôle d'un fichier reçu.
// Le format se décide sur les premiers octets, jamais sur le nom ou le type annoncé.
import { nomSur } from "../../studio/fichiers.ts";

export const TAILLE_MAX = 15 * 1024 * 1024;
/** Images réduites par le navigateur : au-delà, le modèle de vision les refuse. */
export const IMAGE_MAX = 4 * 1024 * 1024;
export const FICHIERS_MAX = 300;

export type Format = "pdf" | "jpeg" | "png" | "webp" | "docx" | "xlsx" | "pptx" | "odt" | "ods" | "texte";
const MIMES: Record<Format, string> = {
  pdf: "application/pdf", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet",
  // Servi en texte brut, même un CSV : rien ne s'exécute à l'ouverture.
  texte: "text/plain",
};
export const FORMATS_ACCEPTES = "PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), OpenDocument, texte, CSV, JPG, PNG ou WebP";
export const estImage = (f: Format) => f === "jpeg" || f === "png" || f === "webp";
export const formatDeMime = (mime: string): Format | null => (Object.keys(MIMES) as Format[]).find((f) => MIMES[f] === mime) ?? null;

type Entree = { nom: string; methode: number; compresse: number; debut: number };

/** Table des fichiers d'une archive ZIP (Word, Excel et PowerPoint en sont). */
export function entreesZip(o: Uint8Array): Entree[] {
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength);
  let fin = -1;
  for (let i = o.length - 22; i >= Math.max(0, o.length - 65_557); i--) if (v.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  if (fin < 0) throw new Error("archive illisible");
  const nb = v.getUint16(fin + 10, true);
  let p = v.getUint32(fin + 16, true);
  const entrees: Entree[] = [];
  for (let n = 0; n < nb; n++) {
    if (p + 46 > o.length || v.getUint32(p, true) !== 0x02014b50) throw new Error("archive illisible");
    const lgNom = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true), compresse = v.getUint32(p + 20, true);
    if (local + 30 > o.length) throw new Error("archive illisible");
    const debut = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    if (debut + compresse > o.length) throw new Error("archive illisible");
    if (v.getUint16(p + 8, true) & 1) throw new Error("fichier protégé par mot de passe");
    entrees.push({ nom: new TextDecoder().decode(o.subarray(p + 46, p + 46 + lgNom)), methode: v.getUint16(p + 10, true), compresse, debut });
    p += 46 + lgNom + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return entrees;
}

/** Décompresse une entrée en s'arrêtant net à `max` octets, quelle que soit la taille annoncée. */
export async function decompresser(o: Uint8Array, e: Entree, max: number, garder = true): Promise<{ octets: Uint8Array; taille: number }> {
  const brut = o.slice(e.debut, e.debut + e.compresse);
  if (e.methode === 0) {
    if (brut.length > max) throw new Error("contenu trop volumineux");
    return { octets: garder ? brut : new Uint8Array(), taille: brut.length };
  }
  if (e.methode !== 8) throw new Error("archive illisible");
  const lecteur = new Blob([brut]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const blocs: Uint8Array[] = [];
  let taille = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    taille += value.length;
    if (taille > max) { await lecteur.cancel().catch(() => {}); throw new Error("contenu trop volumineux"); }
    if (garder) blocs.push(value);
  }
  const octets = new Uint8Array(garder ? taille : 0);
  let i = 0;
  for (const b of blocs) { octets.set(b, i); i += b.length; }
  return { octets, taille };
}

const commence = (o: Uint8Array, ...s: number[]) => s.every((x, i) => o[i] === x);

/** Format réel du fichier, ou null s'il n'est pas accepté. */
export function formatDe(o: Uint8Array, nom: string): Format | null {
  if (commence(o, 0x25, 0x50, 0x44, 0x46)) return "pdf";
  if (commence(o, 0xff, 0xd8, 0xff)) return "jpeg";
  if (commence(o, 0x89, 0x50, 0x4e, 0x47)) return "png";
  if (commence(o, 0x52, 0x49, 0x46, 0x46) && commence(o.subarray(8), 0x57, 0x45, 0x42, 0x50)) return "webp";
  if (commence(o, 0x50, 0x4b)) {
    let noms: string[];
    try { noms = entreesZip(o).map((e) => e.nom); } catch { return null; }
    if (noms.some((n) => /vbaProject\.bin$/i.test(n))) return null; // macros
    if (noms.includes("word/document.xml")) return "docx";
    if (noms.includes("xl/workbook.xml")) return "xlsx";
    if (noms.includes("ppt/presentation.xml")) return "pptx";
    if (noms.includes("content.xml")) return /\.ods$/i.test(nom) ? "ods" : /\.odt$/i.test(nom) ? "odt" : null;
    return null;
  }
  if (/\.(txt|csv|md)$/i.test(nom) && !o.subarray(0, 4096).includes(0)) return "texte";
  return null;
}

export type FichierControle = { nom: string; format: Format; mime: string; empreinte: string };

/** Contrôle d'un fichier reçu : son format réel et son empreinte, ou le motif du refus. */
export async function controlerFichier(o: Uint8Array, nomRecu: unknown): Promise<FichierControle | { erreur: string }> {
  // deno-lint-ignore no-control-regex
  const nom = String(nomRecu ?? "").replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(-150) || "document";
  if (!o.length) return { erreur: `« ${nom} » est vide.` };
  if (o.length > TAILLE_MAX) return { erreur: `« ${nom} » dépasse 15 Mo.` };
  const format = formatDe(o, nom);
  if (!format) return { erreur: `« ${nom} » n'est pas accepté. Formats : ${FORMATS_ACCEPTES}.` };
  if (estImage(format) && o.length > IMAGE_MAX) return { erreur: `L'image « ${nom} » dépasse 4 Mo.` };
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", o as BufferSource));
  return { nom, format, mime: MIMES[format], empreinte: [...h].map((b) => b.toString(16).padStart(2, "0")).join("") };
}

/** Chemin de stockage : cloisonné par audit, sans caractère spécial. */
export const cheminPreuve = (auditId: string, id: string, nom: string) => `${auditId}/${id}-${nomSur(nom)}`;
