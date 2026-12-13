import { describe, it, expect } from 'vitest';
import { appartientAuDossier, repartirParticipations, resumeEmargement, texteEmargement } from '../sessionsDossier';
import type { SessionParticipant } from '../database.types';

const part = (id: string, session_id: string, dossier_id?: string | null): SessionParticipant => ({
  id, session_id, contact_id: 'c1', nom: 'Payet', prenom: 'Léa', email: null, statut: 'inscrit',
  created_at: '2026-12-01T08:00:00Z', ...(dossier_id === undefined ? {} : { dossier_id }),
});

describe('inscriptions d\'un dossier', () => {
  it('garde les inscriptions du dossier et signale celles sans dossier', () => {
    const r = repartirParticipations(
      [part('p1', 's1', 'd1')],
      [part('p1', 's1', 'd1'), part('p2', 's2', null), part('p3', 's3', 'd2')],
    );
    expect(r.duDossier.map((p) => p.id)).toEqual(['p1']);
    expect(r.aRattacher.map((p) => p.id)).toEqual(['p2']);
  });
  it('retombe sur les inscriptions du bénéficiaire tant que la colonne n\'existe pas', () => {
    const r = repartirParticipations(null, [part('p1', 's1'), part('p2', 's2')]);
    expect(r.duDossier.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(r.aRattacher).toEqual([]);
  });
});

describe('évaluations d\'un dossier', () => {
  const p = { dossierId: 'd1', contactId: 'c1', sessionIds: new Set(['s1']), seulDossierDuContact: false };
  it('suit le dossier porté par la ligne', () => {
    expect(appartientAuDossier({ dossier_id: 'd1', session_id: null, contact_id: null }, p)).toBe(true);
    expect(appartientAuDossier({ dossier_id: 'd2', session_id: 's1', contact_id: 'c1' }, p)).toBe(false);
  });
  it('sans dossier, ne garde que les sessions du dossier pour ce bénéficiaire', () => {
    expect(appartientAuDossier({ dossier_id: null, session_id: 's1', contact_id: 'c1' }, p)).toBe(true);
    expect(appartientAuDossier({ dossier_id: null, session_id: 's9', contact_id: 'c1' }, p)).toBe(false);
    expect(appartientAuDossier({ dossier_id: null, session_id: 's1', contact_id: 'c2' }, p)).toBe(false);
  });
  it('sans dossier ni session, ne garde la ligne que si le bénéficiaire n\'a qu\'un dossier', () => {
    const ligne = { dossier_id: null, session_id: null, contact_id: 'c1' };
    expect(appartientAuDossier(ligne, p)).toBe(false);
    expect(appartientAuDossier(ligne, { ...p, seulDossierDuContact: true })).toBe(true);
    expect(appartientAuDossier(ligne, { ...p, contactId: null, seulDossierDuContact: true })).toBe(false);
  });
});

describe('émargement d\'une inscription', () => {
  const creneaux = [
    { id: 'k1', session_id: 's1' }, { id: 'k2', session_id: 's1' }, { id: 'k3', session_id: 's1' },
    { id: 'k9', session_id: 's2' },
  ];
  it('compte les demi-journées de la session et les signatures du participant', () => {
    const r = resumeEmargement({ id: 'p1', session_id: 's1' }, creneaux, [
      { creneau_id: 'k1', participant_id: 'p1', statut: 'present' },
      { creneau_id: 'k2', participant_id: 'p1', statut: 'absent' },
      { creneau_id: 'k3', participant_id: 'p2', statut: 'present' }, // un autre stagiaire
      { creneau_id: 'k9', participant_id: 'p1', statut: 'present' }, // une autre session
    ]);
    expect(r).toEqual({ creneaux: 3, presents: 1, absents: 1, excuses: 0 });
    expect(texteEmargement(r)).toBe('1 demi-journée signée sur 3 · 1 absence');
  });
  it('ne dit rien tant que l\'émargement n\'est pas ouvert', () => {
    expect(texteEmargement(resumeEmargement({ id: 'p1', session_id: 's7' }, creneaux, []))).toBe('');
  });
});
