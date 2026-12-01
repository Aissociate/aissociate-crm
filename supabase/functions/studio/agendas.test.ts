import { describe, expect, it } from 'vitest';
import { agendaDeCreation, agendaNomme, consigneAgendas, normaliser, versReglage, type Reglage } from './agendas';
import type { Agenda } from './bureau';

const dispo: Agenda[] = [
  { id: 'p', nom: 'lea@x.fr', principal: true, lecture_seule: false },
  { id: 'f', nom: 'Formations', principal: false, lecture_seule: false },
  { id: 'j', nom: 'Jours fériés', principal: false, lecture_seule: true },
];
const reglage: Reglage = {
  lus: [{ id: 'p', nom: 'lea@x.fr', lecture_seule: false }, { id: 'f', nom: 'Formations', lecture_seule: false }, { id: 'j', nom: 'Jours fériés', lecture_seule: true }],
  creation: 'f',
};

describe('agendas — choix du propriétaire', () => {
  it('ne garde que les agendas du compte, dans leur ordre, avec leur nom', () => {
    expect(normaliser(dispo, ['j', 'p', 'inconnu', 'p'], null)).toEqual({
      lus: [{ id: 'p', nom: 'lea@x.fr', lecture_seule: false }, { id: 'j', nom: 'Jours fériés', lecture_seule: true }], creation: null,
    });
  });
  it('consulte toujours l\'agenda de création', () => {
    expect(normaliser(dispo, ['p'], 'f')).toMatchObject({ lus: [{ id: 'p' }, { id: 'f' }], creation: 'f' });
  });
  it('refuse une création en lecture seule, un agenda disparu, un choix vide ou trop large', () => {
    expect(normaliser(dispo, ['p'], 'j')).toEqual({ erreur: expect.stringMatching(/lecture seule/) });
    expect(normaliser(dispo, ['p'], 'disparu')).toEqual({ erreur: expect.stringMatching(/n'existe plus/) });
    expect(normaliser(dispo, [], null)).toEqual({ erreur: 'Cochez au moins un agenda.' });
    expect(normaliser(dispo, 'p', null)).toEqual({ erreur: 'Cochez au moins un agenda.' });
    const beaucoup = Array.from({ length: 11 }, (_, i): Agenda => ({ id: `a${i}`, nom: `A${i}`, principal: false, lecture_seule: false }));
    expect(normaliser(beaucoup, beaucoup.map((a) => a.id), null)).toEqual({ erreur: '10 agendas au plus.' });
  });
});

describe('agendas — réglage relu', () => {
  it('vérifie la forme et écarte une création invalide', () => {
    expect(versReglage(null)).toBeNull();
    expect(versReglage({ lus: [], creation: 'p' })).toBeNull();
    expect(versReglage({ lus: [{ id: 'p', nom: 'P' }, { nom: 'sans id' }, 'x'], creation: 'p' })).toEqual({ lus: [{ id: 'p', nom: 'P', lecture_seule: false }], creation: 'p' });
    expect(versReglage({ lus: [{ id: 'j', nom: 'J', lecture_seule: true }], creation: 'j' })?.creation).toBeNull();
    expect(versReglage({ lus: [{ id: 'p' }], creation: 'ailleurs' })).toEqual({ lus: [{ id: 'p', nom: 'p', lecture_seule: false }], creation: null });
  });
});

describe('agendas — demande de l\'agent', () => {
  it('retrouve un agenda par son nom, sans casse ni accents', () => {
    expect(agendaNomme(reglage, ' formations ')?.id).toBe('f');
    expect(agendaNomme(reglage, 'JOURS FERIES')?.id).toBe('j');
    expect(agendaNomme(reglage, 'jours')?.id).toBe('j');
    expect(agendaNomme(reglage, 'Compta')).toBeNull();
    expect(agendaNomme(reglage, '')).toBeNull();
  });
  it('ne devine pas quand le début du nom désigne plusieurs agendas', () => {
    const r: Reglage = { lus: [{ id: 'a', nom: 'Formations Nord', lecture_seule: false }, { id: 'b', nom: 'Formations Sud', lecture_seule: false }], creation: null };
    expect(agendaNomme(r, 'formations')).toBeNull();
    expect(agendaNomme(r, 'formations sud')?.id).toBe('b');
  });
  it('choisit l\'agenda de création', () => {
    expect(agendaDeCreation(null, '')).toEqual({ agenda: null });
    expect(agendaDeCreation(null, 'Formations')).toEqual({ erreur: expect.stringMatching(/Un seul agenda/) });
    expect(agendaDeCreation(reglage, undefined)).toMatchObject({ agenda: { id: 'f' } });
    expect(agendaDeCreation({ ...reglage, creation: null }, '')).toEqual({ agenda: null });
    expect(agendaDeCreation(reglage, 'lea@x.fr')).toMatchObject({ agenda: { id: 'p' } });
    expect(agendaDeCreation(reglage, 'Jours fériés')).toEqual({ erreur: expect.stringMatching(/lecture seule.*« lea@x.fr », « Formations »/) });
    expect(agendaDeCreation(reglage, 'Compta')).toEqual({ erreur: expect.stringMatching(/inconnu/) });
  });
  it('décrit les agendas dans la consigne, et rien sans réglage', () => {
    expect(consigneAgendas(null)).toBe('');
    const c = consigneAgendas(reglage);
    expect(c).toContain('« Jours fériés » (lecture seule)');
    expect(c).toContain('créé dans « Formations »');
    expect(consigneAgendas({ ...reglage, creation: null })).toContain("créé dans l'agenda principal");
  });
});
