import { describe, it, expect } from 'vitest';
import { invitationVisio, lireAdresses, personnaliser, quandSession } from '../invitationVisio';

describe('envoi du lien de visio par e-mail', () => {
  it('écrit la date de la session', () => {
    expect(quandSession('2027-01-04T09:00')).toBe('le lundi 4 janvier 2027 à 09:00');
    expect(quandSession('2027-01-04T09:00', '2027-01-04T17:00')).toBe('le lundi 4 janvier 2027 de 09:00 à 17:00');
    expect(quandSession('2027-01-04T09:00', '2027-01-05T17:00')).toBe('du lundi 4 janvier 2027 à 09:00 au mardi 5 janvier 2027 à 17:00');
  });
  it('reprend le lien et le prénom', () => {
    const { corps } = invitationVisio({ titre: 'IA', debut: '2027-01-04T09:00', lien: 'https://meet.jit.si/Salle' });
    expect(personnaliser(corps, 'Léa')).toMatch(/^Bonjour Léa,\n[\s\S]*https:\/\/meet\.jit\.si\/Salle\n/);
    expect(personnaliser(corps, null)).toMatch(/^Bonjour,\n/);
  });
  it('trie les adresses saisies', () => {
    expect(lireAdresses('A@b.re; c@d.fr, a@b.re  faux')).toEqual({ valides: ['a@b.re', 'c@d.fr'], invalides: ['faux'] });
  });
});
