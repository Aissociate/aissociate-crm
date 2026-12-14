import { describe, expect, it } from 'vitest';
import {
  aRelancer, courriel, descriptionAction, heuresLisibles, lignesContrats, lireReglage, moisDe,
  type EspaceStage, type RelanceFaite,
} from './relance_stage_regles';

const LE_14 = new Date('2026-12-14T03:00:00Z');
const SITE = 'https://aissociate.re';

const espace = (id: string, o: Partial<EspaceStage> = {}): EspaceStage => ({
  id, nom: `Espace ${id}`, created_at: '2026-11-01T08:00:00Z', quota: 200, demandes_mois: 20,
  derniere_demande: '2026-12-13T08:00:00Z', proprietaire: { email: `${id}@exemple.re`, prenom: 'Marie' }, ...o,
});
const faite = (workspace_id: string, motif: 'heures' | 'inactif', envoyee_le: string): RelanceFaite =>
  ({ workspace_id, motif, mois: envoyee_le.slice(0, 7), envoyee_le });
const motifs = (espaces: EspaceStage[], faites: RelanceFaite[] = [], o = {}) =>
  aRelancer(espaces, faites, LE_14, o).map((r) => `${r.espace.id}:${r.motif}`);

describe('réglage de la relance des stages', () => {
  it('est éteint et à blanc tant que rien ne dit le contraire', () => {
    expect(lireReglage(null)).toEqual({ actif: false, a_blanc: true, exclus: [] });
    expect(lireReglage({ actif: 'oui' })).toEqual({ actif: false, a_blanc: true, exclus: [] });
    expect(lireReglage({ actif: true })).toEqual({ actif: true, a_blanc: true, exclus: [] });
    expect(lireReglage({ actif: true, a_blanc: false, exclus: [' Stop@Exemple.re '] })).toEqual({ actif: true, a_blanc: false, exclus: ['stop@exemple.re'] });
  });
});

describe('espaces en stage à relancer', () => {
  it('relance pour ses heures un espace à 80 % ou plus, pas en dessous', () => {
    expect(motifs([espace('a', { demandes_mois: 159 }), espace('b', { demandes_mois: 160 }), espace('c', { demandes_mois: 230 })])).toEqual(['b:heures', 'c:heures']);
  });
  it("ne relance pas pour ses heures un espace sans limite d'heures", () => {
    expect(motifs([espace('a', { quota: null, demandes_mois: 5000 })])).toEqual([]);
  });
  it('relance un espace de 7 jours ou plus resté 7 jours sans demande', () => {
    expect(motifs([
      espace('jamais', { derniere_demande: null }),
      espace('silence', { derniere_demande: '2026-12-06T08:00:00Z' }),
      espace('actif', { derniere_demande: '2026-12-08T08:00:00Z' }),
      espace('recent', { created_at: '2026-12-10T08:00:00Z', derniere_demande: null }),
    ])).toEqual(['jamais:inactif', 'silence:inactif']);
    expect(aRelancer([espace('jamais', { derniere_demande: null })], [], LE_14)[0].jamais).toBe(true);
  });
  it('fait passer les heures avant le silence, une seule relance par espace', () => {
    expect(motifs([espace('a', { demandes_mois: 180, derniere_demande: '2026-12-02T08:00:00Z' })])).toEqual(['a:heures']);
  });
  it('ne relance qu\'une fois par motif et par mois', () => {
    const a = espace('a', { demandes_mois: 180 });
    const b = espace('b', { derniere_demande: null });
    expect(motifs([a, b], [faite('a', 'heures', '2026-12-02T03:00:00Z'), faite('b', 'inactif', '2026-12-01T03:00:00Z')])).toEqual([]);
    // Le mois précédent ne compte pas.
    expect(motifs([a, b], [faite('a', 'heures', '2026-11-20T03:00:00Z'), faite('b', 'inactif', '2026-11-20T03:00:00Z')])).toEqual(['a:heures', 'b:inactif']);
  });
  it('laisse 7 jours entre deux relances au même espace, quel que soit le motif', () => {
    const a = espace('a', { demandes_mois: 180 });
    expect(motifs([a], [faite('a', 'inactif', '2026-12-08T03:00:00Z')])).toEqual([]);
    expect(motifs([a], [faite('a', 'inactif', '2026-12-07T02:00:00Z')])).toEqual(['a:heures']);
  });
  it("arrête de relancer un espace silencieux après deux relances restées sans effet", () => {
    const a = espace('a', { derniere_demande: null, created_at: '2026-08-01T08:00:00Z' });
    expect(motifs([a], [faite('a', 'inactif', '2026-09-10T03:00:00Z')])).toEqual(['a:inactif']);
    expect(motifs([a], [faite('a', 'inactif', '2026-09-10T03:00:00Z'), faite('a', 'inactif', '2026-10-10T03:00:00Z')])).toEqual([]);
  });
  it('écarte les espaces sans propriétaire joignable, les comptes de contrôle et les adresses exclues', () => {
    const inactif = { derniere_demande: null };
    expect(motifs([
      espace('sans', { ...inactif, proprietaire: null }),
      espace('faux', { ...inactif, proprietaire: { email: 'pas-une-adresse', prenom: null } }),
      espace('test', { ...inactif, proprietaire: { email: 'parcours-1@controle.aissociate.re', prenom: null } }),
      espace('stop', { ...inactif, proprietaire: { email: 'Stop@exemple.re', prenom: null } }),
      espace('ok', inactif),
    ], [], { exclus: ['stop@exemple.re'], domainesExclus: ['controle.aissociate.re'] })).toEqual(['ok:inactif']);
  });
  it('compte le mois en UTC, comme le quota du Studio', () => {
    expect(moisDe(new Date('2026-11-30T23:30:00Z'))).toBe('2026-11');
    expect(moisDe(new Date('2026-12-01T00:10:00Z'))).toBe('2026-12');
  });
});

describe('e-mails de relance', () => {
  const heures = aRelancer([espace('a', { nom: 'Boulangerie Payet', demandes_mois: 170 })], [], LE_14)[0];
  const jamais = aRelancer([espace('b', { nom: 'Garage <Hoarau>', derniere_demande: null, proprietaire: { email: 'b@exemple.re', prenom: null } })], [], LE_14)[0];
  const silence = aRelancer([espace('c', { derniere_demande: '2026-12-01T08:00:00Z' })], [], LE_14)[0];

  it('écrit les heures lisiblement', () => {
    expect(heuresLisibles(8.5)).toBe('8 h 30');
    expect(heuresLisibles(10)).toBe('10 h');
    expect(heuresLisibles(0.05)).toBe('0 h 03');
  });
  it('rappelle les contrats payants de la grille, avec leurs prix', () => {
    expect(lignesContrats()).toEqual([
      'Temps partiel : 1\u00a0500 missions par mois (75 h de travail), 3 outils reliés — 59 € HT par mois',
      'Temps plein : 3\u00a0033 missions par mois (151,67 h de travail), 6 outils reliés — 149 € HT par mois',
      'Équipe complète : 4\u00a0033 missions par mois (201,67 h de travail), 12 outils reliés — 287 € HT par mois',
    ]);
  });
  it('heures : dit le travail fait, rappelle les contrats et propose la démo', () => {
    const m = courriel(heures, SITE);
    expect(m.objet).toBe('Vos agents arrivent au bout de leurs missions du mois');
    expect(m.texte).toContain('Bonjour Marie,');
    expect(m.texte).toContain('« Boulangerie Payet » ont déjà traité 170 missions sur les 200 de leur stage (8 h 30 de travail)');
    expect(m.texte).toContain('Temps partiel : 1\u00a0500 missions');
    expect(m.texte).toContain('https://aissociate.re/#capture');
    expect(m.texte).toContain('https://aissociate.re/studio/reglages/perimetre/contrat');
    expect(m.texte).toContain('20 minutes en visio');
    expect(m.html).toContain('href="https://aissociate.re/#capture"');
  });
  it('heures : ne dépasse jamais le total du stage dans le texte', () => {
    const plein = aRelancer([espace('a', { demandes_mois: 260 })], [], LE_14)[0];
    expect(courriel(plein, SITE).texte).toContain('déjà traité 200 missions sur les 200');
  });
  it('silence : propose la démo sans parler des contrats, et protège le HTML', () => {
    const m = courriel(jamais, SITE);
    expect(m.objet).toBe('Vos agents attendent leur première mission');
    expect(m.texte).toContain('Bonjour,');
    expect(m.texte).toContain('est prêt depuis le 1 novembre');
    expect(m.texte).toContain('https://aissociate.re/#capture');
    expect(m.texte).not.toContain('€');
    expect(m.html).toContain('Garage &lt;Hoarau&gt;');
    expect(m.html).not.toContain('<Hoarau>');
    const s = courriel(silence, SITE);
    expect(s.objet).toBe("Vos agents n'ont rien eu à faire cette semaine");
    expect(s.texte).toContain('aucune demande depuis le 1 décembre');
  });
  it('dit comment ne plus recevoir ces rappels', () => {
    for (const r of [heures, jamais, silence]) expect(courriel(r, SITE).texte).toContain('Répondez « stop »');
  });
  it("décrit l'action à faire pour le conseiller", () => {
    expect(descriptionAction(heures)).toContain('« Boulangerie Payet » : 85 % des heures du mois consommées');
    expect(descriptionAction(heures)).toContain('proposer un contrat');
    expect(descriptionAction(jamais)).toContain("aucune mission depuis la création de l'espace");
    expect(descriptionAction(silence)).toContain('aucune demande depuis 7 jours');
  });
});
