import { describe, expect, it } from 'vitest';
import { CADRAGE_VIDE, construireGrille, gravitesPossibles } from '../../../supabase/functions/_shared/qualiopi_referentiel';
import {
  arbitrer, bilan, dateIso, doutes, extraitPresent, lireJson, motifIrrecevable, normaliserLecture, numeros, pageDe, refusValidation, trierPieces, verdictSansIA, type PieceEvaluee,
} from '../../../supabase/functions/_shared/audit/regles';
import { cheminPreuve, controlerFichier, formatDe } from '../../../supabase/functions/_shared/audit/fichiers';

const JOUR = '2026-12-24';
const cadrage = { ...CADRAGE_VIDE, categories: ['formation' as const] };
const grille = construireGrille(cadrage);
const ligne = (n: number) => grille.find((l) => l.indicateur.numero === n)!;
const piece = (texte: string, lecture: Record<string, unknown> = {}, id = 'p1'): PieceEvaluee =>
  ({ id, nom: `${id}.pdf`, texte, lecture: normaliserLecture({ nature: 'Règlement', lisible: true, date_document: '2026-10-01', signature: 'presente', ...lecture }) });
const TEXTE = "[page 1]\nSommaire\n\n[page 2]\nLe règlement intérieur est remis à chaque stagiaire avant l'entrée en formation.";
const conforme = (extrait: string, p = 'P1') => ({ avis: 'conforme', motif: 'Démontré.', citations: [{ piece: p, extrait }] });

describe('pièces recevables', () => {
  it('écarte une pièce vierge, périmée ou illisible', () => {
    expect(motifIrrecevable(piece('x', { vierge: true }).lecture, JOUR)).toMatch(/vierge/);
    expect(motifIrrecevable(piece('x', { fin_validite: '2026-12-23' }).lecture, JOUR)).toBe('périmée depuis le 23/12/2026');
    expect(motifIrrecevable(piece('x', { fin_validite: JOUR }).lecture, JOUR)).toBeNull();
    expect(motifIrrecevable(piece('x', { lisible: false }).lecture, JOUR)).toBe('illisible');
  });
  it('n’envoie au modèle que les pièces recevables', () => {
    const t = trierPieces([piece('x', { fin_validite: '2026-01-01' }, 'a'), { ...piece('y', {}, 'b'), a_remplacer: 'vide' }, piece('z', {}, 'c')], JOUR);
    expect(t.recevables.map((p) => p.id)).toEqual(['c']);
    expect(t.alertes).toHaveLength(2);
    expect(verdictSansIA(ligne(1), [{ ...piece('y'), a_remplacer: 'vide' }], JOUR)?.avis).toBe('preuve_manquante');
  });
  it('signale les points à vérifier', () => {
    expect(doutes(piece('x', { date_document: '2020-01-01', signature: 'absente' }).lecture, JOUR)).toEqual(['datée de 2020', 'non signée']);
    expect(doutes(piece('x', { date_document: null }).lecture, JOUR)).toEqual(['non datée']);
  });
  it('ne retient que des dates et des numéros réels', () => {
    expect([dateIso('2026-02-30'), dateIso('24/12/2026'), dateIso('2026-02-28')]).toEqual([null, null, '2026-02-28']);
    expect(numeros([3, '1', 34, 0, 1.5, 3, 'x'])).toEqual([1, 3]);
  });
});

describe('avis', () => {
  it('rend « preuve manquante » sans appeler l’IA quand rien n’est recevable', () => {
    expect(verdictSansIA(ligne(1), [], JOUR)?.avis).toBe('preuve_manquante');
    expect(verdictSansIA(ligne(1), [piece('x', { vierge: true })], JOUR)?.avis).toBe('preuve_manquante');
    expect(verdictSansIA(ligne(1), [piece('x', { vierge: true }), piece('y', {}, 'p2')], JOUR)).toBeNull();
    expect(verdictSansIA(grille.find((l) => !l.applicable)!, [], JOUR)?.avis).toBe('non_applicable');
  });
  it('garde un avis conforme dont la citation existe, avec sa page', () => {
    const v = arbitrer(ligne(9), [piece(TEXTE)], conforme('le reglement interieur est remis a chaque stagiaire'), JOUR);
    expect(v.avis).toBe('conforme');
    expect(v.citations[0].page).toBe(2);
    expect(v.alertes.join()).toMatch(/hors sujet/);
  });
  it('refuse un avis conforme dont la citation est inventée, trop courte ou tirée d’une pièce écartée', () => {
    expect(arbitrer(ligne(9), [piece(TEXTE)], conforme('le livret est signé par chaque stagiaire'), JOUR).avis).toBe('preuve_manquante');
    expect(arbitrer(ligne(9), [piece(TEXTE)], conforme('Sommaire'), JOUR).avis).toBe('preuve_manquante');
    expect(arbitrer(ligne(9), [piece(TEXTE)], conforme('Le règlement intérieur est remis', 'P2'), JOUR).avis).toBe('preuve_manquante');
    const v = arbitrer(ligne(9), [piece(TEXTE, { fin_validite: '2026-01-01' }), piece('autre', {}, 'p2')], conforme('Le règlement intérieur est remis à chaque stagiaire'), JOUR);
    expect(v.avis).toBe('preuve_manquante');
  });
  it('suit la gravité du guide, pas celle du modèle', () => {
    const sansMineure = grille.find((l) => l.applicable && !gravitesPossibles(l.indicateur.numero).includes('mineure'))!;
    const avecMineure = grille.find((l) => l.applicable && gravitesPossibles(l.indicateur.numero).includes('mineure'))!;
    const rep = { avis: 'ecart_partiel', motif: 'x', citations: [] };
    expect(arbitrer(sansMineure, [piece(TEXTE)], rep, JOUR).avis).toBe('majeure');
    expect(arbitrer(avecMineure, [piece(TEXTE)], rep, JOUR).avis).toBe('mineure');
  });
  it('ne prend pas une réponse incomplète pour un avis', () => {
    expect(arbitrer(ligne(1), [piece(TEXTE)], { avis: 'super' }, JOUR).avis).toBe('preuve_manquante');
  });
  it('compare les extraits par mots entiers', () => {
    expect(extraitPresent('stagiaire avant l entree', TEXTE)).toBe(true);
    expect(extraitPresent('tagiaire avant l entree', TEXTE)).toBe(false);
    expect(pageDe('introuvable dans la pièce', TEXTE)).toBeNull();
  });
});

describe('validation humaine', () => {
  const base = { ligne: ligne(1), motif: '', avisAgent: 'conforme' as const, nbRecevables: 1 };
  it('exige une pièce recevable pour « conforme » et un motif en cas de désaccord', () => {
    expect(refusValidation({ ...base, avis: 'conforme' })).toBeNull();
    expect(refusValidation({ ...base, avis: 'conforme', nbRecevables: 0 })).toMatch(/au moins une pièce/);
    expect(refusValidation({ ...base, avis: 'majeure' })).toMatch(/Expliquez/);
    expect(refusValidation({ ...base, avis: 'autre' })).toMatch(/Choisissez/);
  });
  it('ne conclut qu’une fois tous les avis validés et à jour', () => {
    const toutes = grille.filter((l) => l.applicable).map((l) => ({ indicateur: l.indicateur.numero, avis_final: 'conforme', a_revoir: false }));
    expect(bilan(cadrage, toutes).pret).toBe(true);
    expect(bilan(cadrage, toutes.slice(1)).pret).toBeNull();
    expect(bilan(cadrage, toutes.map((e, i) => ({ ...e, a_revoir: i === 0 }))).pret).toBeNull();
    expect(bilan(cadrage, toutes.map((e, i) => ({ ...e, avis_final: i === 0 ? 'majeure' : 'conforme' }))).pret).toBe(false);
    expect(bilan(cadrage, toutes.map((e, i) => ({ ...e, avis_final: i < 5 ? 'mineure' : 'conforme' }))).pret).toBe(false);
  });
});

describe('fichiers et réponses', () => {
  const octets = (s: string) => new TextEncoder().encode(s);
  it('décide du format sur le contenu, pas sur le nom', async () => {
    expect(formatDe(octets('%PDF-1.7'), 'photo.jpg')).toBe('pdf');
    expect(formatDe(octets('<html><script>'), 'page.html')).toBeNull();
    expect(await controlerFichier(octets('MZ programme'), 'contrat.pdf')).toHaveProperty('erreur');
    expect(await controlerFichier(new Uint8Array(), 'vide.txt')).toHaveProperty('erreur');
    expect(await controlerFichier(octets('<script>'), 'liste.csv')).toMatchObject({ mime: 'text/plain' });
  });
  it('range la pièce dans le dossier de son audit, quel que soit son nom', () => {
    const c = cheminPreuve('audit', 'id', '../../autre/é à.pdf');
    expect(c.startsWith('audit/id-')).toBe(true);
    expect(c.split('/')).toHaveLength(2);
  });
  it('retrouve le JSON au milieu du texte', () => {
    expect(lireJson('<think>{"avis":"x"}</think>Voici {"note":1} puis {"avis":"conforme","motif":"a } b"}', 'avis')).toEqual({ avis: 'conforme', motif: 'a } b' });
    expect(lireJson('rien', 'avis')).toBeNull();
  });
});
