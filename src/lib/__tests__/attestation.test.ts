import { describe, expect, it } from 'vitest';
import { blocageSession, etatAttestation, jourLocal } from '../../../supabase/functions/_shared/attestation';

const session = { date_debut: '2026-12-01T05:00:00Z', date_fin: '2026-12-03T13:00:00Z', statut: 'valide' };
const creneaux = ['2026-12-01', '2026-12-02', '2026-12-03'].flatMap((date) => ['matin', 'apres_midi']
  .map((demi_journee) => ({ id: `${date}-${demi_journee}`, date, demi_journee, heures: 3.5 })));
const signer = (statut: (i: number) => string | null, participant_id = 'p') => creneaux
  .flatMap((c, i) => { const s = statut(i); return s ? [{ creneau_id: c.id, participant_id, statut: s }] : []; });
const etat = (s = session, c = creneaux, sig = signer(() => 'present'), jour = '2026-12-15') => etatAttestation(s, c, sig, 'p', jour);

describe('attestation de formation', () => {
  it('session validée, terminée, tout émargé : production et envoi ouverts', () => {
    expect(etat()).toMatchObject({ blocageProduction: null, blocageEnvoi: null, heuresPresent: 21, heuresPrevues: 21, repondues: 6, total: 6, avertissements: [] });
  });

  it('attend des dates validées et la fin de la session', () => {
    expect(blocageSession({ ...session, statut: 'envisage' }, '2026-12-15')).toContain('envisagée');
    expect(blocageSession({ ...session, statut: 'non_realise' }, '2026-12-15')).toContain('non réalisée');
    expect(blocageSession(session, '2026-12-02')).toContain('03/12/2026');
    expect(blocageSession(session, '2026-12-03')).toBeNull();
    expect(blocageSession({ ...session, statut: null }, '2026-12-15')).toBeNull();
  });

  it('une demi-journée sans réponse bloque l’envoi, pas la production', () => {
    const e = etat(session, creneaux, signer((i) => (i === 3 ? null : 'present')));
    expect(e.blocageProduction).toBeNull();
    expect(e.blocageEnvoi).toBe('émargement incomplet : 02/12/2026 après-midi');
  });

  it('ne prend pas la signature d’un autre stagiaire', () => {
    expect(etat(session, creneaux, signer(() => 'present', 'autre')).blocageEnvoi).toContain('émargement incomplet');
  });

  it('une absence déclarée compte comme réponse, pas comme heures suivies', () => {
    const e = etat(session, creneaux, signer((i) => (i >= 4 ? 'excuse' : 'present')));
    expect(e).toMatchObject({ blocageEnvoi: null, heuresPresent: 14, joursPresent: ['2026-12-01', '2026-12-02'] });
  });

  it('n’atteste rien pour un stagiaire jamais présent', () => {
    const e = etat(session, creneaux, signer(() => 'absent'));
    expect(e.blocageProduction).toContain('aucune demi-journée');
    expect(e.blocageEnvoi).toBe(e.blocageProduction);
  });

  it('exige des demi-journées au premier et au dernier jour ; un jour manquant au milieu avertit', () => {
    expect(etat(session, []).blocageEnvoi).toContain("aucune demi-journée d'émargement n'est créée");
    expect(etat(session, creneaux.slice(0, 4)).blocageEnvoi).toContain('03/12/2026');
    const trou = etat(session, creneaux.filter((c) => c.date !== '2026-12-02'));
    expect(trou.blocageEnvoi).toBeNull();
    expect(trou.avertissements[0]).toContain('02/12/2026');
  });

  it('lit les jours à l’heure de La Réunion', () => {
    expect(jourLocal('2026-12-01T21:00:00Z')).toBe('2026-12-02');
    expect(jourLocal('2026-12-01')).toBe('2026-12-01');
  });
});
