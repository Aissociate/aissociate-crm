import { supabase } from './supabase';

/**
 * Contrôleur indépendant des envois (supabase/functions/_shared/controle) : le
 * serveur relit chaque message et répond 422 { controle } s'il y trouve une erreur.
 */
export type ProblemeControle = {
  type: string; gravite: 'bloquant' | 'avertissement'; forcable: boolean;
  extrait: string; explication: string; correction?: string;
};
export type Controle = { ok: boolean; forcable: boolean; problemes: ProblemeControle[] };

export function lireControle(data: unknown): Controle | null {
  const c = (data as { controle?: Controle } | null)?.controle;
  return c && Array.isArray(c.problemes) ? c : null;
}

/** Remarques qui n'ont pas arrêté l'envoi, en texte ; null s'il n'y en a pas. */
export function alertesControle(data: unknown): string | null {
  const c = lireControle(data);
  if (!c?.ok || !c.problemes.length) return null;
  return `À vérifier, signalé par le contrôleur :\n${c.problemes.map((p) => `• ${p.extrait ? `« ${p.extrait} » : ` : ''}${p.explication}`).join('\n')}`;
}

export type ReponseEnvoi = { data: unknown; erreur: string | null; controle: Controle | null };

/** Appelle une fonction d'envoi. `controle` n'est rempli que si l'envoi est arrêté. */
export async function appelerControle(fonction: string, body: Record<string, unknown>): Promise<ReponseEnvoi> {
  const { data, error } = await supabase.functions.invoke(fonction, { body });
  if (!error) return { data, erreur: null, controle: null };
  // Le corps d'une réponse ne se lit qu'une fois : motif et remarques ensemble.
  const reponse = (error as { context?: Response }).context;
  const brut = typeof reponse?.text === 'function' ? await reponse.text().catch(() => '') : '';
  let corps: { error?: string; message?: string } | null = null;
  try { corps = JSON.parse(brut); } catch { /* corps non-JSON */ }
  return {
    data: null, controle: lireControle(corps),
    erreur: corps?.error ?? corps?.message ?? (brut.slice(0, 400) || (error as Error).message || 'envoi impossible'),
  };
}

/** Même appel, avec confirmation à l'écran quand l'utilisateur peut passer outre. */
export async function envoyerControle(fonction: string, body: Record<string, unknown>): Promise<ReponseEnvoi & { arrete: boolean }> {
  const r = await appelerControle(fonction, body);
  if (!r.controle) return { ...r, arrete: false };
  if (!r.controle.forcable || !window.confirm(`${r.erreur}\n\nEnvoyer quand même ?`)) return { ...r, arrete: true };
  const force = await appelerControle(fonction, { ...body, forcer: true });
  return { ...force, arrete: force.controle !== null };
}
