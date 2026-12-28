// Garde-fous de `send-email` : qui peut envoyer, et quoi joindre.
//
// Le relais de l'API n'exige qu'un JWT valide, et la clé anon (publique, livrée
// avec le site) en est un. Le contrôle de l'appelant se fait donc ici.
// Fonctions pures : aucune dépendance Deno, testées avec vitest.

export interface ProfilCrm {
  role?: string | null;
  is_admin?: boolean | null;
  actif?: boolean | null;
  approved?: boolean | null;
}

export type Acces =
  | { ok: true; appelant: "service" | "utilisateur" }
  | { ok: false; statut: 401 | 403; erreur: string };

/**
 * Seuls passent la clé de service (fonctions serveur) et un utilisateur du CRM
 * actif et approuvé. Comme dans l'application, un administrateur vaut approuvé.
 */
export async function controlerAppelant(authorization: string | null, acces: {
  cleService: string | undefined;
  /** Identifiant de l'utilisateur du jeton, null si le jeton n'est pas celui d'un utilisateur. */
  utilisateur: (jeton: string) => Promise<string | null>;
  profil: (id: string) => Promise<ProfilCrm | null>;
}): Promise<Acces> {
  const jeton = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? "")?.[1];
  if (!jeton) return { ok: false, statut: 401, erreur: "Non authentifié" };
  if (acces.cleService && jeton === acces.cleService) return { ok: true, appelant: "service" };
  const id = await acces.utilisateur(jeton);
  if (!id) return { ok: false, statut: 401, erreur: "Non authentifié" };
  const p = await acces.profil(id);
  const admin = p?.role === "admin" || p?.is_admin === true;
  if (p?.actif !== true || !(p.approved === true || admin)) {
    return { ok: false, statut: 403, erreur: "Envoi réservé aux utilisateurs actifs et approuvés du CRM" };
  }
  return { ok: true, appelant: "utilisateur" };
}

/**
 * Jeton de l'appelant s'il porte le rôle de service ET que l'API en confirme la
 * signature. Les tâches cron lisent leur clé dans le Vault : elle peut différer,
 * au caractère près, de celle de l'environnement des fonctions.
 */
export async function cleServiceConfirmee(authorization: string | null, signatureValide: (jeton: string) => Promise<boolean>): Promise<string | undefined> {
  const jeton = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? "")?.[1];
  if (!jeton) return undefined;
  try {
    const charge = JSON.parse(atob(jeton.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { role?: unknown };
    return charge.role === "service_role" && await signatureValide(jeton) ? jeton : undefined;
  } catch { return undefined; }
}

/** Invitation d'agenda fournie dans la requête (demo-rdv) : ni réseau ni fichier. */
const INVITATION = /^data:text\/calendar;charset=utf-8;base64,[A-Za-z0-9+/]+={0,2}$/;
/** Fichier d'un bucket public, ou lien signé d'un bucket privé. */
const CHEMIN_STOCKAGE = /^\/storage\/v1\/object\/(public|sign)\/[^/]+\/.+/;

/** URL normalisée si elle vise, en https, un fichier de notre stockage ; null sinon. */
export function urlDuStockage(valeur: string, baseApi: string): string | null {
  let url: URL, base: URL;
  try { url = new URL(valeur); base = new URL(baseApi); } catch { return null; }
  if (url.protocol !== "https:" || url.host !== base.host) return null;
  if (url.username || url.password || !CHEMIN_STOCKAGE.test(url.pathname)) return null;
  url.hash = "";
  return url.href;
}

export type Pieces =
  | { ok: true; pieces: { filename: string; path: string }[] }
  | { ok: false; erreur: string };

/** Pièces jointes → format nodemailer. Une seule pièce refusée bloque l'envoi : rien ne part incomplet. */
export function controlerPieces(attachments: unknown, options: { baseApi: string; service: boolean }): Pieces {
  if (attachments === undefined || attachments === null) return { ok: true, pieces: [] };
  if (!Array.isArray(attachments)) return { ok: false, erreur: "Pièces jointes illisibles" };
  const pieces: { filename: string; path: string }[] = [];
  for (const a of attachments as ({ filename?: unknown; url?: unknown } | null)[]) {
    if (!a?.url) continue;
    const filename = typeof a.filename === "string" && a.filename ? a.filename : "piece-jointe";
    const valeur = typeof a.url === "string" ? a.url : "";
    const path = options.service && INVITATION.test(valeur) ? valeur : urlDuStockage(valeur, options.baseApi);
    if (!path) {
      return { ok: false, erreur: `Pièce jointe « ${filename} » refusée : seuls les fichiers déposés dans le CRM peuvent être joints. Déposez le fichier, ou mettez son lien dans le message.` };
    }
    pieces.push({ filename, path });
  }
  return { ok: true, pieces };
}
