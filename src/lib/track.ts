import { supabase } from './supabase';
import { estPagePublique } from './pixelMeta';

/**
 * Mesure d'audience maison, dispensée de consentement tant qu'elle respecte les
 * conditions de la CNIL : identifiant de 13 mois au plus, opposition possible,
 * aucun recoupement avec d'autres données, conservation de 25 mois au plus
 * (purge rgpd-purge à 24 mois). À garder en tête avant d'y ajouter une donnée.
 */

const VISITOR_KEY = 'aiv'; // identifiant visiteur anonyme (1st-party) : { id, date de création }
const OPPOSITION_KEY = 'aiv_non'; // présent = le visiteur refuse la mesure
const VIE_MOIS = 13;

/**
 * Identifiant visiteur, stocké localement. Renouvelé 13 mois après sa création :
 * la date n'est jamais repoussée par une nouvelle visite. L'ancien format (texte
 * seul, sans date) a un âge inconnu : il est remplacé aussitôt.
 */
function visitorId(): string {
  try {
    const maintenant = Date.now();
    let connu: { id?: unknown; date?: unknown } | null = null;
    try { connu = JSON.parse(localStorage.getItem(VISITOR_KEY) ?? 'null'); } catch { /* ancien format */ }
    if (typeof connu?.id === 'string' && typeof connu.date === 'number' && connu.date <= maintenant) {
      const fin = new Date(connu.date);
      fin.setMonth(fin.getMonth() + VIE_MOIS);
      if (maintenant < fin.getTime()) return connu.id;
    }
    const id = crypto.randomUUID?.() ?? `${maintenant}-${Math.round(Math.random() * 1e9)}`;
    localStorage.setItem(VISITOR_KEY, JSON.stringify({ id, date: maintenant }));
    return id;
  } catch {
    return 'anon';
  }
}

// Repli quand le stockage est bloqué : l'opposition vaut pour la page ouverte.
let oppositionEnMemoire = false;

export function mesureRefusee(): boolean {
  try {
    return oppositionEnMemoire || localStorage.getItem(OPPOSITION_KEY) !== null;
  } catch {
    return oppositionEnMemoire;
  }
}

/** Opposition du visiteur (sans limite de durée) : plus aucun envoi, identifiant effacé. */
export function refuserMesure(refus: boolean): void {
  oppositionEnMemoire = refus;
  try {
    if (refus) {
      localStorage.removeItem(VISITOR_KEY);
      localStorage.removeItem(THROTTLE_KEY);
      localStorage.setItem(OPPOSITION_KEY, '1');
    } else {
      localStorage.removeItem(OPPOSITION_KEY);
    }
  } catch { /* stockage bloqué : repli en mémoire */ }
}

/** Une adresse hors du site public peut contenir un jeton (/espace/…, ou lien mal recopié) : on ne la garde pas. */
function cheminSansJeton(chemin: string): string {
  return estPagePublique(chemin) ? chemin : '/page-introuvable';
}

/** Page de provenance ; pour un écran privé du même site, seule l'origine est gardée. */
export function provenance(referent: string, origine: string): string | null {
  if (!referent) return null;
  try {
    const url = new URL(referent);
    return url.origin === origine && !estPagePublique(url.pathname) ? url.origin : referent;
  } catch {
    return null;
  }
}

/**
 * Enregistre une vue de page du site vitrine (analytics 1st-party).
 * Non bloquant pour le visiteur, mais l'échec est tracé en console : un INSERT
 * Supabase ne « throw » pas sur erreur RLS/grant — il renvoie `{ error }` —, il
 * faut donc le lire explicitement, sinon une panne d'écriture reste invisible.
 */
const THROTTLE_KEY = 'aiv_seen'; // { [path]: timestamp du dernier envoi }
const THROTTLE_MS = 30 * 60 * 1000; // 30 min

/**
 * Une même page revue par le même visiteur dans la demi-heure n'est pas
 * recomptée : un écran qui se recharge en boucle ou un moniteur de
 * disponibilité gonflait les vues (constaté : 2 visitor_id = 96 % des vues
 * de l'accueil sur 30 jours), ce qui rendait le taux de conversion illisible.
 */
function alreadyCounted(path: string): boolean {
  try {
    const seen = JSON.parse(localStorage.getItem(THROTTLE_KEY) || '{}');
    const now = Date.now();
    if (seen[path] && now - seen[path] < THROTTLE_MS) return true;
    seen[path] = now;
    // Purge des entrées expirées pour ne pas grossir indéfiniment.
    for (const k of Object.keys(seen)) if (now - seen[k] >= THROTTLE_MS) delete seen[k];
    localStorage.setItem(THROTTLE_KEY, JSON.stringify(seen));
    return false;
  } catch {
    return false; // stockage indisponible : on compte (comportement historique)
  }
}

/**
 * Enregistre un clic sortant (téléphone, WhatsApp) sous un chemin /click/<nom>.
 * Ces lignes vivent dans page_views mais sont EXCLUES des KPI visiteurs du
 * dashboard (fonction SQL dashboard_visiteurs) : ce sont des conversions, pas
 * des vues. Dédoublonné sur 10 s pour absorber les double-clics.
 */
const lastClick: Record<string, number> = {};
export async function trackClick(name: string): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.webdriver) return;
    if (mesureRefusee()) return;
    const now = Date.now();
    if (lastClick[name] && now - lastClick[name] < 10_000) return;
    lastClick[name] = now;
    const { error } = await supabase.from('page_views').insert({
      path: `/click/${name}`,
      visitor_id: visitorId(),
      referrer: cheminSansJeton(window.location.pathname),
    });
    if (error) console.warn('[analytics] clic insert échoué :', error.message);
  } catch (e) {
    console.warn('[analytics] clic insert exception :', e instanceof Error ? e.message : e);
  }
}

export async function trackPageView(chemin: string): Promise<void> {
  try {
    if (mesureRefusee()) return;
    const path = cheminSansJeton(chemin);
    // Navigateurs pilotés (crawlers exécutant le JS, tests) : pas des visiteurs.
    if (typeof navigator !== 'undefined' && navigator.webdriver) return;
    if (alreadyCounted(path)) return;
    const { error } = await supabase.from('page_views').insert({
      path,
      visitor_id: visitorId(),
      referrer: provenance(document.referrer, window.location.origin),
    });
    if (error) console.warn('[analytics] page_views insert échoué :', error.message);
  } catch (e) {
    console.warn('[analytics] page_views insert exception :', e instanceof Error ? e.message : e);
  }
}
