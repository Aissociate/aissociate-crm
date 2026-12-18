import { describe, expect, it } from 'vitest';
import { SECTIONS } from './evaluation';
import { depouillerQuestion, indicateurs, scoreNps, suiviApprenants } from './syntheseEvaluations';
import type { Evaluation, EvaluationLien } from './database.types';

const ev = (p: Partial<Evaluation>, valeurs: Record<string, unknown> = {}) => ({
  id: 'e1', type: 'chaud', lien_id: null, contact_id: null, session_id: null, nom: 'Ana', email: null,
  formation_intitule: 'IA', note_globale: 4, nps: 9, completed_at: '2026-12-10T08:00:00Z',
  reponses: { version: 1, champs: {}, valeurs }, ...p,
}) as unknown as Evaluation;
const li = (p: Partial<EvaluationLien>) => ({
  id: 'l1', type: 'chaud', contact_id: null, destinataire_nom: 'Ana', destinataire_email: null, session_id: null,
  formation_intitule: 'IA', date_fin_formation: '2026-12-09', source_evaluation_id: null,
  multi: false, actif: true, statut: 'envoye', sent_at: null, ...p,
}) as unknown as EvaluationLien;
const question = (type: 'chaud' | 'froid', id: string) =>
  SECTIONS[type].flatMap((s) => s.questions).find((q) => q.id === id)!;

describe('synthèse des évaluations', () => {
  it('NPS : promoteurs moins détracteurs', () => {
    expect(scoreNps([])).toBeNull();
    expect(scoreNps([10, 9, 8, 3])).toBe(25);
  });

  it('indicateurs : notes reçues en texte, taux sur les seuls questionnaires partis', () => {
    const i = indicateurs('chaud',
      [ev({ note_globale: '4.4' as never }, { niveau_avant: '2', niveau_apres: '4' }), ev({ id: 'e2', note_globale: 5 })],
      [li({ statut: 'complete' }), li({ id: 'l2' }), li({ id: 'l3', statut: 'a_envoyer' }), li({ id: 'l4', multi: true })]);
    expect(i).toMatchObject({ reponses: 2, note: 4.7, progression: 2, envoyes: 2, tauxReponse: 50 });
    expect(indicateurs('froid', [], []).tauxReponse).toBeNull();
  });

  it('dépouille échelles, choix multiples et textes', () => {
    const s = depouillerQuestion(question('chaud', 'satisfaction'), [ev({}, { satisfaction: '5' }), ev({}, { satisfaction: '4' }), ev({})]);
    expect(s.total).toBe(2);
    expect(s.moyenne).toBe(4.5);
    expect(s.repartition.map((r) => r.n)).toEqual([0, 0, 0, 1, 1]);
    const f = depouillerQuestion(question('froid', 'freins'), [ev({}, { freins: ['Manque de temps', 'Ancienne option'] }), ev({}, { freins: [] })]);
    expect(f.total).toBe(1);
    expect(f.repartition.filter((r) => r.n).map((r) => r.label)).toEqual(['Manque de temps', 'Ancienne option']);
    const t = depouillerQuestion(question('chaud', 'points_forts'), [ev({}, { points_forts: ' Top ' }), ev({}, { points_forts: ' ' })]);
    expect(t.verbatims).toEqual([{ evalId: 'e1', nom: 'Ana', texte: 'Top' }]);
  });

  it('réunit chaud et froid, même sans fiche contact ni intitulé identique', () => {
    const r = suiviApprenants(
      [ev({ lien_id: 'l1', contact_id: 'c1', email: 'ANA@x.re', session_id: 's1', formation_intitule: 'Retapé' })],
      [li({ contact_id: 'c1', session_id: 's1', statut: 'complete' }),
        li({ id: 'l2', type: 'froid', destinataire_email: 'ana@x.re', session_id: 's1', statut: 'a_envoyer' })]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ contactId: 'c1', formation: 'IA', dateFin: '2026-12-09' });
    expect(r[0].chaud.evaluation?.id).toBe('e1');
    expect(r[0].froid.lien?.id).toBe('l2');
  });

  it('sépare deux formations, ignore liens de groupe et liens clos, ne perd aucune réponse', () => {
    expect(suiviApprenants([], [li({ contact_id: 'c1', session_id: 's1' }), li({ id: 'l2', contact_id: 'c1', session_id: 's2' }),
      li({ id: 'l3', multi: true }), li({ id: 'l4', contact_id: 'c9', actif: false })])).toHaveLength(2);
    expect(suiviApprenants([ev({ contact_id: 'c1' }), ev({ id: 'e2', contact_id: 'c1' })], [])).toHaveLength(2);
  });
});
