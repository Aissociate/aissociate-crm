// Audit blanc : appels des fonctions `audit-blanc` (direction) et `audit-depot` (client),
// et préparation des fichiers avant envoi.
import { supabase } from './supabase';
import { entreesUtiles, estImage, FICHIERS_ZIP_MAX, imageReduite } from '@/studio/extraction';
import type { Avis, Bilan, Citation, Lecture } from '../../supabase/functions/_shared/audit/regles';

export type Preuve = {
  id: string; depot_id: string | null; origine: 'direction' | 'client' | 'crm'; source: string | null; nom: string; mime: string; taille: number; indicateurs: number[];
  lecture_etat: 'en_attente' | 'en_cours' | 'lue' | 'erreur'; lecture: Partial<Lecture>; lecture_erreur: string | null; a_remplacer: string | null; created_at: string;
};
export type Evaluation = {
  id: string; indicateur: number; etat: 'a_faire' | 'en_attente' | 'en_cours' | 'proposee' | 'erreur'; erreur: string | null;
  avis_agent: Avis | null; motif_agent: string | null; citations: Citation[]; manques: string[]; questions: string[]; alertes: string[];
  declaration: string | null; avis_final: Avis | null; motif_final: string | null; valide_le: string | null; a_revoir: boolean;
};
export type Depot = { id: string; nom: string; email: string; expire_le: string; revoque_le: string | null; dernier_acces_le: string | null; created_at: string };
export type Suivi = {
  audit: { etat: string; cout_ia: number; plafond_ia: number; evaluation_commencee_le: string | null; valide_le: string | null; purge_le: string | null; purge_faite_le: string | null };
  organisme: { id: string; nom: string; interne: boolean; accord_donnees_le: string | null };
  preuves: Preuve[]; evaluations: Evaluation[]; depots: Depot[]; bilan: Bilan;
  journal: { id: number; action: string; detail: string | null; depot_id: string | null; created_at: string; profiles: { prenom: string; nom: string } | null }[];
};
export type PieceCrm = { cle: string; nom: string; origine: string; indicateurs: number[] };

export class ErreurAudit extends Error {
  constructor(message: string, readonly code?: string) { super(message); }
}

async function appeler<T>(fonction: string, corps: Record<string, unknown> | FormData, headers?: Record<string, string>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fonction, { body: corps, headers });
  if (error) {
    // Le motif du refus est dans le corps de la réponse, que supabase-js ne lit pas.
    const rep = (error as { context?: unknown }).context;
    const j = rep instanceof Response ? await rep.json().catch(() => null) as { error?: string; code?: string } | null : null;
    throw new ErreurAudit(j?.error ?? 'Le service ne répond pas. Réessayez dans un instant.', j?.code);
  }
  return data as T;
}
export const appelAudit = <T = Suivi>(action: string, corps: Record<string, unknown>) => appeler<T>('audit-blanc', { action, ...corps });
export const appelDepot = <T>(action: string, corps: Record<string, unknown>) => appeler<T>('audit-depot', { action, ...corps });

function formulaire(champs: Record<string, string>, f: File): FormData {
  const d = new FormData();
  for (const [k, v] of Object.entries(champs)) d.append(k, v);
  d.append('fichier', f, f.name);
  return d;
}

export const FORMATS = '.pdf,.docx,.xlsx,.pptx,.odt,.ods,.txt,.csv,.zip,.jpg,.jpeg,.png,.webp';
const TAILLE_MAX = 15 * 1024 * 1024;

async function contenuZip(f: File): Promise<File[]> {
  type Zip = { files: Record<string, { dir: boolean; async(t: 'blob'): Promise<Blob> }> };
  const m = await import(/* @vite-ignore */ 'https://esm.sh/jszip@3.10.1' as string) as { default: { loadAsync: (b: ArrayBuffer) => Promise<Zip> } };
  const z = await m.default.loadAsync(await f.arrayBuffer());
  const noms = entreesUtiles(Object.keys(z.files).filter((n) => !z.files[n].dir));
  if (noms.length > FICHIERS_ZIP_MAX) throw new Error(`« ${f.name} » contient ${noms.length} fichiers. Envoyez-les en archives de ${FICHIERS_ZIP_MAX} fichiers au plus.`);
  return Promise.all(noms.map(async (n) => new File([await z.files[n].async('blob')], n.split('/').pop() ?? n)));
}

/** Photo allégée : assez nette pour lire un document, acceptée par le modèle de lecture. */
async function preparer(f: File): Promise<File> {
  if (!estImage(f)) return f;
  const blob = await (await fetch(await imageReduite(f, 2200))).blob();
  return new File([blob], `${f.name.replace(/\.[^.]+$/, '') || 'image'}.jpg`, { type: 'image/jpeg' });
}

/** Envoie les fichiers un par un ; un refus n'arrête pas les autres. Renvoie les refus. */
export async function envoyerFichiers(
  fichiers: File[], envoi: { fonction: 'audit-blanc' | 'audit-depot'; champs: Record<string, string>; entetes?: Record<string, string> }, onAvance: (texte: string) => void,
): Promise<string[]> {
  const refus: string[] = [], liste: File[] = [];
  for (const f of fichiers) {
    if (!/\.zip$/i.test(f.name)) { liste.push(f); continue; }
    try { liste.push(...await contenuZip(f)); } catch (e) { refus.push(e instanceof Error && e.message.startsWith('«') ? e.message : `L'archive « ${f.name} » est illisible.`); }
  }
  for (const [i, f] of liste.entries()) {
    onAvance(liste.length > 1 ? `Envoi ${i + 1} sur ${liste.length} : ${f.name}` : `Envoi de ${f.name}`);
    try {
      const pret = await preparer(f);
      if (pret.size > TAILLE_MAX) throw new Error(`« ${f.name} » dépasse 15 Mo.`);
      await appeler(envoi.fonction, formulaire(envoi.champs, pret), envoi.entetes);
    } catch (e) {
      refus.push(e instanceof Error ? e.message : `« ${f.name} » n'a pas été envoyé.`);
      if (e instanceof ErreurAudit && (e.code === 'lien' || e.code === 'session')) throw e;
    }
  }
  return refus;
}

export const taille = (o: number) => (o >= 1048576 ? `${(o / 1048576).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(o / 1024))} Ko`);
export const messageDe = (e: unknown) => (e instanceof Error ? e.message : 'Action impossible.');
