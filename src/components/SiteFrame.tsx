import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import SamWidget from '@/site/components/SamWidget';
import { trackPageView, trackClick } from '@/lib/track';
import { suivrePagePixel } from '@/lib/pixelMeta';
import { useChoixCookies } from '@/lib/consentement';
import BandeauCookies from '@/site/components/BandeauCookies';

/**
 * Layout du site vitrine public : rend les pages publiques, le bouton WhatsApp
 * et la bulle de Sam (agent IA). L'accès à l'espace Admin est dans le pied de page.
 *
 * L'auth est désormais gérée par l'unique AuthProvider du CRM (monté dans main.tsx) ;
 * la vitrine n'a plus son propre contexte d'auth.
 *
 * Analytics 1st-party : chaque page publique consultée est enregistrée dans
 * `page_views` (visiteur anonyme), alimentant les KPI « visiteurs » du dashboard.
 */
export default function SiteFrame() {
  const { pathname, hash } = useLocation();
  const lastTracked = useRef<string | null>(null);
  const dernierePagePixel = useRef<string | null>(null);
  const choix = useChoixCookies();

  useEffect(() => {
    if (lastTracked.current === pathname) return; // évite le double-comptage (StrictMode / re-render)
    lastTracked.current = pathname;
    void trackPageView(pathname);
  }, [pathname]);

  // Pixel Meta : une vue par page, et la page en cours dès que l'accord est donné.
  useEffect(() => {
    if (choix === 'accepte') {
      if (dernierePagePixel.current === pathname) return;
      dernierePagePixel.current = pathname;
    }
    suivrePagePixel(pathname);
  }, [pathname, choix]);

  // Ancres inter-pages (ex. /contact -> /#faq) : le routeur SPA ne scrolle pas
  // nativement vers le hash après navigation. Saut instantané + une correction
  // différée (la position de la cible bouge pendant le chargement des images).
  useEffect(() => {
    if (!hash) return;
    const jump = () => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
    jump();
    const t = setTimeout(jump, 600);
    return () => clearTimeout(t);
  }, [pathname, hash]);

  return (
    <>
      {/* Avant le contenu : premier arrêt au clavier */}
      <BandeauCookies />
      <Outlet />
      {/* Canal de contact sans friction (très utilisé à La Réunion) */}
      <a
        href="https://wa.me/262692246860?text=Bonjour%2C%20je%20souhaite%20des%20informations%20sur%20vos%20formations%20IA."
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Nous contacter sur WhatsApp"
        onClick={() => trackClick('whatsapp')}
        className="fixed bottom-5 left-5 z-50 inline-flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg transition hover:bg-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
      >
        <MessageCircle className="h-4 w-4" aria-hidden="true" /> WhatsApp
      </a>
{/* Sam, l'agent IA du site : même conversation sur toutes les pages. L'accès Admin est dans le pied de page. */}
      <SamWidget />
    </>
  );
}
