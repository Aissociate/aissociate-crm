// Client HTTP du Studio IA. Volontairement indépendant du client Supabase du
// CRM : les clients n'ont pas de session Supabase, seulement un jeton Studio.
const URL_FN = `${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/studio`;
const ANON = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '';
const CLE_JETON = 'studio.jeton';

/** Léa : point d'entrée de l'espace, elle fait travailler les spécialistes (voir equipe.ts côté serveur). */
export const ORCHESTRATEUR = 'lea';

export type Champ = {
  nom: string; label: string; type: 'texte' | 'long' | 'choix'; options?: string[]; requis?: boolean; aide?: string;
  /** Formulation en question du champ à choix d'une mission guidée (« Sur quel ton ? ») ; sinon le libellé. */
  question?: string;
};
export type SuperPouvoir = {
  id: string; titre: string; description?: string; champs: Champ[]; media?: 'image' | 'video';
  /** Ce que le dirigeant reçoit (« un e-mail prêt à envoyer ») ; sinon voir missionGuidee.ts. */
  recoit?: string;
};
export type Media = {
  id: string; type: 'image' | 'video'; statut: 'en_cours' | 'pret' | 'echec';
  url?: string | null; erreur?: string | null; mime?: string | null;
};
export type Agent = {
  super_pouvoirs: SuperPouvoir[];
  photo?: string | null;
  id: string; prenom: string; metier: string; accroche: string; description: string;
  demandes: { titre: string; prompt: string }[]; minutes_par_tache: number; couleur: string; ordre: number;
};
export type Conversation = { id: string; agent_id: string; titre: string; updated_at: string };
export type Message = {
  id?: string; role: 'user' | 'assistant'; content: string; retour?: number | null; epingle?: boolean; created_at?: string;
  media?: Media | null;
  /** Visuels et vidéos lancés par l'agent pendant la réponse (en direct ; ensuite, repères du contenu). */
  medias?: Media[];
  /** Actions d'outils (Drive…) menées pendant la réponse — affichage seulement. */
  outils?: string[];
  /** Pièces jointes du message (noms seulement ; le texte reste côté serveur). */
  pieces?: { nom: string; format: string | null; taille: number | null }[];
};
/** Pièce jointe : texte extrait, ou image (URL data) décrite par le serveur. */
export type PieceJointe = { nom: string; format: string; taille: number; contenu: string; image?: string };
export type Ressource = {
  id: string; titre: string; type: 'fichier' | 'note'; format: string | null; taille: number | null;
  actif: boolean; created_at: string; studio_users: { prenom: string | null; nom: string | null } | null;
  dossier_id?: string | null;
  /** Nature sensible reconnue à l'ajout (RIB, pièce d'identité, paie…) : désactivée par défaut. */
  sensible?: 'rib' | 'identite' | 'paie' | 'securite_sociale' | null;
};
export type Me = {
  user: { id: string; email: string; prenom: string | null; nom: string | null; role: 'proprietaire' | 'membre'; doit_changer: boolean; cgv_a_accepter?: boolean; tutoriel_vu?: boolean | null;
    /** Dernière nouveauté vue (nouveautes.ts) ; null = aucune, absent = le serveur ne le sait pas encore. */
    nouveaute_vue?: string | null };
  /** Essai gratuit en cours ou terminé (null : espace hors essai ou abonnement payé). */
  essai?: { fin: string; jours_restants: number; termine: boolean } | null;
  /** Stage de 30 jours : fin, jours restants, terminé = agents en sommeil (null hors Stage). */
  stage?: { fin: string; jours_restants: number; termine: boolean } | null;
  /** Stage : badge d'accès offert 7 jours dès le premier outil relié ; fin null = pas encore commencé. */
  badge_decouverte?: { fin: string | null; jours_restants: number; termine: boolean; commence?: boolean } | null;
  workspace: { id: string; nom: string; offre: string; quota_messages_mois: number | null; contexte_entreprise: string; expire_le: string | null; suspendu?: boolean;
    /** Au moins une action part sans validation (Réglages › Autonomie). */
    autonomie_active?: boolean };
  agents: Agent[];
  stats: {
    demandes_mois: number; quota_mois: number | null; reponses_mois: number;
    minutes_gagnees_mois: number; minutes_gagnees_total: number; ressources_actives: number; livrables_a_valider?: number;
  };
  conversations: Conversation[];
  /** Première ouverture : mission tirée du questionnaire, à lancer en un clic (null dès qu'une conversation existe). */
  premiere_mission?: { agent_id: string; titre: string; message: string } | null;
};

export class SessionExpiree extends Error {}

/** Papier à en-tête du client (exports Word / PDF). */
export type Entete = {
  raison_sociale?: string; adresse?: string; code_postal?: string; ville?: string;
  telephone?: string; email?: string; site?: string; siret?: string; mentions?: string;
};
export type EnteteComplete = { entete: Entete; logo_url: string | null; disponible: boolean };

export const jeton = {
  lire(): string | null { try { return localStorage.getItem(CLE_JETON); } catch { return null; } },
  ecrire(t: string | null) {
    try { if (t) localStorage.setItem(CLE_JETON, t); else localStorage.removeItem(CLE_JETON); } catch { /* stockage bloqué */ }
  },
};

function entetes(): HeadersInit {
  return { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}` };
}

/** Appel d'une action JSON. Lève SessionExpiree sur 401 (jeton invalide). */
export async function appel<T = Record<string, unknown>>(action: string, donnees: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(URL_FN, {
    method: 'POST', headers: entetes(),
    body: JSON.stringify({ action, token: jeton.lire(), ...donnees }),
  });
  const corps = await r.json().catch(() => ({}));
  if (r.status === 401 && action !== 'login') { jeton.ecrire(null); throw new SessionExpiree(corps.error ?? 'Session expirée'); }
  if (!r.ok) throw new Error(corps.error ?? `Erreur ${r.status}`);
  return corps as T;
}

/** Chat en flux SSE : `onDelta` reçoit le texte au fil de l'eau. */
export async function discuter(
  params: {
    agent_id: string; message?: string; conversation_id?: string | null; pouvoir?: { id: string; valeurs: Record<string, string> }; pieces?: PieceJointe[];
    /** Mission guidée : la réponse est soumise d'office comme livrable à valider. */
    mission?: boolean;
  },
  cb: {
    onMeta?: (m: { conversation_id: string; ressources: string[]; savoirs?: { titre: string; source: string | null }[] }) => void;
    onDelta: (t: string) => void;
    onOutil?: (libelle: string) => void;
    /** Document HTML créé ou modifié par l'agent : à ouvrir dans le panneau de droite. */
    onDocument?: (d: { id: string; titre: string }) => void;
    /** Visuel ou vidéo lancé par l'agent (outil creer_media) : affiché aussitôt, en cours de création. */
    onMedia?: (m: Media) => void;
  },
  signal?: AbortSignal,
): Promise<{ message_id: string | null; conversation_id: string }> {
  const r = await fetch(URL_FN, {
    method: 'POST', headers: entetes(), signal,
    body: JSON.stringify({ action: 'chat', token: jeton.lire(), ...params }),
  });
  if (!r.ok || !r.body) {
    const corps = await r.json().catch(() => ({}));
    if (r.status === 401) { jeton.ecrire(null); throw new SessionExpiree(corps.error ?? 'Session expirée'); }
    throw new Error(corps.error ?? `Erreur ${r.status}`);
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let fin: { message_id: string | null; conversation_id: string } | null = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const blocs = buf.split('\n\n');
    buf = blocs.pop() ?? '';
    for (const bloc of blocs) {
      const ev = /^event: (.+)$/m.exec(bloc)?.[1];
      const raw = /^data: (.+)$/m.exec(bloc)?.[1];
      if (!ev || !raw) continue;
      let data: Record<string, unknown>;
      try { data = JSON.parse(raw); } catch { continue; }
      // Les erreurs serveur doivent remonter telles quelles (hors du try/catch du parse).
      if (ev === 'error') throw new Error(String(data.message ?? 'Erreur du service IA'));
      if (ev === 'meta') cb.onMeta?.(data as never);
      if (ev === 'delta') cb.onDelta(String(data.text ?? ''));
      if (ev === 'outil') cb.onOutil?.(String(data.libelle ?? ''));
      if (ev === 'document') cb.onDocument?.(data as never);
      if (ev === 'media') cb.onMedia?.(data as never);
      if (ev === 'done') fin = data as never;
    }
  }
  if (!fin) throw new Error('Réponse interrompue. Réessayez.');
  return fin;
}

/** Prénom tel qu'on l'affiche : « shanti » → « Shanti », « jean-pierre » → « Jean-Pierre » (le reste est laissé tel que saisi). */
export function majuscule(prenom: string | null | undefined): string {
  return (prenom ?? '').trim().replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, lettre: string) => sep + lettre.toLocaleUpperCase('fr-FR'));
}

export function minutesEnTexte(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

/** Balise de relais émise par un agent face à une demande hors de son périmètre. */
export function extraireRelais(contenu: string): { texte: string; relais: string | null } {
  const m = /\[\[RELAIS:([a-z0-9_-]+)\]\]/i.exec(contenu);
  // Pendant le flux, une balise incomplète en fin de texte est masquée aussi.
  const texte = contenu.replace(/\[\[RELAIS:[a-z0-9_-]+\]\]/gi, '').replace(/\[\[(R(E(L(A(I(S(:[a-z0-9_-]*\]?)?)?)?)?)?)?)?$/i, '').trimEnd();
  return { texte, relais: m ? m[1].toLowerCase() : null };
}
