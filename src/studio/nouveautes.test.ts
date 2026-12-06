import { describe, expect, it } from 'vitest';
import { dateNouveaute, NOUVEAUTES, nouveautesNonLues, type Nouveaute } from './nouveautes';
import { BASE, SECTIONS } from './routes';

const n = (id: string, date: string): Nouveaute => ({ id, date, titre: id, texte: ['…'] });
const LISTE = [n('c', '2026-12-04'), n('b', '2026-12-02'), n('a', '2026-10-01')];
const LE_6 = new Date('2026-12-06T08:00:00Z');

describe('nouveautés du Studio', () => {
  it('a des identifiants uniques et bien formés (le serveur les enregistre)', () => {
    const ids = NOUVEAUTES.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]{1,80}$/);
  });
  it('est rangée de la plus récente à la plus ancienne, avec de vraies dates', () => {
    const dates = NOUVEAUTES.map((x) => x.date);
    for (const d of dates) expect(new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10), d).toBe(d);
    expect(dates).toEqual([...dates].sort().reverse());
  });
  it('explique chaque évolution et ne renvoie que vers des pages du Studio', () => {
    const pages = new Set(SECTIONS.flatMap((s) => [s.to, ...s.onglets.map((o) => o.chemin)]));
    for (const x of NOUVEAUTES) {
      expect(x.titre.trim().length, x.id).toBeGreaterThan(5);
      expect(x.texte.length, x.id).toBeGreaterThan(0);
      for (const p of x.texte) expect(p.trim().length, x.id).toBeGreaterThan(40);
      expect(new Set(x.texte).size, x.id).toBe(x.texte.length);
      if (x.lien) expect(pages.has(x.lien.to) || x.lien.to.startsWith(`${BASE}/equipe/`), `${x.id} → ${x.lien.to}`).toBe(true);
    }
  });
  it('ne signale que ce qui précède la dernière entrée vue', () => {
    expect(nouveautesNonLues(LISTE, 'c', LE_6)).toEqual([]);
    expect(nouveautesNonLues(LISTE, 'b', LE_6).map((x) => x.id)).toEqual(['c']);
    expect(nouveautesNonLues(LISTE, 'a', LE_6).map((x) => x.id)).toEqual(['c', 'b']);
  });
  it('sans repère (ou repère disparu), se limite aux 30 derniers jours', () => {
    expect(nouveautesNonLues(LISTE, null, LE_6).map((x) => x.id)).toEqual(['c', 'b']);
    expect(nouveautesNonLues(LISTE, undefined, LE_6).map((x) => x.id)).toEqual(['c', 'b']);
    expect(nouveautesNonLues(LISTE, 'retiree', LE_6).map((x) => x.id)).toEqual(['c', 'b']);
    expect(nouveautesNonLues(LISTE, null, new Date('2027-03-01T08:00:00Z'))).toEqual([]);
  });
  it('écrit la date en clair', () => {
    expect(dateNouveaute('2026-12-04')).toBe('4 décembre 2026');
  });
});
