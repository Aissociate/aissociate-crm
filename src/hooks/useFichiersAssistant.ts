import { useCallback, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { appelAgent } from '@/lib/agentIA';
import { estImage, imageReduite } from '@/studio/extraction';

export const FICHIERS_MAX = 10;
const TAILLE_MAX = 15 * 1024 * 1024;
export const FORMATS = '.pdf,.docx,.xlsx,.pptx,.odt,.ods,.txt,.csv,.md,image/jpeg,image/png,image/webp';

export type FichierJoint = {
  cle: string; nom: string;
  etat: 'envoi' | 'lecture' | 'pret' | 'erreur';
  /** Identifiant du dépôt (`ai_fichiers`), connu une fois le fichier envoyé. */
  id: string | null; chemin: string | null;
  /** Nature reconnue par l'IA (« RIB », « devis signé »…), ou message d'erreur. */
  detail: string | null;
};

/** Photo allégée : assez nette pour être lue, acceptée par le modèle de lecture. */
async function preparer(f: File): Promise<File> {
  if (!estImage(f)) return f;
  const blob = await (await fetch(await imageReduite(f, 2200))).blob();
  return new File([blob], `${f.name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`, { type: 'image/jpeg' });
}

/** Fichiers joints au prochain message : dépôt privé, puis lecture par l'IA dès l'ajout. */
export function useFichiersAssistant(userId: string | undefined) {
  const [fichiers, setFichiers] = useState<FichierJoint[]>([]);
  const maj = (cle: string, v: Partial<FichierJoint>) =>
    setFichiers((l) => l.map((f) => (f.cle === cle ? { ...f, ...v } : f)));

  const traiter = async (cle: string, source: File) => {
    try {
      if (!userId) throw new Error('Session expirée, reconnectez-vous.');
      const f = await preparer(source);
      if (f.size > TAILLE_MAX) throw new Error('Plus de 15 Mo');
      const ext = f.name.match(/\.[A-Za-z0-9]{1,5}$/)?.[0].toLowerCase() ?? '';
      const chemin = `${userId}/${crypto.randomUUID()}${ext}`;
      const { error } = await supabase.storage.from('assistant').upload(chemin, f, { upsert: false });
      if (error) throw new Error(error.message);
      const { data, error: eLigne } = await supabase.from('ai_fichiers')
        .insert({ user_id: userId, nom: f.name, chemin, taille: f.size }).select('id').single();
      if (eLigne || !data) {
        await supabase.storage.from('assistant').remove([chemin]);
        throw new Error(eLigne?.message ?? 'Envoi impossible');
      }
      maj(cle, { etat: 'lecture', id: data.id, chemin });
      const r = await appelAgent({ mode: 'lire_fichier', fichier_id: data.id });
      if (!r.ok) throw new Error(String(r.data?.error ?? 'Lecture impossible'));
      const analyse = r.data?.analyse as { nature?: string } | undefined;
      maj(cle, { etat: 'pret', detail: analyse?.nature ?? null });
    } catch (e) {
      maj(cle, { etat: 'erreur', detail: e instanceof Error ? e.message : String(e) });
    }
  };

  const ajouter = (liste: Iterable<File>) => {
    const nouveaux = [...liste].slice(0, Math.max(0, FICHIERS_MAX - fichiers.length))
      .map((file) => ({ file, cle: crypto.randomUUID() }));
    setFichiers((l) => [...l, ...nouveaux.map(({ file, cle }): FichierJoint =>
      ({ cle, nom: file.name, etat: 'envoi', id: null, chemin: null, detail: null }))]);
    for (const { file, cle } of nouveaux) void traiter(cle, file);
  };

  const retirer = (f: FichierJoint) => {
    setFichiers((l) => l.filter((x) => x.cle !== f.cle));
    // Dépôt non envoyé : rien ne doit en rester.
    if (f.id) void supabase.from('ai_fichiers').delete().eq('id', f.id);
    if (f.chemin) void supabase.storage.from('assistant').remove([f.chemin]);
  };

  /** Fichiers partis avec le message : la liste se vide, les dépôts restent. */
  const vider = useCallback(() => setFichiers([]), []);

  return { fichiers, ajouter, retirer, vider, enCours: fichiers.some((f) => f.etat === 'envoi' || f.etat === 'lecture') };
}
