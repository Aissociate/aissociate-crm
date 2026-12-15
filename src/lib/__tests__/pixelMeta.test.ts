import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import appSource from '../../App.tsx?raw';
import indexHtml from '../../../index.html?raw';
import { estPagePublique, pixelCharge, retirerPixel, suivrePagePixel, vientDUnePagePrivee } from '../pixelMeta';
import { enregistrerChoix } from '../consentement';

/** Routes déclarées dans App.tsx, séparées entre le bloc SiteFrame et le reste. */
function routes() {
  const debut = appSource.indexOf('<Route element={<SiteFrame />}>');
  const fin = appSource.indexOf('</Route>', debut);
  const chemins = (s: string) => [...s.matchAll(/path="([^"]+)"/g)].map((m) => m[1]);
  return {
    site: chemins(appSource.slice(debut, fin)).filter((p) => p !== '*'),
    prive: chemins(appSource.slice(0, debut) + appSource.slice(fin)),
  };
}
const exemple = (route: string) => route.replace(/:\w+/g, 'abc123').replace('*', 'agents/lea');

describe('estPagePublique', () => {
  it('couvre toutes les routes du site déclarées dans App.tsx', () => {
    const { site } = routes();
    expect(site.length).toBeGreaterThan(15);
    expect(site.filter((r) => !estPagePublique(exemple(r)))).toEqual([]);
  });

  it('exclut toutes les autres routes : CRM, Studio, connexion, pages à jeton', () => {
    const { prive } = routes();
    expect(prive).toEqual(expect.arrayContaining(['/login', '/calendrier', '/studio/*', '/espace/:token', '/demo/:token', '/mobile']));
    expect(prive.filter((r) => estPagePublique(exemple(r)))).toEqual([]);
  });

  it('accepte le slash final des pages prérendues', () => {
    expect(estPagePublique('/formations/')).toBe(true);
    expect(estPagePublique('/formations/ia-manager/')).toBe(true);
    expect(estPagePublique('/login/')).toBe(false);
  });

  it('refuse une adresse inconnue (jeton mal recopié)', () => {
    expect(estPagePublique('/espace/abc/def')).toBe(false);
    expect(estPagePublique('/espac/abc')).toBe(false);
  });
});

describe('vientDUnePagePrivee', () => {
  const o = 'https://aissociate.re';
  it('repère un écran privé du même site', () => {
    expect(vientDUnePagePrivee(`${o}/espace/jeton`, o)).toBe(true);
    expect(vientDUnePagePrivee(`${o}/contacts?id=1`, o)).toBe(true);
  });
  it('laisse passer le site, l’extérieur et l’accès direct', () => {
    expect(vientDUnePagePrivee(`${o}/blog/`, o)).toBe(false);
    expect(vientDUnePagePrivee('https://www.google.com/', o)).toBe(false);
    expect(vientDUnePagePrivee('', o)).toBe(false);
  });
});

describe('suivrePagePixel', () => {
  const ajouter = vi.fn();
  const recharger = vi.fn();
  let cookies: string[];
  const poserDocument = (referrer: string) => vi.stubGlobal('document', {
    referrer, createElement: () => ({}), head: { appendChild: ajouter }, set cookie(c: string) { cookies.push(c); },
  });
  beforeEach(() => {
    cookies = [];
    const stock = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => stock.get(k) ?? null,
      setItem: (k: string, v: string) => { stock.set(k, v); },
      removeItem: (k: string) => { stock.delete(k); },
    });
    vi.stubGlobal('window', { location: { origin: 'https://aissociate.re', hostname: 'www.aissociate.re', reload: recharger } });
    poserDocument('');
    enregistrerChoix('accepte');
  });
  afterEach(() => { vi.unstubAllGlobals(); ajouter.mockReset(); recharger.mockReset(); });

  it('ne charge rien sans choix du visiteur, et efface les cookies d’avant le bandeau', () => {
    localStorage.removeItem('aissociate_cookies');
    suivrePagePixel('/');
    expect(pixelCharge()).toBe(false);
    expect(ajouter).not.toHaveBeenCalled();
    for (const nom of ['_fbp', '_fbc']) expect(cookies).toContain(`${nom}=; Max-Age=0; path=/; domain=.aissociate.re`);
  });

  it('ne charge rien après un refus, sans recharger la page pour rien', () => {
    enregistrerChoix('refuse');
    retirerPixel();
    suivrePagePixel('/');
    expect(ajouter).not.toHaveBeenCalled();
    expect(recharger).not.toHaveBeenCalled();
  });

  it('retrait de l’accord : cookies effacés, page rechargée, plus aucun envoi', () => {
    suivrePagePixel('/');
    const envois = window.fbq?.queue.length;
    localStorage.setItem('lastExternalReferrer', 'empty');
    enregistrerChoix('refuse');
    retirerPixel();
    suivrePagePixel('/contact');
    expect(recharger).toHaveBeenCalledTimes(1);
    expect(cookies).toContain('_fbp=; Max-Age=0; path=/; domain=.aissociate.re');
    expect(localStorage.getItem('lastExternalReferrer')).toBeNull();
    expect(window.fbq?.queue.length).toBe(envois);
  });

  it('ne charge rien sur un écran privé', () => {
    suivrePagePixel('/calendrier');
    expect(pixelCharge()).toBe(false);
    expect(ajouter).not.toHaveBeenCalled();
  });

  it('ne charge rien en venant d’une page à jeton', () => {
    poserDocument('https://aissociate.re/espace/jeton');
    suivrePagePixel('/');
    expect(ajouter).not.toHaveBeenCalled();
  });

  it('charge une seule fois, collecte automatique coupée avant init', () => {
    suivrePagePixel('/');
    suivrePagePixel('/contact');
    expect(ajouter).toHaveBeenCalledTimes(1);
    expect(window.fbq?.disablePushState).toBe(true);
    expect(window.fbq?.allowDuplicatePageViews).toBe(true);
    expect(window.fbq?.queue).toEqual([
      ['set', 'autoConfig', false, '552188931169395'],
      ['init', '552188931169395'],
      ['track', 'PageView'],
      ['track', 'PageView'],
    ]);
  });
});

it('index.html, servi aussi au CRM, ne contient aucun appel à Meta', () => {
  expect(indexHtml).not.toMatch(/fbq\(|facebook\.(com|net)/);
});
