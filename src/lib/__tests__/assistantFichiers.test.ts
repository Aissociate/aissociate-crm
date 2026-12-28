import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { appliquerAnnulation, planAnnulation } from '../../../supabase/functions/agent/annulation';
import { contexteFichiers, decrireRangement, definitionsFichiers, executerRangement, lireFichier } from '../../../supabase/functions/_shared/agent/fichiers';
import { synthetiser, MODELE_TTS_DEFAUT, MODELE_TTS_SECOURS } from '../../../supabase/functions/_shared/tts';
import { termesCles, transcrire, MODELE_STT_VOCAL } from '../../../supabase/functions/_shared/stt';
import { fauxDb, type FauxDb } from './fauxSupabase';

type Copie = { de: string; vers: string; bucket: string };
function base(tables: Parameters<typeof fauxDb>[0], contenu = '') {
  const db = fauxDb({ ai_fichiers: [{ id: 'f1', nom: 'scan.pdf', chemin: 'moi/abc.pdf', statut: 'recu', conversation_id: 'c1' }], ...tables });
  const copies: Copie[] = [], retires: string[] = [];
  const storage = { from: (bucket: string) => ({
    copy: async (de: string, vers: string, o: { destinationBucket: string }) => { copies.push({ de: `${bucket}/${de}`, vers, bucket: o.destinationBucket }); return { error: null }; },
    remove: async (l: string[]) => { retires.push(...l); return { error: null }; },
    getPublicUrl: (c: string) => ({ data: { publicUrl: `https://api/${bucket}/${c}` } }),
    download: async () => ({ data: new Blob([contenu]), error: null }),
  }) };
  return { db, copies, retires, client: Object.assign(db, { storage }) as unknown as SupabaseClient & FauxDb };
}
const RANG = { fichier_id: 'f1', titre: 'RIB', destination: 'piece_dossier', dossier_id: 'd1', libelle_piece: 'rib' };
const DOSSIER = { dossiers: [{ id: 'd1', reference: 'DOS-1' }] };

afterEach(() => vi.unstubAllGlobals());

describe('rangement', () => {
  it('range dans le coffre du contact, puis se défait', async () => {
    const { db, client, copies } = base({ contacts: [{ id: 'k1', nom: 'Payet', prenom: 'Marie' }] });
    const a = { fichier_id: 'f1', destination: 'contact', contact_id: 'k1', titre: "Pièce d'identité" };
    expect(await decrireRangement(client, a)).toContain('coffre-fort de Marie Payet');
    const r = await executerRangement(client, a);
    expect(r).toMatchObject({ ok: true, entite: 'contact_documents' });
    expect(copies[0]).toMatchObject({ de: 'assistant/moi/abc.pdf', bucket: 'coffre' });
    expect(db.tables.contact_documents[0]).toMatchObject({ contact_id: 'k1', titre: "Pièce d'identité", fichier_url: copies[0].vers });
    if (!r.ok) return;
    const p = planAnnulation('proposer_rangement_fichier', a, r, []);
    if (p.possible) await appliquerAnnulation(client, p.etapes);
    expect(db.tables.contact_documents).toHaveLength(0);
  });

  it('remplit la pièce attendue au lieu d’en créer une deuxième', async () => {
    const { db, client } = base({ ...DOSSIER, dossier_pieces: [{ id: 'p1', dossier_id: 'd1', libelle: 'RIB', statut: 'manquante', fichier_url: null, version: 1 }] });
    await executerRangement(client, RANG);
    expect(db.tables.dossier_pieces).toHaveLength(1);
    expect(db.tables.dossier_pieces[0]).toMatchObject({ statut: 'recue', version: 1 });
  });

  it('archive le fichier remplacé, et le rétablit si on défait', async () => {
    const { db, client } = base({ ...DOSSIER, dossier_pieces: [{ id: 'p1', dossier_id: 'd1', libelle: 'RIB', statut: 'validee', fichier_url: 'vieux.pdf', version: 2 }] });
    expect(await decrireRangement(client, RANG)).toContain('remplace');
    const r = await executerRangement(client, RANG);
    expect(db.tables.piece_versions[0]).toMatchObject({ piece_id: 'p1', version: 2, fichier_url: 'vieux.pdf' });
    expect(db.tables.dossier_pieces[0]).toMatchObject({ version: 3, statut: 'recue' });
    if (!r.ok) throw new Error(r.erreur);
    const p = planAnnulation('proposer_rangement_fichier', RANG, r, []);
    if (p.possible) await appliquerAnnulation(client, p.etapes);
    expect(db.tables.dossier_pieces[0]).toMatchObject({ version: 2, statut: 'validee', fichier_url: 'vieux.pdf' });
    expect(db.tables.piece_versions).toHaveLength(0);
  });

  it('refuse une cible hors périmètre sans rien copier', async () => {
    const { client, copies } = base({});
    expect(await executerRangement(client, RANG)).toMatchObject({ ok: false });
    expect(await decrireRangement(client, { ...RANG, fichier_id: 'autre' })).toHaveProperty('erreur');
    expect(copies).toHaveLength(0);
  });

  it('ne propose le recrutement qu’à la direction, et rien sans fichier', async () => {
    const dest = (dir: boolean) => { let e: unknown; definitionsFichiers((n, _d, p) => { if (n.startsWith('proposer')) e = (p.destination as { enum: string[] }).enum; }, dir); return e; };
    expect(dest(false)).not.toContain('candidat');
    expect(dest(true)).toContain('candidat');
    expect(await contexteFichiers(base({}).client, 'autre')).toBe('');
  });
});

describe('lecture', () => {
  it('enregistre la fiche et le texte, une seule fois', async () => {
    const { db, client } = base({ ai_fichiers: [{ id: 'f1', nom: 'note.txt', chemin: 'moi/n.txt', statut: 'recu' }] }, 'Relevé d’identité bancaire de la société Exemple, Saint-Denis.');
    const f = vi.fn(async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '```json\n{"nature":"RIB","texte":""}\n```' } }] }) }));
    vi.stubGlobal('fetch', f);
    expect(await lireFichier(client, 'f1', { cle: 'k' })).toEqual({ ok: true, analyse: { nature: 'RIB' } });
    expect(db.tables.ai_fichiers[0]).toMatchObject({ statut: 'lu', lecture: { nature: 'RIB' } });
    expect(db.tables.ai_fichiers[0].texte).toContain('Exemple');
    await lireFichier(client, 'f1', { cle: 'k' });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('refuse un format inconnu et garde le motif', async () => {
    const { db, client } = base({ ai_fichiers: [{ id: 'f1', nom: 'a.exe', chemin: 'moi/a.exe', statut: 'recu' }] }, 'MZ');
    expect(await lireFichier(client, 'f1', { cle: 'k' })).toMatchObject({ ok: false });
    expect(db.tables.ai_fichiers[0]).toMatchObject({ statut: 'erreur' });
  });
});

describe('voix', () => {
  const corps = (f: ReturnType<typeof vi.fn>, i: number) => JSON.parse(f.mock.calls[i][1].body);

  it('parle avec la voix française, puis passe au modèle de secours', async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response('x', { status: 500 })).mockResolvedValueOnce(new Response('son'));
    vi.stubGlobal('fetch', f);
    expect(await synthetiser({ apiKey: 'k', texte: 'Bonjour' })).toMatchObject({ ok: true, modele: MODELE_TTS_SECOURS });
    expect(corps(f, 0)).toMatchObject({ model: MODELE_TTS_DEFAUT, voice: 'fr_marie_neutral', response_format: 'mp3' });
    expect(corps(f, 1).voice).toBe('sarah');
  });

  it('donne le vocabulaire mot à mot, et s’en passe si le fournisseur le refuse', async () => {
    expect(termesCles(['Jean-Paul Hoarau'])).toEqual(expect.arrayContaining(['Qualiopi', 'Jean-Paul', 'Hoarau']));
    expect(termesCles(Array.from({ length: 300 }, (_, i) => `Nom${i}`))).toHaveLength(100);
    const f = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 400 })).mockResolvedValueOnce(new Response('{"text":"bonjour"}'));
    vi.stubGlobal('fetch', f);
    expect(await transcrire({ apiKey: 'k', audio: 'AAA', format: 'wav', mode: 'dictee', modele: MODELE_STT_VOCAL })).toMatchObject({ ok: true, texte: 'bonjour' });
    expect(corps(f, 0).keyterms).toContain('Qualiopi');
    expect(corps(f, 1).keyterms).toBeUndefined();
  });
});
