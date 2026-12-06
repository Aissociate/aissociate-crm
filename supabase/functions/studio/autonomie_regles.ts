// Mode autonome : le propriétaire choisit les actions que ses agents font sans lui demander.
// Tout est éteint par défaut. Une action autonome passe par le même chemin que le clic
// « Valider » (livrables.ts › deciderLivrable) : elle est décidée par la règle, journalisée,
// et visible dans « Aujourd'hui ». Ce module est pur (testé par vitest) ; la base est dans autonomie.ts.
//
// Deux mécanismes, à ne pas confondre :
// - action autonome : une proposition d'un type choisi par le propriétaire part sans validation ;
// - accord dans la conversation : « c'est ok, envoie » écrit par le propriétaire vaut un clic sur
//   « Valider » pour la proposition en attente de cette conversation. Rien n'est autonome ici.

/** Actions qu'on peut rendre autonomes. Tout type absent de cette liste exige toujours une validation. */
export const ACTIONS_AUTONOMES = [
  { cle: "drive_document", groupe: "Vos fichiers", label: "Créer un document dans votre Drive ou OneDrive", detail: "Un nouveau document, rangé dans votre espace de fichiers. Rien d'existant n'est modifié." },
  { cle: "drive_fichier", groupe: "Vos fichiers", label: "Déposer un fichier dans votre Drive ou OneDrive", detail: "Un fichier de « Mes ressources », copié tel quel." },
  { cle: "agenda_rdv", groupe: "Votre agenda", label: "Créer un rendez-vous sans invité", detail: "Un créneau dans votre agenda. Dès qu'il y a un invité, l'invitation attend votre accord." },
  { cle: "mail_interne", groupe: "Vos e-mails", label: "Vous écrire, à vous ou à un membre de votre espace", detail: "Seulement vers les adresses des personnes qui se connectent à votre Studio." },
  { cle: "mail_reponse", groupe: "Vos e-mails", label: "Répondre à un e-mail reçu", detail: "Une réponse dans un échange existant, sans pièce jointe, à trois destinataires au plus." },
  { cle: "mail_nouveau", groupe: "Vos e-mails", label: "Envoyer un nouvel e-mail à l'extérieur", detail: "Un premier message à un client ou un partenaire, sans pièce jointe, à trois destinataires au plus." },
  { cle: "reseaux_publication", groupe: "Vos réseaux sociaux", label: "Publier ou programmer une publication", detail: "Sur les comptes reliés à votre espace." },
  { cle: "reseaux_commentaire", groupe: "Vos réseaux sociaux", label: "Répondre à un commentaire", detail: "Sous l'une de vos publications." },
  { cle: "reseaux_message", groupe: "Vos réseaux sociaux", label: "Répondre à un message privé", detail: "Dans une conversation déjà ouverte par votre interlocuteur." },
] as const;
export type CleAutonomie = typeof ACTIONS_AUTONOMES[number]["cle"];
const CLES = new Set<string>(ACTIONS_AUTONOMES.map((a) => a.cle));

/** Ce qui ne devient jamais autonome, dit au client tel quel. */
export const JAMAIS_AUTONOMES = [
  "les envois groupés (mailings)",
  "tout ce qui parle de virement, d'IBAN ou de coordonnées bancaires",
  "les e-mails avec pièce jointe ou à plus de trois destinataires",
  "les actions dans vos applications reliées, vos API et vos serveurs MCP",
  "la création et la mise en route des routines",
];

export const PLAFOND_DEFAUT = 20;
export const PLAFOND_MAX = 100;
const DESTINATAIRES_MAX = 3;

export type Reglage = {
  /** Action → agents autorisés (null = toute l'équipe). Clé absente = action non autonome. */
  actions: Partial<Record<CleAutonomie, string[] | null>>;
  /** Nombre d'actions autonomes par jour (heure de La Réunion) ; au-delà, retour à la validation. */
  plafond_jour: number;
  /** « C'est ok, envoie » dans la conversation vaut validation (propriétaire seulement). */
  accord_chat: boolean;
};
export const REGLAGE_DEFAUT: Reglage = { actions: {}, plafond_jour: PLAFOND_DEFAUT, accord_chat: true };

/** Réglage lu en base ou reçu du navigateur : seules les clés connues et les agents de l'équipe sont gardés. */
export function nettoyerReglage(brut: unknown, equipe?: string[]): Reglage {
  const b = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const actions: Reglage["actions"] = {};
  const src = (b.actions && typeof b.actions === "object" ? b.actions : {}) as Record<string, unknown>;
  for (const [cle, v] of Object.entries(src)) {
    if (!CLES.has(cle)) continue;
    if (v === null || v === true) { actions[cle as CleAutonomie] = null; continue; }
    if (!Array.isArray(v)) continue;
    const agents = [...new Set(v.map(String))].filter((a) => /^[a-z0-9_-]{1,40}$/.test(a) && (!equipe || equipe.includes(a)));
    // Aucun agent retenu = action éteinte ; toute l'équipe cochée = « toute l'équipe ».
    if (agents.length) actions[cle as CleAutonomie] = equipe && agents.length === equipe.length ? null : agents;
  }
  const p = Math.round(Number(b.plafond_jour));
  return {
    actions,
    plafond_jour: Number.isFinite(p) && p >= 1 ? Math.min(p, PLAFOND_MAX) : PLAFOND_DEFAUT,
    accord_chat: b.accord_chat !== false,
  };
}

export const autonomieActive = (r: Reglage) => Object.keys(r.actions).length > 0;

const sansAccents = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Sujets qui exigent toujours un humain (même liste que la fraude au président du canal e-mail). */
export function sujetSensible(texte: string): boolean {
  const t = sansAccents(texte).toLowerCase();
  return /\biban\b|\bbic\b|\brib\b|coordonnees bancaires|compte bancaire|\bvirement\b|transfert d'argent|wire transfer|carte(s)? (cadeau|prepayee)|mot de passe|\bpassword\b/.test(t);
}

type ActionLue = { type?: unknown } & Record<string, unknown>;
const liste = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : []);
const texteDe = (a: ActionLue) => ["titre", "objet", "corps", "contenu", "texte", "description", "lieu"].map((c) => (typeof a[c] === "string" ? a[c] : "")).join("\n");

/**
 * Règle dont relève une action, ou la raison pour laquelle elle exige toujours une validation.
 * `internes` : adresses des utilisateurs de l'espace (les seules vers lesquelles « mail_interne » écrit).
 */
export function cleAutonomie(action: unknown, internes: string[] = []): { cle: CleAutonomie } | { refus: string } {
  const a = (action && typeof action === "object" ? action : {}) as ActionLue;
  if (sujetSensible(texteDe(a))) return { refus: "sujet sensible (argent, coordonnées bancaires, mot de passe)" };
  switch (a.type) {
    case "drive_creer_document": return { cle: "drive_document" };
    case "drive_deposer_fichier": return { cle: "drive_fichier" };
    case "agenda_creer":
      return liste(a.participants).length ? { refus: "rendez-vous avec invités" } : { cle: "agenda_rdv" };
    case "gmail_envoyer": {
      const dest = [...liste(a.a), ...liste(a.cc)];
      if (!dest.length) return { refus: "e-mail sans destinataire" };
      if (Array.isArray(a.pieces) && a.pieces.length) return { refus: "e-mail avec pièce jointe" };
      const dedans = new Set(internes.map((e) => e.trim().toLowerCase()));
      if (dest.every((d) => dedans.has(d))) return { cle: "mail_interne" };
      if (dest.length > DESTINATAIRES_MAX) return { refus: `e-mail à plus de ${DESTINATAIRES_MAX} destinataires` };
      return { cle: a.reponse_a_id ? "mail_reponse" : "mail_nouveau" };
    }
    case "reseaux_publier": return { cle: "reseaux_publication" };
    case "reseaux_repondre_commentaire": return { cle: "reseaux_commentaire" };
    case "reseaux_envoyer_message": return { cle: "reseaux_message" };
    default: return { refus: "type d'action jamais autonome" };
  }
}

export type Verdict = { autonome: true; cle: CleAutonomie } | { autonome: false; raison: string };

/** L'agent peut-il faire cette action sans demander ? `faitesAujourdhui` : actions autonomes déjà parties ce jour. */
export function peutAgirSeul(
  reglage: Reglage, action: unknown, agentId: string,
  contexte: { internes?: string[]; faitesAujourdhui: number },
): Verdict {
  if (!autonomieActive(reglage)) return { autonome: false, raison: "mode autonome éteint" };
  const r = cleAutonomie(action, contexte.internes);
  if ("refus" in r) return { autonome: false, raison: r.refus };
  if (!Object.hasOwn(reglage.actions, r.cle)) return { autonome: false, raison: "action non rendue autonome" };
  const agents = reglage.actions[r.cle];
  if (agents && !agents.includes(agentId)) return { autonome: false, raison: "agent non autorisé pour cette action" };
  if (contexte.faitesAujourdhui >= reglage.plafond_jour) return { autonome: false, raison: `plafond du jour atteint (${reglage.plafond_jour})` };
  return { autonome: true, cle: r.cle };
}

/** Début du jour à La Réunion (UTC+4, sans heure d'été), en ISO UTC. */
export function debutJourReunion(maintenant = new Date()): string {
  const local = new Date(maintenant.getTime() + 4 * 3_600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - 4 * 3_600_000).toISOString();
}

// ─── Accord donné dans la conversation ───────────────────────────────────────

/** Mots qui disent « fais-le ». Il en faut au moins un. */
const MOTS_ACTION = new Set(["envoie", "envoi", "envoies", "envoyer", "envoyez", "valide", "valider", "validez", "publie", "publier", "publiez", "lance", "lancer", "go", "feu"]);
/** Mots d'accompagnement tolérés. Tout autre mot (« pas », « mais », « demain », « à Paul »…) annule l'accord. */
const MOTS_NEUTRES = new Set([
  "c", "est", "ok", "okay", "oui", "d", "accord", "dacc", "parfait", "super", "top", "nickel", "merci", "stp", "svp", "s", "il", "te", "vous", "plait",
  "tu", "peux", "pouvez", "l", "le", "la", "les", "je", "j", "bon", "bien", "maintenant", "tout", "de", "suite", "y", "vas", "allez", "vert", "moi", "ca", "cela",
  "mail", "email", "e", "courriel", "message", "publication", "post", "document", "rdv", "rendez", "proposition", "donc", "alors", "ce", "cette", "ton", "ta",
]);

/** Référence de livrable citée dans le message (« valide L-88e7c4db »), en minuscules, ou null. */
export function referenceCitee(message: string): string | null {
  return message.match(/\bL-([0-9a-f]{8})\b/i)?.[1].toLowerCase() ?? null;
}

/**
 * Le message est-il un accord sans réserve (« c'est ok envoi stp », « vas-y, envoie ») ?
 * Volontairement strict : message court, fait seulement de mots d'accord, avec un verbe d'action.
 * Une question, une négation ou une précision (« envoie à Paul », « ok mais change le titre ») ne passent pas.
 */
export function estAccordOral(message: string, prenomsAgents: string[] = []): boolean {
  if (message.length > 120 || message.includes("?")) return false;
  const prenoms = new Set(prenomsAgents.map((p) => sansAccents(p).toLowerCase()));
  const mots = sansAccents(message.replace(/\bL-[0-9a-f]{8}\b/gi, " ")).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!mots.length || mots.length > 12) return false;
  let action = false;
  for (const m of mots) {
    if (MOTS_ACTION.has(m)) { action = true; continue; }
    if (!MOTS_NEUTRES.has(m) && !prenoms.has(m)) return false;
  }
  return action;
}

export type EnAttente = { id: string; titre: string };
export type ChoixAccord =
  | { valider: EnAttente }
  /** Plusieurs propositions attendent et aucune n'est citée : l'agent demande laquelle. */
  | { demander: EnAttente[] }
  | null;

/** Proposition visée par l'accord, parmi celles « à valider » de la conversation (porteuses d'une action). */
export function choisirPourAccord(message: string, enAttente: EnAttente[], prenomsAgents: string[] = []): ChoixAccord {
  if (!enAttente.length || !estAccordOral(message, prenomsAgents)) return null;
  const ref = referenceCitee(message);
  if (ref) {
    const cible = enAttente.find((l) => l.id.replace(/-/g, "").toLowerCase().startsWith(ref));
    return cible ? { valider: cible } : null;
  }
  return enAttente.length === 1 ? { valider: enAttente[0] } : { demander: enAttente };
}
