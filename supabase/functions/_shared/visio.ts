// Visioformation : lien d'une salle Jitsi Meet.
//
// Une salle Jitsi n'a pas à être créée : elle existe dès qu'on ouvre son adresse.
// Générer un lien revient donc à choisir un nom de salle impossible à deviner.
// Module pur (aucun import Deno) ; même logique que src/lib/visio.ts côté CRM.
//
// Domaine : meet.jit.si par défaut ; le secret JITSI_DOMAINE pointe vers une
// instance Jitsi hébergée par l'organisme (même valeur que VITE_JITSI_DOMAINE).

export const JITSI_DOMAINE_DEFAUT = "meet.jit.si";
const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"; // 32 signes, sans 0/o/1/l

/** Titre réduit à des lettres et chiffres sans accent : « IA au quotidien » → « IaAuQuotidien ». */
export function nomSalle(titre: string): string {
  return String(titre ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .split(/[^A-Za-z0-9]+/).filter(Boolean)
    .map((m) => m[0].toUpperCase() + m.slice(1).toLowerCase()).join("").slice(0, 40);
}

/** Suffixe aléatoire (12 signes, 60 bits) : c'est lui qui protège la salle des curieux. */
function alea(n = 12): string {
  const o = new Uint8Array(n);
  crypto.getRandomValues(o);
  return Array.from(o, (x) => ALPHABET[x % ALPHABET.length]).join("");
}

/** Domaine sans protocole ni barre finale ; vide ou invalide : meet.jit.si. */
export function domaineVisio(domaine?: string | null): string {
  const d = String(domaine ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return /^[a-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~-]+)*$/i.test(d) ? d : JITSI_DOMAINE_DEFAUT;
}

/** Secret JITSI_DOMAINE s'il existe (rien hors Deno : tests, front). */
function domaineConfigure(): string | undefined {
  try { return (globalThis as { Deno?: { env: { get(cle: string): string | undefined } } }).Deno?.env.get("JITSI_DOMAINE"); } catch { return undefined; }
}

/** Nouveau lien de visioformation, différent à chaque appel. */
export function genererLienVisio(titre: string, domaine: string | null | undefined = domaineConfigure()): string {
  return `https://${domaineVisio(domaine)}/${["Aissociate", nomSalle(titre), alea()].filter(Boolean).join("-")}`;
}

/** Modalités pour lesquelles une salle de visio est attendue. */
export const modaliteAvecVisio = (modalite: string | null | undefined) => modalite === "distanciel" || modalite === "mixte";

/** Lien ouvrable tel quel : http(s) uniquement (jamais javascript:, data:…). */
export function lienVisioValide(lien: string | null | undefined): string | null {
  const l = String(lien ?? "").trim();
  return /^https?:\/\/[^\s<>"]+$/i.test(l) ? l : null;
}
