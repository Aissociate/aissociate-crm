import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { enregistrerChoix, ouvrirGestionCookies, useChoixCookies, useGestionCookiesOuverte, type Choix } from '@/lib/consentement';
import { estPagePublique, retirerPixel } from '@/lib/pixelMeta';

// Même classe pour les deux boutons : refuser doit être aussi simple et visible qu'accepter (CNIL).
const BOUTON = 'flex-1 bg-neutral-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-neutral-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500';

/**
 * Demande l'accord avant de charger le pixel Meta. S'affiche tant qu'aucun choix
 * n'est valide, puis à la demande via « Gérer les cookies » (pied de page).
 * Posé au-dessus des bulles WhatsApp et Sam pour ne pas les masquer.
 */
export default function BandeauCookies() {
  const { pathname } = useLocation();
  const choix = useChoixCookies();
  const rouvert = useGestionCookiesOuverte();
  const titre = useRef<HTMLHeadingElement>(null);

  // Rouvert depuis le pied de page : le focus vient au bandeau, puis retourne au lien.
  useEffect(() => {
    if (!rouvert) return;
    const avant = document.activeElement as HTMLElement | null;
    titre.current?.focus();
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') ouvrirGestionCookies(false); };
    window.addEventListener('keydown', touche);
    return () => {
      window.removeEventListener('keydown', touche);
      avant?.focus({ preventScroll: true });
    };
  }, [rouvert]);

  // Sur la page 404 le pixel ne se charge jamais : inutile d'y poser la question.
  if (!rouvert && (choix || !estPagePublique(pathname))) return null;

  const choisir = (c: Choix) => {
    enregistrerChoix(c);
    if (c === 'refuse') retirerPixel();
  };

  return (
    <section
      aria-labelledby="titre-cookies"
      className="fixed bottom-20 left-4 right-4 z-50 border border-neutral-200 border-t-4 border-t-orange-500 bg-white p-5 font-sans text-neutral-900 sm:left-5 sm:right-auto sm:w-[26rem]"
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id="titre-cookies" ref={titre} tabIndex={-1} className="text-base font-semibold outline-none">Cookies publicitaires</h2>
        {rouvert && (
          <button type="button" onClick={() => ouvrirGestionCookies(false)} aria-label="Fermer sans changer mon choix" className="-m-1 p-1 text-neutral-600 hover:text-neutral-900">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <p className="mt-2 text-sm leading-relaxed text-neutral-600">
        Avec votre accord, nous utilisons le pixel de Meta (Facebook, Instagram) pour mesurer et cibler nos publicités.
        Meta reçoit alors les pages du site que vous consultez. Vous pouvez changer d'avis à tout moment.{' '}
        <Link to="/confidentialite#cookies" className="font-medium text-orange-600 underline underline-offset-2">En savoir plus</Link>
      </p>
      {rouvert && choix && (
        <p className="mt-2 text-sm text-neutral-900">Votre choix actuel : {choix === 'accepte' ? 'accepté' : 'refusé'}.</p>
      )}
      <div className="mt-4 flex gap-3">
        <button type="button" onClick={() => choisir('refuse')} className={BOUTON}>Refuser</button>
        <button type="button" onClick={() => choisir('accepte')} className={BOUTON}>Accepter</button>
      </div>
    </section>
  );
}
