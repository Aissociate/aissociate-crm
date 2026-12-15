// Espace d'images du CRM (page « Images ») : PNG et JPG rangés dans le bucket
// public « documents », référencés dans la table `documents`. Leur adresse https
// est permanente et lisible sans connexion.
import { supabase } from './supabase';

export const TAILLE_MAX_IMAGE = 10 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg' };
const REPERE_PUBLIC = '/storage/v1/object/public/documents/';

/** Motif de refus d'un fichier, ou null s'il est accepté. */
export function refusImage(f: { type: string; size: number }): string | null {
  if (!EXTENSIONS[f.type]) return 'format non accepté (PNG ou JPG seulement)';
  if (f.size === 0) return 'fichier vide';
  if (f.size > TAILLE_MAX_IMAGE) return 'plus de 10 Mo';
  return null;
}

/** Titre par défaut : nom du fichier sans extension. */
export const titreImage = (nom: string) => nom.replace(/\.[^.]+$/, '').trim() || 'Image';

/** Chemin lisible et unique : images/logo-famille-1a2b3c4d.png */
export function cheminImage(nom: string, mime: string, unique: string): string {
  const base = titreImage(nom).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '') || 'image';
  return `images/${base}-${unique}.${EXTENSIONS[mime] ?? 'png'}`;
}

/** Image PNG ou JPG à adresse publique (exclut les chemins des espaces privés). */
export const estImagePublique = (url: string | null | undefined) =>
  /^https:\/\/[^?#]+\.(png|jpe?g)(?:[?#]|$)/i.test(url ?? '');

/** Chemin dans le bucket public d'une image déposée ici ; null pour tout autre fichier. */
export function cheminDepuisUrl(url: string | null | undefined): string | null {
  const i = (url ?? '').indexOf(REPERE_PUBLIC);
  if (i < 0) return null;
  const chemin = decodeURIComponent((url as string).slice(i + REPERE_PUBLIC.length).split(/[?#]/)[0]);
  return chemin.startsWith('images/') ? chemin : null;
}

/** Dépose une image et la référence. Renvoie le message d'erreur, ou null. */
export async function deposerImage(file: File, ownerId: string | undefined): Promise<string | null> {
  const refus = refusImage(file);
  if (refus) return refus;
  const bucket = supabase.storage.from('documents');
  const chemin = cheminImage(file.name, file.type, crypto.randomUUID().slice(0, 8));
  const { error } = await bucket.upload(chemin, file, { cacheControl: '3600', upsert: false, contentType: file.type });
  if (error) return error.message;
  const { error: erreurLigne } = await supabase.from('documents').insert({
    titre: titreImage(file.name), categorie: 'image', dossier: 'Images', tags: ['image'], statut: 'actif',
    fichier_url: bucket.getPublicUrl(chemin).data.publicUrl, owner_id: ownerId,
  });
  if (erreurLigne) {
    await bucket.remove([chemin]); // pas de fichier public orphelin
    return erreurLigne.message;
  }
  return null;
}

/** Retire l'image de la liste et efface le fichier : son lien cesse de fonctionner. */
export async function supprimerImage(doc: { id: string; fichier_url: string | null }): Promise<string | null> {
  const { data, error } = await supabase.from('documents').delete().eq('id', doc.id).select('id');
  if (error) return error.message;
  if (!data?.length) return 'suppression non autorisée';
  const chemin = cheminDepuisUrl(doc.fichier_url);
  if (!chemin) return null;
  // Une « nouvelle version » de l'espace documentaire peut partager le même fichier.
  const { data: autres, error: e2 } = await supabase.from('documents').select('id').eq('fichier_url', doc.fichier_url as string).limit(1);
  if (e2) return `image retirée de la liste, mais fichier encore en ligne (${e2.message})`;
  if (autres?.length) return null;
  const { error: e3 } = await supabase.storage.from('documents').remove([chemin]);
  return e3 ? `image retirée de la liste, mais fichier encore en ligne (${e3.message})` : null;
}
