/**
 * Choix du visiteur sur les cookies publicitaires (pixel Meta).
 *
 * Gardé dans le navigateur 6 mois, refus compris (recommandation CNIL) : passé
 * ce délai, le choix ne compte plus et la question est reposée. Sans choix
 * valide, la réponse est « non » : rien ne se charge.
 */
import { useSyncExternalStore } from 'react';

export type Choix = 'accepte' | 'refuse';
interface ChoixDate { choix: Choix; date: number }

const CLE = 'aissociate_cookies';
const DUREE_MOIS = 6;

// Repli quand le stockage est bloqué : le choix vaut pour la page ouverte.
let enMemoire: ChoixDate | null = null;
let gestionOuverte = false;
const abonnes = new Set<() => void>();
const prevenir = () => abonnes.forEach((f) => f());

function estValide(c: Partial<ChoixDate> | null, maintenant: number): c is ChoixDate {
  if (!c || (c.choix !== 'accepte' && c.choix !== 'refuse') || typeof c.date !== 'number') return false;
  const fin = new Date(c.date);
  fin.setMonth(fin.getMonth() + DUREE_MOIS);
  // Une date future (horloge déréglée) prolongerait le choix : on la rejette.
  return c.date <= maintenant && maintenant < fin.getTime();
}

function lire(): ChoixDate | null {
  let c: Partial<ChoixDate> | null = enMemoire;
  if (!c) {
    try { c = JSON.parse(localStorage.getItem(CLE) ?? 'null'); } catch { c = null; }
  }
  return estValide(c, Date.now()) ? c : null;
}

export function choixCookies(): Choix | null {
  return lire()?.choix ?? null;
}

export function enregistrerChoix(choix: Choix): void {
  const c: ChoixDate = { choix, date: Date.now() };
  enMemoire = null;
  try {
    // Retrait d'abord : si l'écriture échoue, un ancien accord ne doit pas survivre à un refus.
    localStorage.removeItem(CLE);
    localStorage.setItem(CLE, JSON.stringify(c));
  } catch {
    enMemoire = c;
  }
  gestionOuverte = false;
  prevenir();
}

/** Rouvre (ou referme) le bandeau à la demande, pour changer d'avis. */
export function ouvrirGestionCookies(ouvert = true): void {
  gestionOuverte = ouvert;
  prevenir();
}

function abonner(f: () => void): () => void {
  abonnes.add(f);
  window.addEventListener('storage', f); // choix fait dans un autre onglet
  return () => {
    abonnes.delete(f);
    window.removeEventListener('storage', f);
  };
}

export function useChoixCookies(): Choix | null {
  return useSyncExternalStore(abonner, choixCookies);
}
export function useGestionCookiesOuverte(): boolean {
  return useSyncExternalStore(abonner, () => gestionOuverte);
}
