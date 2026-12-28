import { describe, expect, it } from 'vitest';
import { decouperPourVoix, DetecteurParole, texteParle, volume } from '../voix';

describe('texteParle', () => {
  it('retire balisage, liens, identifiants et pictogrammes', () => {
    expect(texteParle('**Devis** envoyé ✅ : [voir](https://x.re/a) ou https://x.re/b')).toBe('Devis envoyé : voir ou le lien affiché');
    expect(texteParle('- Jean\n- Marie')).toBe('Jean\nMarie');
    expect(texteParle('Fiche 3f2504e0-4f89-11d3-9a0c-0305e82c3301 ouverte')).toBe('Fiche ouverte');
  });
});

describe('decouperPourVoix', () => {
  it('commence par un passage court, sans rien perdre', () => {
    const t = "Vous avez trois relances en retard. La première concerne Jean Martin, dont le devis expire jeudi. La deuxième est Marie Payet. Je peux préparer les trois e-mails. Voulez-vous que je m'en occupe ?";
    const p = decouperPourVoix(t);
    expect(p.length).toBeGreaterThan(1);
    expect(p[0].length).toBeLessThanOrEqual(120);
    expect(p.join(' ')).toBe(t);
  });
  it('coupe une phrase interminable sous la limite du serveur', () => {
    const p = decouperPourVoix('mot '.repeat(800));
    expect(Math.max(...p.map((x) => x.length))).toBeLessThanOrEqual(1200);
    expect(p.join(' ').split(' ')).toHaveLength(800);
  });
  it('ne lit rien quand il ne reste rien', () => expect(decouperPourVoix('✅ **')).toEqual([]));
});

/** Joue une suite de [volume, durée en ms] et relève les événements. */
function jouer(d: DetecteurParole, suite: [number, number][]) {
  const evts: string[] = [];
  let t = 0;
  for (const [v, ms] of suite) for (const fin = t + ms; t < fin; t += 50) { const e = d.mesurer(v, t); if (e) evts.push(`${e}@${t}`); }
  return evts.map((e) => e.split('@')[0]);
}

describe('DetecteurParole', () => {
  it('repère une phrase, pause de respiration comprise', () => {
    expect(jouer(new DetecteurParole(), [[0.003, 500], [0.1, 800], [0.003, 600], [0.1, 800], [0.003, 1500]])).toEqual(['debut', 'fin']);
  });
  it('ignore un claquement bref', () => {
    expect(jouer(new DetecteurParole(), [[0.003, 500], [0.3, 100], [0.003, 1500]])).toEqual([]);
  });
  it("s'adapte à un bruit de fond continu", () => {
    const d = new DetecteurParole();
    expect(jouer(d, [[0.01, 3000], [0.02, 3000]])).toEqual([]);
  });
  it("n'est pas interrompu par un écho faible pendant la réponse", () => {
    expect(jouer(new DetecteurParole({ plancher: 0.045, facteur: 5, debutMs: 300 }), [[0.03, 2000]])).toEqual([]);
  });
});

it('volume : moyenne quadratique', () => expect(volume(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5));
