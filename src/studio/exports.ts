// Exports Word et PDF des réponses d'agents, avec le papier à en-tête du client.
// Liaison navigateur de exportDoc.ts (pur) : lecture de l'en-tête, logo, téléchargement.
import { appel, extraireRelais, type EnteteComplete } from './api';
import { sansMarqueursMedia } from './marqueursMedia';
import { construireDocx, csvDe, documentHtml, documentWordHtml, feuillesExcel, nomFichier, type DocExport, type Logo, type Nommage } from './exportDoc';
import { htmlSur } from './htmlSur';

// Même approche que l'extraction PDF du CRM : bibliothèque chargée au premier clic
// depuis un CDN ESM, sans alourdir le bundle ni toucher au lockfile.
const DOCX_CDN = 'https://esm.sh/docx@9.5.1';
// Même version que la lecture des tableurs déposés (extraction.ts).
const XLSX_CDN = 'https://esm.sh/xlsx@0.18.5';

let enteteCache: Promise<EnteteComplete> | null = null;
/** En-tête lu une fois par session (et relu après une modification dans « Mon entreprise »). */
export function chargerEntete(forcer = false): Promise<EnteteComplete> {
  if (!enteteCache || forcer) {
    enteteCache = appel<EnteteComplete>('entete').catch(() => ({ entete: {}, logo_url: null, disponible: false }));
  }
  return enteteCache;
}

/** `id` et `version` : livrable exporté, pour le nom de fichier Agent-Titre-Réf-vN. */
export type Source = { titre: string; contenu: string; agent: string; date?: string; nomEspace: string; id?: string | null; version?: number | null };
const nommage = (s: { titre: string; agent: string; id?: string | null; version?: number | null }): Nommage =>
  ({ titre: s.titre, agent: s.agent, id: s.id, version: s.version });

async function preparer(s: Source): Promise<{ doc: DocExport; logoUrl: string | null }> {
  const e = await chargerEntete();
  const date = new Date(s.date ?? Date.now()).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  return {
    logoUrl: e.logo_url,
    doc: {
      titre: s.titre, meta: `Préparé avec ${s.agent} · ${date}`,
      contenu: sansMarqueursMedia(extraireRelais(s.contenu).texte), entete: e.entete, nomEspace: s.nomEspace,
    },
  };
}

/** Logo converti en PNG (Word ne lit pas le WebP) et mesuré pour garder ses proportions. */
async function logoPng(url: string): Promise<Logo | null> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d')!.drawImage(img, 0, 0);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
    if (!blob) return null;
    return { data: await blob.arrayBuffer(), largeur: img.naturalWidth, hauteur: img.naturalHeight };
  } catch { return null; } // logo illisible : document sans logo plutôt qu'un échec
}

export async function exporterWord(s: Source): Promise<void> {
  const [{ doc, logoUrl }, D] = await Promise.all([preparer(s), import(/* @vite-ignore */ DOCX_CDN)]);
  const logo = logoUrl ? await logoPng(logoUrl) : null;
  const blob: Blob = await D.Packer.toBlob(construireDocx(D, doc, logo));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nomFichier(nommage(s), 'docx');
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Contenu tel qu'il est exporté : sans balise de relais ni repère de média. */
const contenuExporte = (contenu: string) => sansMarqueursMedia(extraireRelais(contenu).texte);

/** Vrai si le contenu comporte au moins un tableau : le bouton « Excel » n'est proposé que dans ce cas. */
export const aTableaux = (contenu: string) => feuillesExcel(contenuExporte(contenu)).length > 0;

/** Classeur Excel (.xlsx) : une feuille par tableau de la réponse, nombres reconnus, filtres sur la ligne de titres. */
export async function exporterExcel(s: Source): Promise<void> {
  const feuilles = feuillesExcel(contenuExporte(s.contenu));
  if (!feuilles.length) throw new Error('Aucun tableau à exporter.');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const X: any = await import(/* @vite-ignore */ XLSX_CDN);
  const classeur = X.utils.book_new();
  for (const f of feuilles) {
    const feuille = X.utils.aoa_to_sheet(f.lignes.map((l) => l.map((c) => (typeof c === 'object' ? { t: 'n', v: c.v, z: c.z } : c))));
    const colonnes = Math.max(...f.lignes.map((l) => l.length));
    feuille['!cols'] = Array.from({ length: colonnes }, (_, k) => ({
      wch: Math.min(60, Math.max(8, ...f.lignes.map((l) => { const c = l[k]; return String(typeof c === 'object' ? c.v : c ?? '').length + 2; }))),
    }));
    if (feuille['!ref']) feuille['!autofilter'] = { ref: feuille['!ref'] };
    X.utils.book_append_sheet(classeur, feuille, f.nom);
  }
  const octets: ArrayBuffer = X.write(classeur, { bookType: 'xlsx', type: 'array' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([octets], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = nomFichier(nommage(s), 'xlsx');
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/**
 * Fichiers CSV : un par tableau de la réponse (le format n'a pas de feuilles). Point-virgule et
 * marque UTF-8 en tête, pour qu'Excel l'ouvre d'un double-clic avec les accents et les colonnes.
 */
export async function exporterCsv(s: Source): Promise<void> {
  const feuilles = feuillesExcel(contenuExporte(s.contenu));
  if (!feuilles.length) throw new Error('Aucun tableau à exporter.');
  const nom = nomFichier(nommage(s), 'csv');
  for (const [k, f] of feuilles.entries()) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿', csvDe(f)], { type: 'text/csv;charset=utf-8' }));
    a.download = feuilles.length > 1 ? nom.replace(/\.csv$/, `-${k + 1}.csv`) : nom;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    // Plusieurs fichiers : un court délai, sinon le navigateur n'en garde qu'un.
    if (k < feuilles.length - 1) await new Promise((ok) => setTimeout(ok, 300));
  }
}

/**
 * Imprime un document HTML depuis un cadre invisible (« Enregistrer au format PDF »).
 * Utilisé par le Studio et par le CRM (rapport d'un client).
 */
export async function imprimerDocument(doc: DocExport, logoUrl: string | null, nom: Nommage | string = doc.titre): Promise<void> {
  const cadre = document.createElement('iframe');
  cadre.setAttribute('aria-hidden', 'true');
  Object.assign(cadre.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(cadre);
  const w = cadre.contentWindow!;
  w.document.open(); w.document.write(documentHtml(doc, logoUrl)); w.document.close();
  // Le titre du document devient le nom de fichier proposé par la boîte d'impression.
  w.document.title = nomFichier(nom, 'pdf').replace(/\.pdf$/, '');
  await Promise.all([...w.document.images].map((i) => (i.complete ? null : i.decode().catch(() => null))));
  w.focus(); w.print();
  setTimeout(() => cadre.remove(), 60_000);
}

/** PDF d'une réponse ou d'un rapport, avec le papier à en-tête du client. */
export async function exporterPdf(s: Source): Promise<void> {
  const { doc, logoUrl } = await preparer(s);
  await imprimerDocument(doc, logoUrl, nommage(s));
}

/** Document HTML d'un agent : PDF (impression) ou Word (.doc), avec le papier à en-tête. */
export async function exporterDocumentHtml(format: 'pdf' | 'word', s: { titre: string; html: string; agent: string; nomEspace: string; id?: string | null; version?: number | null }): Promise<void> {
  const { doc, logoUrl } = await preparer({ titre: s.titre, contenu: '', agent: s.agent, nomEspace: s.nomEspace });
  const html = htmlSur(s.html);
  if (format === 'pdf') { await imprimerDocument({ ...doc, html }, logoUrl, nommage(s)); return; }
  const blob = new Blob(['\ufeff', documentWordHtml({ ...doc, html }, logoUrl)], { type: 'application/msword' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nomFichier(nommage(s), 'doc');
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
