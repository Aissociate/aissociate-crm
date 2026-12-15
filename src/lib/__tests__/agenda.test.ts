import { describe, expect, it } from 'vitest';
import { bornes, choixStatuts, deReunion, enReunion, jourPlus, libelleStatut, versChamp } from '../agenda';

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
