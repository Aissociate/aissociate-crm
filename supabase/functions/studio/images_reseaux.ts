// Images d'une publication : chaque réseau reçoit un format qu'il accepte.
//
// Les visuels créés par l'IA arrivent souvent en WebP, qu'Instagram, Threads et LinkedIn refusent.
// Le format est lu dans les octets du fichier (l'extension et le type déclaré mentent parfois) ;
// un WebP refusé par un des réseaux visés part en JPG. L'original n'est jamais modifié, donc les
// visuels déjà enregistrés sont couverts. Ce qui ne peut pas être converti est signalé AVANT la
// validation (proposition, modification, puis contrôle juste avant d'enregistrer le « VALIDÉ »).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { dureeLien } from "./pouvoirs.ts";
import { urlPublique } from "./veille.ts";
import { NOMS_RESEAUX, type Reseau } from "./zernio.ts";

const BUCKET = "studio-medias";
/** Au-delà, la conversion prendrait trop de mémoire au serveur des fonctions. */
const PIXELS_MAX = 20_000_000;
const OCTETS_MAX = 25 * 1024 * 1024;
const DELAI_MS = 20_000;

export type FormatImage = "jpeg" | "png" | "webp" | "gif" | "avif" | "heic" | "bmp" | "tiff" | "svg";
const NOMS: Record<FormatImage, string> = {
  jpeg: "JPG", png: "PNG", webp: "WebP", gif: "GIF", avif: "AVIF", heic: "HEIC", bmp: "BMP", tiff: "TIFF", svg: "SVG",
};

/** Formats acceptés (docs.zernio.com/platforms/<réseau>, lu le 17/12/2026). Facebook et Google Business : WebP converti par Zernio. */
const ACCEPTES: Record<Reseau, FormatImage[]> = {
  instagram: ["jpeg", "png"],
  threads: ["jpeg", "png"],
  linkedin: ["jpeg", "png", "gif"],
  facebook: ["jpeg", "png", "gif", "webp"],
  googlebusiness: ["jpeg", "png", "webp"],
  tiktok: ["jpeg", "png", "webp"],
  pinterest: ["jpeg", "png", "webp", "gif"],
  twitter: ["jpeg", "png", "webp", "gif"],
};

const ascii = (o: Uint8Array, debut: number, fin: number) => String.fromCharCode(...o.subarray(debut, fin));

/** Format réel d'une image, d'après ses premiers octets ; null = pas une image connue (vidéo, page web…). */
export function formatImage(o: Uint8Array): FormatImage | null {
  if (o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff) return "jpeg";
  if (o[0] === 0x89 && ascii(o, 1, 4) === "PNG") return "png";
  if (ascii(o, 0, 4) === "RIFF" && ascii(o, 8, 12) === "WEBP") return "webp";
  if (ascii(o, 0, 4) === "GIF8") return "gif";
  if (ascii(o, 4, 8) === "ftyp") {
    const marque = ascii(o, 8, 12);
    if (/^avi[fs]$/.test(marque)) return "avif";
    if (/^(hei[cxms]|hev[cxms]|mif1|msf1)$/.test(marque)) return "heic";
    return null; // mp4, mov…
  }
  if (ascii(o, 0, 2) === "BM" && o[6] === 0 && o[7] === 0 && o[8] === 0 && o[9] === 0) return "bmp";
  if (["II*\0", "MM\0*"].includes(ascii(o, 0, 4))) return "tiff";
  if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?<svg[\s>]/i.test(ascii(o, 0, 512).replace(/^\u00ef\u00bb\u00bf/, ""))) return "svg";
  return null;
}

/** Réseaux visés qui refusent ce format. */
export const reseauxRefusant = (format: FormatImage, reseaux: Reseau[]): Reseau[] =>
  [...new Set(reseaux)].filter((r) => !ACCEPTES[r].includes(format));

/** Taille et animation d'un WebP, lues dans son en-tête (sans le décoder). */
export function enTeteWebp(o: Uint8Array): { largeur: number; hauteur: number; anime: boolean } | null {
  const bloc = ascii(o, 12, 16);
  if (o.length < 30) return null;
  if (bloc === "VP8X") {
    return { largeur: 1 + (o[24] | o[25] << 8 | o[26] << 16), hauteur: 1 + (o[27] | o[28] << 8 | o[29] << 16), anime: (o[20] & 0x02) !== 0 };
  }
  if (bloc === "VP8 ") return { largeur: (o[26] | o[27] << 8) & 0x3fff, hauteur: (o[28] | o[29] << 8) & 0x3fff, anime: false };
  if (bloc === "VP8L") {
    return { largeur: 1 + (o[21] | (o[22] & 0x3f) << 8), hauteur: 1 + (o[22] >> 6 | o[23] << 2 | (o[24] & 0x0f) << 10), anime: false };
  }
  return null;
}

class ConversionImpossible extends Error {}

/** WebP → JPG (transparence posée sur fond blanc). */
export async function webpEnJpeg(o: Uint8Array): Promise<Uint8Array> {
  const t = enTeteWebp(o);
  if (!t) throw new ConversionImpossible("le fichier est abîmé");
  if (t.anime) throw new ConversionImpossible("elle est animée");
  if (t.largeur * t.hauteur > PIXELS_MAX) throw new ConversionImpossible(`elle est trop grande (${t.largeur} × ${t.hauteur} pixels)`);
  // WebAssembly : aucun module natif ni processus à lancer, interdits au serveur des fonctions.
  const { PhotonImage } = await import("npm:@silvia-odwyer/photon-node@0.3.4");
  const ouvertes: { free(): void }[] = [];
  try {
    let image = PhotonImage.new_from_byteslice(o);
    ouvertes.push(image);
    const px = image.get_raw_pixels();
    let transparente = false;
    for (let i = 3; i < px.length; i += 4) {
      const a = px[i];
      if (a === 255) continue;
      transparente = true;
      for (let c = i - 3; c < i; c++) px[c] = Math.round((px[c] * a + 255 * (255 - a)) / 255);
      px[i] = 255;
    }
    if (transparente) {
      image = new PhotonImage(px, image.get_width(), image.get_height());
      ouvertes.push(image);
    }
    return image.get_bytes_jpeg(90);
  } catch {
    throw new ConversionImpossible("le fichier est abîmé");
  } finally {
    for (const i of ouvertes) { try { i.free(); } catch { /* mémoire déjà rendue */ } }
  }
}

/** Image prête pour les réseaux visés : null = elle convient telle quelle. */
async function adapter(o: Uint8Array, format: FormatImage, reseaux: Reseau[], quoi: string): Promise<{ jpeg: Uint8Array | null } | { erreur: string }> {
  const refus = reseauxRefusant(format, reseaux);
  if (!refus.length) return { jpeg: null };
  const noms = refus.map((r) => NOMS_RESEAUX[r]).join(" et ");
  const debut = `${quoi} est au format ${NOMS[format]}, ${/^[AEIOUY]/.test(noms) ? "qu'" : "que "}${noms} n'accepte${refus.length > 1 ? "nt" : ""} pas`;
  if (format !== "webp") return { erreur: `${debut}. Remplacez-la par une image JPG ou PNG.` };
  try { return { jpeg: await webpEnJpeg(o) }; }
  catch (e) {
    const cause = e instanceof ConversionImpossible ? e.message : "erreur du convertisseur";
    return { erreur: `${debut}, et elle n'a pas pu être convertie : ${cause}. Remplacez-la par une image JPG ou PNG.` };
  }
}

/**
 * Média à une adresse publique : son format réel, et ses octets s'il faudra le convertir.
 * null = illisible d'ici ou pas une image (vidéo, lien de partage Drive…) : Zernio tranchera.
 */
async function lireImage(url: string, reseaux: Reseau[]): Promise<{ format: FormatImage; octets: Uint8Array } | null> {
  let courante = urlPublique(url);
  for (let saut = 0; saut < 4 && courante; saut++) {
    const r = await fetch(courante, { redirect: "manual", signal: AbortSignal.timeout(DELAI_MS), headers: { Accept: "image/*,*/*;q=0.5" } });
    if (r.status >= 300 && r.status < 400) {
      const vers = r.headers.get("location");
      await r.body?.cancel();
      courante = vers ? urlPublique(new URL(vers, courante).toString()) : null;
      continue;
    }
    if (!r.ok || !r.body) { await r.body?.cancel(); return null; }
    const lecteur = r.body.getReader();
    let octets = new Uint8Array(0), format: FormatImage | null = null;
    const morceaux: Uint8Array[] = [];
    let total = 0;
    const rassembler = () => {
      const tout = new Uint8Array(total);
      morceaux.reduce((pos, m) => { tout.set(m, pos); return pos + m.length; }, 0);
      return tout;
    };
    while (true) {
      const { done, value } = await lecteur.read();
      if (value) { morceaux.push(value); total += value.length; }
      if (!format && (total >= 512 || done)) {
        octets = rassembler();
        format = formatImage(octets);
        // Le début suffit, sauf pour un WebP à convertir : une vidéo n'est jamais téléchargée en entier.
        if (!format || format !== "webp" || !reseauxRefusant(format, reseaux).length) {
          if (!done) await lecteur.cancel();
          return format ? { format, octets } : null;
        }
      }
      if (done) return format ? { format, octets: rassembler() } : null;
      // Trop lourd : le début seul est rendu, la conversion échouera avec un message clair.
      if (total > OCTETS_MAX) { await lecteur.cancel(); return format ? { format, octets: octets.subarray(0, 0) } : null; }
    }
  }
  return null;
}

async function empreinte(o: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", o as unknown as ArrayBuffer));
  return [...h.subarray(0, 16)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Copie JPG d'un média, à côté de l'original (effacée avec lui : medias.ts › supprimerMedia). */
export const cheminPublication = (wsId: string, cle: string) => `${wsId}/publication/${cle}.jpg`;

export type Publication = {
  comptes: { reseau: Reseau }[]; medias?: string[]; programme?: string | null;
  visuels?: { id: string; type: "image" | "video" }[];
};

/**
 * Adresses des médias à envoyer, dans l'ordre (adresses du client puis visuels du Studio).
 * `controle` : vérifie tout, conversion comprise, sans rien enregistrer.
 * `attendre` : le seul défaut est un visuel encore en création.
 */
export async function preparerMedias(
  sb: SupabaseClient, wsId: string, p: Publication, options: { controle?: boolean } = {},
): Promise<{ medias: string[] } | { erreur: string; attendre?: true }> {
  const reseaux = p.comptes.map((c) => c.reseau);
  const stock = sb.storage.from(BUCKET);
  const nombre = (p.medias?.length ?? 0) + (p.visuels?.length ?? 0);
  const quoi = (n: number) => nombre > 1 ? `L'image n° ${n}` : "L'image";
  const medias: string[] = [];
  let attendre = false;
  const signer = async (chemin: string) => {
    const { data } = await stock.createSignedUrl(chemin, dureeLien(p.programme));
    return data?.signedUrl ?? null;
  };
  /** Enregistre la copie JPG et renvoie son lien (null en contrôle). */
  const deposer = async (cle: string, jpeg: Uint8Array): Promise<string | null> => {
    const chemin = cheminPublication(wsId, cle);
    const { error } = await stock.upload(chemin, jpeg, { contentType: "image/jpeg", upsert: true });
    return error ? null : await signer(chemin);
  };
  const LIEN_IMPOSSIBLE = { erreur: "Lien du visuel impossible à préparer : réessayez dans une minute." };

  for (const url of p.medias ?? []) {
    const n = medias.length + 1;
    const image = await lireImage(url, reseaux).catch(() => null);
    if (!image) { medias.push(url); continue; }
    const r = image.octets.length
      ? await adapter(image.octets, image.format, reseaux, quoi(n))
      : { erreur: `${quoi(n)} est trop lourde pour être convertie en JPG (25 Mo au plus). Remplacez-la par une image JPG ou PNG.` };
    if ("erreur" in r) return r;
    if (!r.jpeg || options.controle) { medias.push(url); continue; }
    const lien = await deposer(await empreinte(image.octets), r.jpeg);
    if (!lien) return LIEN_IMPOSSIBLE;
    medias.push(lien);
  }

  for (const v of p.visuels ?? []) {
    const n = medias.length + 1;
    const { data: m } = await sb.from("studio_medias").select("type, statut, chemin").eq("id", v.id).eq("workspace_id", wsId).maybeSingle();
    if (!m || m.statut === "echec" || (m.statut === "pret" && !m.chemin)) return { erreur: "Le visuel de cette publication a échoué ou a été supprimé : demandez-en un nouveau." };
    if (m.statut !== "pret") { attendre = true; medias.push(""); continue; }
    let jpeg: Uint8Array | null = null;
    if (m.type !== "video") {
      const { data: blob } = await stock.download(String(m.chemin));
      if (!blob) return { erreur: "Le fichier du visuel est introuvable : demandez-en un nouveau." };
      const octets = new Uint8Array(await blob.arrayBuffer());
      const format = formatImage(octets);
      if (!format) return { erreur: `${quoi(n)} est illisible : demandez un nouveau visuel.` };
      const r = await adapter(octets, format, reseaux, quoi(n));
      if ("erreur" in r) return r;
      jpeg = r.jpeg;
    }
    if (options.controle) { medias.push(""); continue; }
    const lien = jpeg ? await deposer(v.id, jpeg) : await signer(String(m.chemin));
    if (!lien) return LIEN_IMPOSSIBLE;
    medias.push(lien);
  }
  if (attendre) return { erreur: "Le visuel est encore en cours de création : validez à nouveau dans une minute.", attendre: true };
  return { medias };
}
