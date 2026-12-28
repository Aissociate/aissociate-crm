// Contrôle des liens d'un message sortant : règles fixes, sans IA.
//
// Né d'un incident : l'assistant a envoyé à un client une adresse inventée
// (domaine en page de parking). Deux pièges à connaître :
//   - notre propre site répond 200 à N'IMPORTE quelle adresse (application web) :
//     une page aissociate.re se vérifie contre la liste des pages réelles ;
//   - un domaine inventé peut répondre 200 lui aussi (page de parking).
// Fonctions sans dépendance Deno (réseau injecté), testées avec vitest.

export type Gravite = "bloquant" | "avertissement";
export type Origine = "ia" | "utilisateur";
export interface Probleme {
  type: "lien_mort" | "lien_page_inconnue" | "lien_non_source" | "lien_incertain" | "lien_incoherent" | "contredit" | "invente" | "non_verifiable" | "controle_indisponible";
  gravite: Gravite;
  /** Un humain peut-il passer outre après lecture ? Jamais pour un lien mort ou une page inexistante. */
  forcable: boolean;
  extrait: string;
  explication: string;
  correction?: string;
}

export interface PagesSite {
  /** Chemins publics fixes, sans barre finale (« /formations »). */
  fixes: string[];
  /** Null : lecture impossible, la page est alors déclarée invérifiable. */
  formations: string[] | null;
  articles: string[] | null;
}

export interface Reseau {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Adresses IP du domaine ; tableau vide s'il n'existe pas ; lève si la résolution échoue. */
  resoudre: (hote: string) => Promise<string[]>;
}

const HOTES_SITE = new Set(["aissociate.re", "www.aissociate.re"]);
/** Services dont l'adresse suffit : la page demande une connexion ou s'ouvre dans une application. */
const HOTES_SURS = ["meet.jit.si", "wa.me", "w3.org"];
/** Pages personnelles à jeton et écrans du CRM : fabriquées par le code. */
const CHEMIN_JETON = /^\/(signature|emargement|espace|demo|positionnement|evaluation)\/[^/]+$|^\/studio(\/.*)?$|^\/(depot-audit|login|dashboard)$/;
const HOTE_CPF = "moncompteformation.gouv.fr";
const TLD = "re|fr|com|net|org|eu|io|ai|app|dev|info|biz|yt|mu";

const nettoyer = (u: string) => {
  let s = u.replace(/&amp;/gi, "&").replace(/[.,;:!?»”’*_]+$/u, "");
  // Parenthèse de la phrase, pas de l'adresse.
  while (/[)\]}]$/.test(s) && !/[([{]/.test(s)) s = s.slice(0, -1).replace(/[.,;:!?]+$/, "");
  return s;
};

/** Adresses citées, y compris sans « https:// » : les messageries les rendent cliquables. */
export function extraireLiens(...textes: (string | null | undefined)[]): string[] {
  const vus = new Set<string>();
  for (const t of textes) {
    if (!t) continue;
    let reste = t.replace(/https?:\/\/[^\s<>"'`]+/gi, (u) => { vus.add(nettoyer(u)); return " "; });
    reste = reste.replace(/[\w.+-]+@[\w.-]+/g, " ");
    for (const m of reste.matchAll(new RegExp(`(?<![\\w/.-])(?:[a-z0-9-]+\\.)+(?:${TLD})(?![\\w-]|\\.[a-z0-9])(?:/[^\\s<>"'\`]*)?`, "gi"))) {
      vus.add(`https://${nettoyer(m[0])}`);
    }
  }
  return [...vus];
}

const hoteDe = (u: string): string | null => { try { return new URL(u).hostname.toLowerCase(); } catch { return null; } };
const estHote = (h: string, base: string) => h === base || h.endsWith(`.${base}`);

/** Adresse interne : jamais appelée depuis le serveur. */
export function ipPrivee(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
  }
  // IPv6 : seules les adresses publiques (2000::/3) sont acceptées.
  return !/^[23][0-9a-f]{3}:/i.test(ip);
}

const PARKING = /parked domain|domain (?:name )?(?:is |has been )?(?:parked|for sale)|buy this domain|domaine (?:est |en )?(?:à vendre|parking)|sedoparking|hugedomains|parkingcrew/i;

type Etat = "ok" | "mort" | "incertain";
/** Le lien mène-t-il à une vraie page ? Un accès refusé (401, 403, 429…) compte comme existant. */
export async function testerLien(url: string, reseau: Reseau, delaiMs = 8000): Promise<{ etat: Etat; motif: string }> {
  let courante = url;
  const signal = AbortSignal.timeout(delaiMs);
  for (let saut = 0; saut < 5; saut++) {
    let u: URL;
    try { u = new URL(courante); } catch { return { etat: "mort", motif: "adresse mal formée" }; }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || (u.port && !["80", "443"].includes(u.port))
      || !/\.[a-z][a-z0-9-]*$/i.test(u.hostname)) return { etat: "incertain", motif: "adresse inhabituelle, non testée" };
    let ips: string[];
    try { ips = await reseau.resoudre(u.hostname); } catch { return { etat: "incertain", motif: "domaine impossible à vérifier pour le moment" }; }
    if (!ips.length) return { etat: "mort", motif: `le domaine ${u.hostname} n'existe pas` };
    if (ips.some(ipPrivee)) return { etat: "incertain", motif: "adresse interne, non testée" };
    try {
      const r = await reseau.fetch(courante, { redirect: "manual", signal, headers: { "User-Agent": "Mozilla/5.0 (compatible; VerificationLiens/1.0)", Accept: "text/html,*/*" } });
      const suite = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
      if (suite) { await r.body?.cancel(); courante = new URL(suite, courante).href; continue; }
      if (r.status === 404 || r.status === 410) { await r.body?.cancel(); return { etat: "mort", motif: `la page n'existe pas (erreur ${r.status})` }; }
      if (r.status >= 500 && r.status !== 503) { await r.body?.cancel(); return { etat: "incertain", motif: `le site répond en erreur (${r.status})` }; }
      if (r.ok && /html/i.test(r.headers.get("content-type") ?? "")) {
        if (PARKING.test(await debutPage(r))) return { etat: "mort", motif: `le domaine ${u.hostname} est vide : page de parking, aucun site derrière` };
      } else await r.body?.cancel();
      return { etat: "ok", motif: "" };
    } catch { return { etat: "incertain", motif: "le site n'a pas répondu" }; }
  }
  return { etat: "incertain", motif: "trop de redirections" };
}

/** 64 Ko au plus : de quoi reconnaître une page de parking. */
async function debutPage(r: Response): Promise<string> {
  const lecteur = r.body?.getReader();
  if (!lecteur) return "";
  const dec = new TextDecoder();
  let s = "";
  while (s.length < 65_536) {
    const { done, value } = await lecteur.read();
    if (done) break;
    s += dec.decode(value, { stream: true });
  }
  await lecteur.cancel().catch(() => {});
  return s;
}

/** Page de notre site : null si elle existe, sinon le problème. */
export function verifierPageSite(url: string, pages: PagesSite): Probleme | null {
  const chemin = decodeURI(new URL(url).pathname).replace(/\/+$/, "") || "/";
  if (pages.fixes.includes(chemin) || CHEMIN_JETON.test(chemin)) return null;
  const detail = /^\/(formations|blog)\/([^/]+)$/.exec(chemin);
  const liste = detail ? (detail[1] === "formations" ? pages.formations : pages.articles) : [];
  if (detail && liste === null) {
    return { type: "lien_incertain", gravite: "bloquant", forcable: true, extrait: url, explication: "Impossible de vérifier que cette page existe sur notre site pour le moment." };
  }
  if (detail && liste!.includes(detail[2])) return null;
  return {
    type: "lien_page_inconnue", gravite: "bloquant", forcable: false, extrait: url,
    explication: "Cette page n'existe pas sur notre site.",
    correction: detail?.[1] === "formations" ? "Utilisez l'adresse exacte de la formation dans le catalogue." : "Utilisez une page existante du site, ou retirez le lien.",
  };
}

export interface ContexteLiens {
  pages: PagesSite;
  reseau: Reseau;
  origine: Origine;
  /** Hôte de notre API (fichiers du stockage). */
  hoteApi?: string | null;
  /** Textes d'où un lien externe écrit par l'IA peut venir. Absent : provenance non contrôlée. */
  sources?: string;
}

export async function verifierLiens(textes: (string | null | undefined)[], x: ContexteLiens): Promise<Probleme[]> {
  const resultats = await Promise.all(extraireLiens(...textes).map(async (url): Promise<Probleme | null> => {
    const hote = hoteDe(url);
    if (!hote) return { type: "lien_mort", gravite: "bloquant", forcable: false, extrait: url, explication: "Adresse mal formée." };
    if (HOTES_SITE.has(hote)) {
      try { return verifierPageSite(url, x.pages); }
      catch { return { type: "lien_mort", gravite: "bloquant", forcable: false, extrait: url, explication: "Adresse mal formée." }; }
    }
    if ((x.hoteApi && hote === x.hoteApi) || HOTES_SURS.some((h) => estHote(hote, h))) return null;
    // Fiche Mon Compte Formation : illisible sans connexion, donc intestable. Écrite par
    // l'IA, elle doit venir mot pour mot de la demande, du CRM ou des notes internes.
    if (estHote(hote, HOTE_CPF)) {
      const u = new URL(url);
      const accueil = u.pathname === "/" && !u.search && !u.hash;
      if (accueil || x.origine !== "ia" || x.sources === undefined || x.sources.toLowerCase().includes(url.toLowerCase())) return null;
      return { type: "lien_non_source", gravite: "bloquant", forcable: true, extrait: url, explication: "L'IA a écrit cette adresse Mon Compte Formation, mais elle ne figure ni dans votre demande ni dans le CRM." };
    }
    const { etat, motif } = await testerLien(url, x.reseau);
    if (etat === "mort") {
      return { type: "lien_mort", gravite: "bloquant", forcable: false, extrait: url, explication: `Lien inutilisable : ${motif}.`, correction: "Retirez ce lien ou remplacez-le par la bonne adresse." };
    }
    if (x.origine === "ia" && x.sources !== undefined && !x.sources.toLowerCase().includes(hote.replace(/^www\./, ""))) {
      return { type: "lien_non_source", gravite: "bloquant", forcable: true, extrait: url, explication: "L'IA a écrit ce lien externe, mais il ne figure ni dans votre demande ni dans le CRM." };
    }
    if (etat === "incertain") {
      return { type: "lien_incertain", gravite: "bloquant", forcable: true, extrait: url, explication: `Lien non vérifié : ${motif}. Ouvrez-le avant d'envoyer.` };
    }
    return null;
  }));
  return resultats.filter((p): p is Probleme => p !== null);
}
