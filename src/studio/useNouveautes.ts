// État « vu / pas vu » des nouveautés, partagé par le menu, « Aujourd'hui » et la page.
// Le serveur retient la dernière entrée vue (studio_users.nouveaute_vue) ; tant qu'il ne
// le sait pas (colonne absente), le navigateur s'en souvient.
import { useCallback, useMemo } from 'react';
import { appel } from './api';
import { NOUVEAUTES, nouveautesNonLues, type Nouveaute } from './nouveautes';
import { useStudio } from './StudioApp';

const cle = (id: string) => `studio.nouveaute.${id}`;
const lireIci = (id: string) => { try { return localStorage.getItem(cle(id)); } catch { return null; } };

export function useNouveautes(): { nonLues: Nouveaute[]; marquerVues: () => Promise<void> } {
  const { me, rafraichir } = useStudio();
  const serveur = me.user.nouveaute_vue;
  const vue = serveur !== undefined ? serveur : lireIci(me.user.id);
  const nonLues = useMemo(() => nouveautesNonLues(NOUVEAUTES, vue, new Date()), [vue]);
  const marquerVues = useCallback(async () => {
    const derniere = NOUVEAUTES[0]?.id;
    if (!derniere || derniere === vue) return;
    try { localStorage.setItem(cle(me.user.id), derniere); } catch { /* stockage bloqué */ }
    await appel('nouveautes_vues', { id: derniere }).catch(() => { /* sans gravité : le repli local suffit */ });
    await rafraichir();
  }, [vue, me.user.id, rafraichir]);
  return { nonLues, marquerVues };
}
