// Audit blanc : texte d'un document accepté (PDF, bureautique, texte).
import { decompresser, entreesZip, type Format } from "./fichiers.ts";

/** Contenu décompressé au plus : protège la mémoire du serveur d'une archive piégée. */
const DECOMPRESSE_MAX = 80 * 1024 * 1024;
/** Bien plus bas pour un tableur : la bibliothèque en construit une copie complète en mémoire. */
const TABLEUR_MAX = 20 * 1024 * 1024;
export const TEXTE_MAX = 200_000;

const deBalises = (xml: string) => xml
  .replace(/<w:tab\/>|<text:tab\/>/g, "\t").replace(/<\/(w:p|a:p|text:p|text:h|w:tr|table:table-row)>|<w:br[^>]*\/>/g, "\n").replace(/<\/(w:tc|table:table-cell)>/g, " | ")
  .replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&");
export const compacter = (t: string) => t.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const ordre = (n: string) => Number(/(\d+)\.xml$/.exec(n)?.[1] ?? 0);

/** Parties à lire d'un document bureautique ; en-têtes et pieds de page portent souvent date et version. */
const PARTIES: Partial<Record<Format, RegExp>> = {
  docx: /^word\/(document|header\d*|footer\d*|footnotes)\.xml$/, pptx: /^ppt\/slides\/slide\d+\.xml$/, odt: /^(content|styles)\.xml$/,
};

/** Texte d'un document (hors image). Chaîne vide = rien de lisible, par exemple un PDF scanné. */
export async function extraireTexte(o: Uint8Array, format: Format): Promise<{ texte: string; pages: number | null }> {
  if (format === "texte") return { texte: compacter(new TextDecoder().decode(o)), pages: null };
  if (format === "pdf") {
    const { extractText, getDocumentProxy } = await import("npm:unpdf@0.12.1");
    // Copie : la bibliothèque vide le tableau qu'on lui confie.
    const pdf = await getDocumentProxy(o.slice());
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = (text as string[]).map(compacter);
    return { texte: pages.some(Boolean) ? pages.map((t, i) => `[page ${i + 1}]\n${t}`).join("\n\n") : "", pages: pages.length };
  }
  const entrees = entreesZip(o);
  const voulues = PARTIES[format];
  if (voulues) {
    let reste = DECOMPRESSE_MAX;
    const parties: { nom: string; texte: string }[] = [];
    for (const e of entrees.filter((x) => voulues.test(x.nom))) {
      const { octets, taille } = await decompresser(o, e, reste);
      reste -= taille;
      parties.push({ nom: e.nom, texte: compacter(deBalises(new TextDecoder().decode(octets))) });
    }
    if (format === "pptx") {
      parties.sort((a, b) => ordre(a.nom) - ordre(b.nom));
      return { texte: parties.map((p, i) => `[page ${i + 1}]\n${p.texte}`).join("\n\n"), pages: parties.length };
    }
    // Le corps d'abord, puis en-têtes et pieds de page.
    parties.sort((a, b) => Number(/document|content/.test(b.nom)) - Number(/document|content/.test(a.nom)));
    return { texte: parties.map((p) => p.texte).filter(Boolean).join("\n\n"), pages: null };
  }
  if (format === "xlsx" || format === "ods") {
    // La bibliothèque décompresse sans limite : on mesure d'abord, sans rien garder.
    let reste = TABLEUR_MAX;
    for (const e of entrees) reste -= (await decompresser(o, e, reste, false)).taille;
    const XLSX = await import("npm:xlsx@0.18.5");
    const c = XLSX.read(o, { type: "array", cellDates: true });
    return { texte: compacter(c.SheetNames.map((n: string) => `Feuille « ${n} »\n${XLSX.utils.sheet_to_csv(c.Sheets[n], { dateNF: "dd/mm/yyyy", blankrows: false })}`).join("\n\n")), pages: null };
  }
  return { texte: "", pages: null };
}
