// Règles pures de la relève IMAP : repérer le dossier spam, lire une réponse SEARCH.

/** Noms usuels, dernier segment du chemin, pour les serveurs qui n'annoncent pas \Junk. */
const NOMS_SPAM = new Set([
  "junk", "spam", "spams", "junk e-mail", "junk email", "bulk mail", "pourriel", "pourriels",
  "indesirables", "courrier indesirable", "courriers indesirables",
]);

/** Nom IMAP (UTF-7 modifié : « ind&AOk-sirable ») en clair, sans accent ni casse. */
function nomSimple(brut: string): string {
  const clair = brut.replace(/&([A-Za-z0-9+,]*)-/g, (_, b64: string) => {
    if (!b64) return "&";
    try {
      const octets = atob(b64.replace(/,/g, "/"));
      let s = "";
      for (let i = 0; i + 1 < octets.length; i += 2) {
        s += String.fromCharCode((octets.charCodeAt(i) << 8) | octets.charCodeAt(i + 1));
      }
      return s;
    } catch { return ""; }
  });
  return clair.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

/**
 * Dossier spam parmi les lignes de `LIST "" "*"`. L'attribut \Junk (RFC 6154)
 * fait foi ; à défaut, le nom. Renvoie le nom tel que le serveur l'attend, sans
 * ses guillemets, ou null.
 */
export function trouverDossierSpam(lignes: string[]): string | null {
  let parNom: string | null = null;
  for (const ligne of lignes) {
    const m = ligne.match(/^\* LIST \(([^)]*)\) (?:NIL|"((?:\\.|[^"\\])*)") (.+)$/i);
    if (!m) continue;
    const [, attributs, sepBrut, nomBrut] = m;
    if (/\\Noselect\b/i.test(attributs)) continue;
    const cite = nomBrut.trim().match(/^"((?:\\.|[^"\\])*)"$/);
    const nom = cite ? cite[1].replace(/\\(.)/g, "$1") : nomBrut.trim();
    if (/\\Junk\b/i.test(attributs)) return nom;
    const sep = (sepBrut ?? "").replace(/\\(.)/g, "$1");
    const dernier = sep ? nom.split(sep).at(-1)! : nom;
    if (!parNom && NOMS_SPAM.has(nomSimple(dernier))) parNom = nom;
  }
  return parNom;
}

/** UID d'une réponse `UID SEARCH`, à partir de `depuis`, du plus ancien au plus récent. */
export function uidsTrouves(lignes: string[], depuis: number): number[] {
  const ligne = lignes.find((l) => /^\* SEARCH/i.test(l)) ?? "";
  return ligne.replace(/^\* SEARCH\s*/i, "").split(/\s+/).map(Number)
    .filter((u) => Number.isFinite(u) && u > 0)
    // `UID x:*` renvoie toujours au moins le dernier message de la boîte, même
    // quand son UID est inférieur à x : ce filtre évite de le retraiter sans fin.
    .filter((u) => u >= depuis)
    .sort((a, b) => a - b);
}
