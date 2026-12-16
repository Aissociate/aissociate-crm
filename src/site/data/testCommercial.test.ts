import { describe, expect, it } from 'vitest';
import { CALC, OPEN, PROFIL, SJT, noter, rapportCandidat, type Reponses } from './testCommercial';

const meilleur = (): Reponses => ({
  identite: { prenom: 'Test', nom: 'Candidat', email: 'test@example.com' },
  profil: Object.fromEntries(PROFIL.map((p) => [p.k, p.opts.reduce((a, b) => (b.p > a.p ? b : a)).k])),
  sjt: Object.fromEntries(SJT.map((q) => [q.id, q.o.reduce((a, b) => (b.p > a.p ? b : a)).k])),
  calc: Object.fromEntries(CALC.map((c) => [c.id, String(c.a)])),
  open: Object.fromEntries(OPEN.map((o) => [o.id, ' réponse '])),
  debut: 1_000, fin: 601_000,
});

describe('rapportCandidat', () => {
  it('reprend la note et toutes les réponses', () => {
    const d = meilleur();
    const r = rapportCandidat(d);
    expect(r).toMatchObject({ global: noter(d).global, cls: 'good', ko: [], duree_ms: 600_000, passe_le: 601_000 });
    expect(r.situations).toHaveLength(SJT.length);
    expect(r.calculs.every((c) => c.ok)).toBe(true);
    expect(r.profil_declare).toHaveLength(PROFIL.length);
    expect(r.ecrites[0].reponse).toBe('réponse');
  });

  it('signale un critère bloquant même avec une bonne note', () => {
    const d = meilleur();
    const p = PROFIL.find((x) => x.opts.some((o) => o.ko))!;
    d.profil[p.k] = p.opts.find((o) => o.ko)!.k;
    const r = rapportCandidat(d);
    expect(r.cls).toBe('bad');
    expect(r.ko).toHaveLength(1);
  });
});
