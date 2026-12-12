import { describe, it, expect } from 'vitest';
import { genererLienVisio, nomSalle, domaineVisio, lienVisioValide, modaliteAvecVisio } from '../visio';
import * as serveur from '../../../supabase/functions/_shared/visio';

describe('lien de visioformation Jitsi', () => {
  it('réduit le titre à un nom de salle sans accent ni espace', () => {
    expect(nomSalle('IA au quotidien — niveau 1')).toBe('IaAuQuotidienNiveau1');
    expect(nomSalle('Découvrir l\'élève & « gérer »')).toBe('DecouvrirLEleveGerer');
    expect(nomSalle('   ')).toBe('');
  });
  it('génère un lien meet.jit.si différent à chaque appel', () => {
    const a = genererLienVisio('IA au quotidien', null), b = genererLienVisio('IA au quotidien', null);
    expect(a).toMatch(/^https:\/\/meet\.jit\.si\/Aissociate-IaAuQuotidien-[a-z2-9]{12}$/);
    expect(a).not.toBe(b);
    expect(genererLienVisio('', null)).toMatch(/^https:\/\/meet\.jit\.si\/Aissociate-[a-z2-9]{12}$/);
  });
  it('accepte une instance Jitsi hébergée et écarte un domaine invalide', () => {
    expect(genererLienVisio('Test', 'https://visio.aissociate.re/')).toMatch(/^https:\/\/visio\.aissociate\.re\/Aissociate-Test-/);
    expect(domaineVisio('8x8.vc/mon-espace')).toBe('8x8.vc/mon-espace');
    expect(domaineVisio('javascript:alert(1)')).toBe('meet.jit.si');
    expect(domaineVisio('')).toBe('meet.jit.si');
  });
  it('ne laisse ouvrir que des liens http(s)', () => {
    expect(lienVisioValide(' https://meet.jit.si/Salle ')).toBe('https://meet.jit.si/Salle');
    expect(lienVisioValide('javascript:alert(1)')).toBeNull();
    expect(lienVisioValide('meet.jit.si/Salle')).toBeNull();
    expect(lienVisioValide(null)).toBeNull();
  });
  it('attend une salle pour le distanciel et le mixte seulement', () => {
    expect(['presentiel', 'distanciel', 'mixte', 'e-learning'].map(modaliteAvecVisio)).toEqual([false, true, true, false]);
  });
  it('reste aligné sur le module serveur (assistant)', () => {
    expect(serveur.nomSalle('IA au quotidien — niveau 1')).toBe(nomSalle('IA au quotidien — niveau 1'));
    expect(serveur.genererLienVisio('IA au quotidien')).toMatch(/^https:\/\/meet\.jit\.si\/Aissociate-IaAuQuotidien-[a-z2-9]{12}$/);
    expect(serveur.domaineVisio('javascript:alert(1)')).toBe(domaineVisio('javascript:alert(1)'));
    expect(serveur.lienVisioValide('javascript:alert(1)')).toBeNull();
  });
});
