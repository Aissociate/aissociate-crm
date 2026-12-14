import { describe, expect, it } from 'vitest';
import {
  articles, badgesEffectifs, budgetIaMois, BUDGET_IA_STAGE, bulletin, CHOIX_STAGE, choixDepuisArticles, clePrix, connexionsSuspendues,
  demarreDecouverte, droits, enTrop, etatDecouverte, finStage, libelleTemps, missions, normaliser, STAGE_JOURS, type Responsable,
} from './contrats';

describe('badge de découverte du Stage', () => {
  const relie = '2026-11-20T08:00:00Z';
  const j = (n: number) => new Date(Date.parse(relie) + n * 86_400_000);
  const stage = { contrat: 'stage', connecteurs_max: 0, decouverte_debut: relie };

  it('un badge pendant 7 jours après le premier outil relié, aucun ensuite', () => {
    expect(badgesEffectifs(stage, j(0))).toBe(1);
    expect(badgesEffectifs(stage, j(6.9))).toBe(1);
    expect(badgesEffectifs(stage, j(7))).toBe(0);
    expect(connexionsSuspendues(stage, j(3))).toBe(false);
    expect(connexionsSuspendues(stage, j(8))).toBe(true);
  });

  it("attend le premier outil : le badge reste disponible tant que rien n'est relié", () => {
    const neuf = { contrat: 'stage', connecteurs_max: 0, decouverte_debut: null };
    expect(badgesEffectifs(neuf, j(40))).toBe(1);
    expect(connexionsSuspendues(neuf, j(40))).toBe(false);
    expect(demarreDecouverte(neuf)).toBe(true);
    expect(demarreDecouverte(stage)).toBe(false);
    expect(etatDecouverte(neuf, j(1))).toMatchObject({ fin: null, commence: false, termine: false, jours_restants: 7 });
  });

  it("s'ajoute à un badge acheté en avenant, qui reste après les 7 jours", () => {
    const avecAvenant = { ...stage, connecteurs_max: 1 };
    expect(badgesEffectifs(avecAvenant, j(1))).toBe(2);
    expect(badgesEffectifs(avecAvenant, j(30))).toBe(1);
    expect(connexionsSuspendues(avecAvenant, j(30))).toBe(false);
  });

  it('ne concerne que le Stage', () => {
    const plein = { contrat: 'plein', connecteurs_max: 6, decouverte_debut: null };
    expect(badgesEffectifs(plein, j(1))).toBe(6);
    expect(connexionsSuspendues({ contrat: 'plein', connecteurs_max: 0, decouverte_debut: relie }, j(30))).toBe(false);
    expect(badgesEffectifs({ contrat: null, connecteurs_max: null }, j(1))).toBeNull();
    expect(etatDecouverte(plein, j(1))).toBeNull();
    expect(demarreDecouverte(plein)).toBe(false);
  });

  it("état pour l'écran : jours restants puis terminé", () => {
    expect(etatDecouverte(stage, j(0.5))).toMatchObject({ jours_restants: 7, termine: false, commence: true });
    expect(etatDecouverte(stage, j(6.5))).toMatchObject({ jours_restants: 1, termine: false });
    expect(etatDecouverte(stage, j(7))).toMatchObject({ jours_restants: 0, termine: true });
  });
});

describe('Stage, médias, budget et missions (14/12/2026)', () => {
  it('Stage : 200 missions, aucun visuel ni vidéo, budget de 2 €', () => {
    const d = droits(CHOIX_STAGE);
    expect(d.missions).toBe(200);
    expect(d.quota_messages_mois).toBe(200);
    expect([d.quota_images_mois, d.quota_videos_mois]).toEqual([0, 0]);
    expect(d.budget_ia_mois_eur).toBe(BUDGET_IA_STAGE);
  });

  it('contrat payant : visuels et vidéos, budget = 30 % du prix HT avenants compris', () => {
    const plein = droits(normaliser({ contrat: 'plein' }));
    expect([plein.quota_images_mois, plein.quota_videos_mois]).toEqual([30, 5]);
    expect(plein.budget_ia_mois_eur).toBe(44.7);
    expect(budgetIaMois(normaliser({ contrat: 'partiel', heures: 1 }))).toBe(23.67); // (59 + 19,90) × 30 %
    // CDI : le budget suit le prix mensuel avant remise (le service rendu est le même).
    expect(budgetIaMois(normaliser({ contrat: 'plein', cdi: true }))).toBe(44.7);
  });

  it('le temps se lit en missions, l\'heure en repère', () => {
    expect(missions(75)).toBe(1500);
    expect(missions(151.67)).toBe(3033);
    expect(libelleTemps(75)).toBe('1\u00a0500 missions par mois (75 h de travail)');
    expect(libelleTemps(10)).toBe('200 missions par mois (10 h de travail)');
  });

  it('Stage : 30 jours', () => {
    const d = new Date('2026-12-14T10:00:00Z');
    expect(finStage(d)).toBe('2027-01-13T10:00:00.000Z');
    expect(STAGE_JOURS).toBe(30);
  });
});

describe('grille des contrats', () => {
  it('Temps plein CDD sans avenant : 149 € HT, expert et astreinte inclus', () => {
    const ch = normaliser({ contrat: 'plein', expert: true, astreinte: true });
    expect(ch.expert).toBe(false); // inclus au contrat : pas d'avenant facturé
    const b = bulletin(ch);
    expect(b.mensuel_ht).toBe(149);
    expect(b.lignes).toHaveLength(1);
    expect(droits(ch)).toMatchObject({ quota_messages_mois: 3033, connecteurs_max: 6, max_utilisateurs: 2, stockage_go: 25, expert: true, astreinte: true });
  });

  it('avenants et remise CDI lissée (2 mois offerts)', () => {
    const ch = normaliser({ contrat: 'partiel', cdi: true, heures: 2, badges: 1, expert: true });
    const b = bulletin(ch);
    expect(b.brut_ht).toBe(59 + 39.8 + 9.9 + 29.9);
    expect(b.remise_cdi_ht).toBe(23.1);
    expect(b.mensuel_ht).toBe(115.5);
    expect(b.annuel_ht).toBe(1386);
    expect(droits(ch)).toMatchObject({ heures: 115, quota_messages_mois: 2300, connecteurs_max: 4, expert: true });
  });

  it('Stage : gratuit, rien à payer chez Stripe', () => {
    expect(bulletin(CHOIX_STAGE).payant).toBe(false);
    expect(articles(CHOIX_STAGE)).toEqual([]);
    expect(droits(CHOIX_STAGE)).toMatchObject({ quota_messages_mois: 200, connecteurs_max: 0, max_utilisateurs: 1 });
  });

  it('bornes : quantités négatives ou absurdes ramenées', () => {
    expect(normaliser({ contrat: 'inconnu', heures: -3, badges: 999 })).toMatchObject({ contrat: 'stage', heures: 0, badges: 50 });
  });

  it('aller-retour Stripe : articles → choix', () => {
    const ch = normaliser({ contrat: 'equipe', cdi: true, responsables: 2, archives: 1 });
    const a = articles(ch);
    expect(a.find((x) => x.element === 'contrat_equipe')?.centimes).toBe(287000);
    const relu = choixDepuisArticles(a.map((x) => ({ lookup_key: clePrix(x.element, ch.cdi), quantite: x.quantite })));
    expect(relu).toEqual(ch);
    expect(choixDepuisArticles([{ lookup_key: 'studio_agents_v2', quantite: 2 }])).toBeNull();
    expect(choixDepuisArticles([{ lookup_key: 'studio_v3_contrat_plein_mois', quantite: 1 }])?.contrat).toBe('plein');
  });
});

describe('responsables en trop après un contrat inférieur', () => {
  const c = (id: string, role: string, jour: number, actif = true): Responsable =>
    ({ id, email: `${id}@x.re`, prenom: null, nom: null, role, actif, created_at: `2026-11-${String(jour).padStart(2, '0')}T00:00:00Z` });
  const equipe = [c('m2', 'membre', 5), c('p', 'proprietaire', 9), c('m1', 'membre', 3), c('m3', 'membre', 7)];

  it('garde le propriétaire puis les plus anciens, retire les plus récents', () => {
    expect(enTrop(equipe, 2)).toEqual(['m3', 'm2']);
    expect(enTrop(equipe, 1)).toEqual(['m3', 'm2', 'm1']);
  });
  it('rien à retirer sous la limite, comptes inactifs ignorés', () => {
    expect(enTrop(equipe, 4)).toEqual([]);
    expect(enTrop([...equipe, c('m4', 'membre', 10, false)], 4)).toEqual([]);
  });
  it('ne retire jamais le propriétaire, même avec une limite à 0', () => {
    expect(enTrop(equipe, 0)).not.toContain('p');
  });
});
