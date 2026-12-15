import { useLayoutEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { estPagePublique, pixelCharge } from '@/lib/pixelMeta';

/**
 * Empêche d'afficher un écran privé (CRM, Studio, connexion, page à jeton) tant
 * que le pixel Meta est en mémoire : arrivé du site par navigation interne, on
 * recharge la page à la même adresse. Après rechargement le pixel n'est plus là,
 * donc pas de boucle possible.
 */
export default function GardePixel({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const aRecharger = pixelCharge() && !estPagePublique(pathname);

  useLayoutEffect(() => {
    if (aRecharger) window.location.reload();
  }, [aRecharger]);

  return aRecharger ? null : <>{children}</>;
}
