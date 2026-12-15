/**
 * Pixel Meta (publicité Facebook / Instagram) : pages publiques du site seulement.
 *
 * L'application est une SPA qui sert aussi le CRM, le Studio et les pages à
 * jeton. Le pixel lit le texte des boutons et les champs de formulaire : chargé
 * sur ces écrans, il enverrait à Meta des noms de contacts et des e-mails
 * (constaté le 15/12/2026 sur /calendrier). D'où quatre règles :
 *
 *  1. le script n'est plus dans index.html : il est chargé depuis SiteFrame, et
 *     seulement si l'adresse figure dans la liste blanche ci-dessous ;
 *  2. une fois en mémoire il ne peut plus être retiré : passer du site au CRM
 *     recharge la page avant d'afficher l'écran (cf. GardePixel) ;
 *  3. sur le site, la collecte automatique (clics, métadonnées, changements
 *     d'adresse) est coupée : seul notre PageView part ;
 *  4. rien ne se charge sans l'accord du visiteur (cf. consentement.ts).
 */

import { choixCookies } from './consentement';

const PIXEL_ID = '552188931169395';

/**
 * Liste blanche : une page absente d'ici n'a pas le pixel, page 404 comprise
 * (une adresse à jeton mal recopiée y aboutit). Alignée sur les routes du site
 * dans App.tsx, ce que vérifie pixelMeta.test.ts.
 */
const PAGES_PUBLIQUES = [
  /^\/$/,
  /^\/(formation-ia|assistance|developpement|agents-ia|aides-formation|contact|formulaire)$/i,
  /^\/(mentions-legales|confidentialite|accessibilite|reclamations)$/i,
  /^\/(formations|blog)(\/[^/]+)?$/i,
  /^\/affiliation(\/test)?$/i,
];

export function estPagePublique(pathname: string): boolean {
  const chemin = pathname.replace(/\/+$/, '') || '/';
  return PAGES_PUBLIQUES.some((motif) => motif.test(chemin));
}

/**
 * Le pixel transmet `document.referrer` à Meta. Venir d'un écran privé par un
 * lien classique (page à jeton → accueil) lui donnerait l'adresse complète,
 * jeton compris : dans ce cas on ne le charge pas.
 */
export function vientDUnePagePrivee(referent: string, origine: string): boolean {
  if (!referent) return false;
  try {
    const url = new URL(referent);
    return url.origin === origine && !estPagePublique(url.pathname);
  } catch {
    return false;
  }
}

interface Fbq {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState: boolean;
  allowDuplicatePageViews: boolean;
}

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

/** Le script Meta est-il en mémoire dans cet onglet ? */
export function pixelCharge(): boolean {
  return typeof window !== 'undefined' && !!window.fbq;
}

function chargerPixel(): void {
  // Amorce officielle de Meta : met les appels en file jusqu'à l'arrivée du script.
  const fbq = function (...args: unknown[]) {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  } as Fbq;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = '2.0';
  fbq.queue = [];
  // Sans ceci, le script envoie lui-même un PageView à chaque changement
  // d'adresse, donc aussi pour /login juste avant notre rechargement.
  fbq.disablePushState = true;
  // Meta ignore sinon tout PageView après le premier : la navigation interne ne compterait plus.
  fbq.allowDuplicatePageViews = true;
  window.fbq = fbq;
  window._fbq = fbq;

  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://connect.facebook.net/en_US/fbevents.js';
  document.head.appendChild(script);

  // À placer avant `init` : coupe les événements automatiques (texte des boutons cliqués).
  fbq('set', 'autoConfig', false, PIXEL_ID);
  fbq('init', PIXEL_ID);
}

/**
 * Supprime ce que le pixel a déposé. Meta pose ses cookies sur le domaine le plus
 * large possible (.aissociate.re), qu'il faut redonner à l'identique pour les
 * effacer, et garde aussi la page de provenance dans le stockage local.
 */
export function supprimerTracesMeta(): void {
  const parties = window.location.hostname.split('.');
  const domaines = ['', ...parties.map((_, i) => `; domain=.${parties.slice(i).join('.')}`)];
  for (const nom of ['_fbp', '_fbc']) {
    for (const domaine of domaines) document.cookie = `${nom}=; Max-Age=0; path=/${domaine}`;
  }
  try {
    for (const cle of ['lastExternalReferrer', 'lastExternalReferrerTime']) localStorage.removeItem(cle);
  } catch { /* stockage bloqué : rien n'a pu y être écrit */ }
}

/** Après un refus : efface ses traces et, si le script est en mémoire, recharge la page pour l'en retirer. */
export function retirerPixel(): void {
  supprimerTracesMeta();
  if (pixelCharge()) window.location.reload();
}

/**
 * Compte la vue d'une page du site ; charge le pixel au premier appel.
 * Sans accord, ne charge rien et efface les traces restantes (accord expiré, ou
 * visite antérieure au bandeau).
 */
export function suivrePagePixel(pathname: string): void {
  if (choixCookies() !== 'accepte') {
    supprimerTracesMeta();
    return;
  }
  if (!estPagePublique(pathname)) return;
  if (!pixelCharge()) {
    if (vientDUnePagePrivee(document.referrer, window.location.origin)) return;
    chargerPixel();
  }
  window.fbq?.('track', 'PageView');
}
