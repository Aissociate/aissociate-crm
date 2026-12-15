import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const inserer = vi.hoisted(() => vi.fn());
vi.mock('../supabase', () => ({ supabase: { from: () => ({ insert: inserer }) } }));

const ORIGINE = 'https://aissociate.re';
let stock: Map<string, string>;
let t: typeof import('../track');
const poserPage = (referrer: string, pathname = '/') => {
  vi.stubGlobal('document', { referrer });
  vi.stubGlobal('window', { location: { origin: ORIGINE, pathname } });
};
const envoi = (i = -1) => inserer.mock.calls.at(i)?.[0];

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-15T10:00:00Z'));
  inserer.mockReset().mockResolvedValue({ error: null });
  stock = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stock.get(k) ?? null,
    setItem: (k: string, v: string) => { stock.set(k, v); },
    removeItem: (k: string) => { stock.delete(k); },
  });
  vi.stubGlobal('navigator', {});
  poserPage('');
  vi.resetModules();
  t = await import('../track');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('identifiant visiteur', () => {
  it('garde le même 13 mois après sa création, sans prolongation par les visites', async () => {
    await t.trackPageView('/');
    const { visitor_id: premier } = envoi();
    vi.setSystemTime(new Date('2028-01-14T10:00:00Z'));
    await t.trackPageView('/blog');
    expect(envoi().visitor_id).toBe(premier);
    vi.setSystemTime(new Date('2028-01-16T10:00:00Z'));
    await t.trackPageView('/contact');
    expect(envoi().visitor_id).not.toBe(premier);
  });

  it('remplace un ancien identifiant sans date', async () => {
    const ancien = '3f1c2b7e-0000-4000-8000-000000000000';
    stock.set('aiv', ancien);
    await t.trackPageView('/');
    expect(envoi().visitor_id).not.toBe(ancien);
    expect(JSON.parse(stock.get('aiv')!)).toEqual({ id: envoi().visitor_id, date: Date.now() });
  });
});

describe('opposition', () => {
  it('efface l’identifiant et coupe vues et clics, jusqu’à réactivation', async () => {
    await t.trackPageView('/');
    t.refuserMesure(true);
    expect([...stock.keys()]).toEqual(['aiv_non']);
    await t.trackPageView('/blog');
    await t.trackClick('tel');
    expect(inserer).toHaveBeenCalledTimes(1);
    expect([...stock.keys()]).toEqual(['aiv_non']);

    t.refuserMesure(false);
    await t.trackPageView('/blog');
    expect(inserer).toHaveBeenCalledTimes(2);
  });

  it('vaut pour la page ouverte si le stockage est bloqué', async () => {
    const bloque = () => { throw new Error('bloqué'); };
    vi.stubGlobal('localStorage', { getItem: bloque, setItem: bloque, removeItem: bloque });
    t.refuserMesure(true);
    await t.trackPageView('/');
    expect(inserer).not.toHaveBeenCalled();
  });
});

describe('aucun jeton enregistré', () => {
  it('ne garde que l’origine d’une page privée du site', async () => {
    poserPage(`${ORIGINE}/espace/jeton-secret?x=1`);
    await t.trackPageView('/');
    expect(envoi().referrer).toBe(ORIGINE);
  });

  it('garde la provenance publique ou extérieure', () => {
    expect(t.provenance(`${ORIGINE}/blog/`, ORIGINE)).toBe(`${ORIGINE}/blog/`);
    expect(t.provenance('https://www.google.com/', ORIGINE)).toBe('https://www.google.com/');
    expect(t.provenance('', ORIGINE)).toBeNull();
  });

  it('n’enregistre pas l’adresse d’une page introuvable', async () => {
    poserPage('', '/espac/jeton-secret');
    await t.trackPageView('/espac/jeton-secret');
    await t.trackClick('whatsapp');
    expect(JSON.stringify(inserer.mock.calls)).not.toContain('jeton-secret');
  });
});
