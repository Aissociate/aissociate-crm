import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Module = typeof import('../consentement');
const CLE = 'aissociate_cookies';
let stock: Map<string, string>;
let m: Module;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-15T10:00:00Z'));
  stock = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stock.get(k) ?? null,
    setItem: (k: string, v: string) => { stock.set(k, v); },
    removeItem: (k: string) => { stock.delete(k); },
  });
  vi.resetModules();
  m = await import('../consentement');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('choixCookies', () => {
  it('ne vaut accord ni sans choix, ni avec une valeur illisible', () => {
    expect(m.choixCookies()).toBeNull();
    for (const v of ['oui', '{}', '"accepte"', '{"choix":"accepte"}', '{"choix":"autre","date":1}']) {
      stock.set(CLE, v);
      expect(m.choixCookies()).toBeNull();
    }
  });

  it.each(['accepte', 'refuse'] as const)('garde « %s » 6 mois, puis repose la question', (choix) => {
    m.enregistrerChoix(choix);
    vi.setSystemTime(new Date('2027-06-14T10:00:00Z'));
    expect(m.choixCookies()).toBe(choix);
    vi.setSystemTime(new Date('2027-06-16T10:00:00Z'));
    expect(m.choixCookies()).toBeNull();
  });

  it('rejette une date future, qui prolongerait le choix', () => {
    stock.set(CLE, JSON.stringify({ choix: 'accepte', date: Date.now() + 86_400_000 }));
    expect(m.choixCookies()).toBeNull();
  });

  it('un refus remplace l’accord, même si l’écriture échoue', () => {
    m.enregistrerChoix('accepte');
    vi.stubGlobal('localStorage', { ...localStorage, setItem: () => { throw new Error('quota'); } });
    m.enregistrerChoix('refuse');
    expect(m.choixCookies()).toBe('refuse');
    expect(stock.has(CLE)).toBe(false);
  });

  it('stockage bloqué : le choix vaut pour la page ouverte', () => {
    const bloque = () => { throw new Error('bloqué'); };
    vi.stubGlobal('localStorage', { getItem: bloque, setItem: bloque, removeItem: bloque });
    expect(m.choixCookies()).toBeNull();
    m.enregistrerChoix('accepte');
    expect(m.choixCookies()).toBe('accepte');
  });
});
