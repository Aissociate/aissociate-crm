import { describe, expect, it } from 'vitest';
import { bornes, choixStatuts, creneauDuJour, deReunion, enHeure, enReunion, estACaser, jourFerie, jourPlus, libelleStatut, repartir, versChamp, vraiConflit, type ActionACaser } from '../agenda';

describe('agenda : heures de La Réunion', () => {
  it('lit et écrit à UTC+4 quel que soit le fuseau du poste', () => {
    expect(deReunion('2026-12-16T09:00')).toBe('2026-12-16T05:00:00.000Z');
    expect(versChamp('2026-12-16T05:00:00+00:00')).toBe('2026-12-16T09:00');
    expect(versChamp(null)).toBe('');
    const d = enReunion('2026-12-15T21:30:00Z'); // 16 décembre, 1 h 30
    expect([d.getDate(), d.getHours(), d.getMinutes()]).toEqual([16, 1, 30]);
  });

  it('étend une journée entière jusqu\'à minuit, dernier jour compris', () => {
    expect(bornes('2026-12-30T09:00', '2026-12-31T17:00', true))
      .toEqual({ debut: '2026-12-29T20:00:00.000Z', fin: '2026-12-31T20:00:00.000Z' });
    expect(jourPlus('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('affiche le motif d\'un événement non réalisé', () => {
    expect(libelleStatut('non_realise', 'client_absent')).toBe('Non réalisé (Client absent)');
    expect(libelleStatut('valide')).toBe('Validé');
  });

  it('ne propose « Réalisé » qu\'une fois l\'événement commencé, et un motif pour « Non réalisé »', () => {
    const realise = (debut: string) => choixStatuts(debut, new Date('2026-12-15T10:00:00Z')).find((s) => s.v === 'realise')?.bloque;
    expect(realise('2026-12-16T05:00:00Z')).toBe('Pas encore commencé');
    expect(realise('2026-12-15T05:00:00Z')).toBeNull();
    expect(choixStatuts('2026-12-15T05:00:00Z').filter((s) => 'suite' in s).map((s) => s.v)).toEqual(['non_realise']);
  });
});

describe('agenda : grille de la journée', () => {
  const ligne = (source: 'evenement' | 'session', debut: string, fin: string, journee_entiere = false) =>
    ({ source, debut: deReunion(debut), fin: deReunion(fin), journee_entiere });

  it('replace une formation de plusieurs jours aux mêmes heures chaque jour', () => {
    const s = ligne('session', '2026-12-16T09:00', '2026-12-18T17:00');
    for (const j of ['2026-12-16', '2026-12-17', '2026-12-18']) expect(creneauDuJour(s, j)).toEqual({ debut: 540, fin: 1020 });
  });

  it('coupe un rendez-vous à minuit et reconnaît une journée entière', () => {
    const nuit = ligne('evenement', '2026-12-16T22:00', '2026-12-17T01:30');
    expect(creneauDuJour(nuit, '2026-12-16')).toEqual({ debut: 1320, fin: 1440 });
    expect(creneauDuJour(nuit, '2026-12-17')).toEqual({ debut: 0, fin: 90 });
    expect(creneauDuJour(ligne('evenement', '2026-12-15T10:00', '2026-12-18T10:00'), '2026-12-16')).toBeNull();
    expect(creneauDuJour(ligne('evenement', '2026-12-16T00:00', '2026-12-17T00:00', true), '2026-12-16')).toBeNull();
    expect(enHeure(555)).toBe('09:15');
  });

  it('met côte à côte ce qui se chevauche, et seulement cela', () => {
    const r = repartir([{ id: 'a', debut: 540, fin: 660 }, { id: 'b', debut: 600, fin: 630 }, { id: 'c', debut: 630, fin: 700 }, { id: 'd', debut: 700, fin: 720 }]);
    expect(r.map((x) => [x.id, x.rang, x.rangs])).toEqual([['a', 0, 2], ['b', 1, 2], ['c', 1, 2], ['d', 0, 1]]);
  });

  it('ne compte pas les soirées d\'une formation de plusieurs jours comme occupées', () => {
    const s = { source: 'session', debut: deReunion('2026-12-15T09:00'), fin: deReunion('2026-12-17T17:00') };
    const avec = (d: string, f: string) => vraiConflit(s, deReunion(d), deReunion(f));
    expect(avec('2026-12-16T18:30', '2026-12-16T19:30')).toBe(false);
    expect(avec('2026-12-16T16:30', '2026-12-16T17:30')).toBe(true);
    expect(avec('2026-12-16T18:00', '2026-12-17T10:00')).toBe(true);
    expect(avec('2026-12-16T00:00', '2026-12-17T00:00')).toBe(true);
    expect(vraiConflit({ ...s, source: 'evenement' }, deReunion('2026-12-16T18:30'), deReunion('2026-12-16T19:30'))).toBe(true);
  });

  it('connaît les jours fériés de La Réunion', () => {
    expect(jourFerie('2026-12-20')).toBe("Abolition de l'esclavage");
    expect(jourFerie('2026-04-06')).toBe('Lundi de Pâques');
    expect(jourFerie('2026-05-14')).toBe('Ascension');
    expect(jourFerie('2027-05-17')).toBe('Lundi de Pentecôte');
    expect(jourFerie('2026-12-16')).toBeNull();
  });

  it('ne met à caser que les actions sans heure convenue', () => {
    const a = (v: Partial<ActionACaser>) => estACaser({ type: 'appel', description: 'x', heure_action: '09:00', heure_ferme: false, ...v } as ActionACaser);
    expect(a({})).toBe(true); // 9 h par défaut : tâche du jour, pas un créneau
    expect(a({ heure_ferme: true })).toBe(false);
    expect(a({ type: 'rdv' })).toBe(false);
    expect(a({ type: 'rdv', heure_action: null })).toBe(true);
    expect(a({ type: 'rdv', heure_action: null, description: 'Session — Canva' })).toBe(false);
  });
});
