import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { appliquerAnnulation, instantane, planAnnulation } from '../../../supabase/functions/agent/annulation';
import { decrireMetier, enregistrerVisioContact, executerMetier, lireMetier, type CtxMetier } from '../../../supabase/functions/_shared/agent/outils_metier';
import { decrirePiecesJointes, listerPiecesJointes } from '../../../supabase/functions/_shared/agent/pieces_jointes';
import { MODELE_STT_DEFAUT, MODELE_STT_SECOURS, transcrire } from '../../../supabase/functions/_shared/stt';
import { fauxDb, type FauxDb } from './fauxSupabase';

const client = (db: FauxDb) => db as unknown as SupabaseClient;
const ctx = (db: FauxDb, extra: Partial<CtxMetier> = {}): CtxMetier => ({
  db: client(db), user: { id: 'moi' }, isDirection: true, finances: true, droits: {}, ...extra,
});
const exec = (db: FauxDb) => ({ db: client(db), authHeader: 'Bearer x', supabaseUrl: 'http://local', origin: 'http://crm' });

describe('planAnnulation', () => {
  it('refuse les envois, qui ne se rappellent pas', () => {
    const p = planAnnulation('proposer_envoi_email', {}, { entite: 'emails', entite_id: 'e1' }, []);
    expect(p.possible).toBe(false);
  });

  it('supprime le devis puis le dossier ouvert pour lui', () => {
    const p = planAnnulation('proposer_creation_devis', {}, {
      entite: 'devis', entite_id: 'd1', resultat: { dossier_id: 'dos1', dossier_cree: true },
    }, []);
    expect(p).toEqual({ possible: true, etapes: [
      { op: 'delete', table: 'devis', id: 'd1' },
      { op: 'delete', table: 'dossiers', id: 'dos1' },
    ] });
  });

  it('garde le dossier quand il existait déjà', () => {
    const p = planAnnulation('proposer_creation_devis', {}, {
      entite: 'devis', entite_id: 'd1', resultat: { dossier_id: 'dos1', dossier_cree: false },
    }, []);
    expect(p).toEqual({ possible: true, etapes: [{ op: 'delete', table: 'devis', id: 'd1' }] });
  });

  it("ne défait rien quand le dossier était réutilisé ou l'inscription déjà faite", () => {
    expect(planAnnulation('proposer_creation_dossier', {}, { entite: 'dossiers', entite_id: 'x', resultat: { existait_deja: true } }, []).possible).toBe(false);
    expect(planAnnulation('proposer_inscription_session', {}, { entite: 'session_participants', entite_id: 'x', resultat: { deja_inscrit: true } }, []).possible).toBe(false);
  });

  it("rétablit l'entreprise du contact AVANT de supprimer la nouvelle", () => {
    const avant = [{ op: 'update' as const, table: 'contacts', id: 'c1', valeurs: { entreprise_id: null } }];
    const p = planAnnulation('proposer_creation_entreprise', { contact_id: 'c1' }, { entite: 'entreprises', entite_id: 'e1' }, avant);
    expect(p.possible && p.etapes.map((e) => e.op)).toEqual(['update', 'delete']);
  });
});

describe('instantane', () => {
  it('ne relit que les champs que la mise à jour va écraser', async () => {
    const db = fauxDb({ contacts: [{ id: 'c1', telephone: '0692', ville: 'Saint-Denis', email: 'a@b.re' }] });
    const etapes = await instantane(client(db), 'proposer_maj_contact', { contact_id: 'c1', ville: 'Le Port' });
    expect(etapes).toHaveLength(1);
    expect(etapes[0]).toMatchObject({ op: 'update', table: 'contacts', id: 'c1' });
  });
});

describe('appliquerAnnulation', () => {
  it('refuse de supprimer une fiche déjà utilisée ailleurs', async () => {
    const db = fauxDb({ contacts: [{ id: 'c1' }], devis: [{ id: 'd1', contact_id: 'c1' }] });
    const r = await appliquerAnnulation(client(db), [{ op: 'delete', table: 'contacts', id: 'c1' }]);
    expect(r.ok).toBe(false);
    expect(db.tables.contacts).toHaveLength(1);
  });

  it('restaure puis supprime, dans l’ordre', async () => {
    const db = fauxDb({ contacts: [{ id: 'c1', entreprise_id: 'e1' }], entreprises: [{ id: 'e1' }] });
    const r = await appliquerAnnulation(client(db), [
      { op: 'update', table: 'contacts', id: 'c1', valeurs: { entreprise_id: null } },
      { op: 'delete', table: 'entreprises', id: 'e1' },
    ]);
    expect(r.ok).toBe(true);
    expect(db.tables.contacts[0].entreprise_id).toBeNull();
    expect(db.tables.entreprises).toHaveLength(0);
  });
});

describe('outils métier', () => {
  it('décrit un devis avec son total HT', async () => {
    const db = fauxDb({ contacts: [{ id: 'c1', nom: 'Martin', prenom: 'Cyril' }] });
    const d = await decrireMetier(ctx(db), 'proposer_creation_devis', {
      contact_id: 'c1', objet: 'Formation IA',
      lignes: [{ designation: 'Formation', quantite: 3, unite: 'jour', prix_unitaire_ht: 700 }],
    });
    expect(typeof d === 'string' && d).toContain('Cyril Martin');
    expect(typeof d === 'string' && d).toMatch(/2\s?100,00\s?€ HT/);
  });

  it("refuse un contact hors périmètre (introuvable avec la RLS de l'utilisateur)", async () => {
    const d = await decrireMetier(ctx(fauxDb()), 'proposer_maj_contact', { contact_id: 'inconnu', ville: 'X' });
    expect(d).toEqual({ erreur: expect.stringContaining('introuvable') });
  });

  it('exige au moins une demi-journée valide pour l’émargement', async () => {
    const db = fauxDb({ sessions_formation: [{ id: 's1', titre: 'IA' }] });
    const d = await decrireMetier(ctx(db), 'proposer_envoi_emargement', { session_id: 's1', date: '2026-11-02', demi_journees: ['soir'] });
    expect(d).toEqual({ erreur: expect.stringContaining('demi-journée') });
  });

  it("n'écrit sur le contact que les champs autorisés", async () => {
    const db = fauxDb({ contacts: [{ id: 'c1', nom: 'Martin', owner_id: 'quelqu-un' }] });
    const r = await executerMetier(exec(db), 'proposer_maj_contact', { contact_id: 'c1', ville: 'Le Port', owner_id: 'moi' });
    expect(r?.ok).toBe(true);
    expect(db.tables.contacts[0]).toMatchObject({ ville: 'Le Port', owner_id: 'quelqu-un' });
  });

  it("n'inscrit pas deux fois le même contact (même e-mail)", async () => {
    const db = fauxDb({
      contacts: [{ id: 'c1', nom: 'Martin', prenom: 'Cyril', email: 'Cyril@Exemple.re' }],
      session_participants: [{ id: 'p1', session_id: 's1', contact_id: null, email: 'cyril@exemple.re' }],
    });
    const r = await executerMetier(exec(db), 'proposer_inscription_session', { session_id: 's1', contact_id: 'c1' });
    expect(r).toMatchObject({ ok: true, entite_id: 'p1', resultat: { deja_inscrit: true } });
    expect(db.tables.session_participants).toHaveLength(1);
  });

  it('crée le devis et ses lignes sans ouvrir de dossier', async () => {
    const db = fauxDb({ contacts: [{ id: 'c1', nom: 'Martin', prenom: 'Cyril', entreprise_id: null }] });
    const r = await executerMetier(exec(db), 'proposer_creation_devis', {
      contact_id: 'c1', objet: 'Formation IA',
      lignes: [{ designation: 'Formation', quantite: 2, prix_unitaire_ht: 500 }, { designation: 'Support', quantite: 1, prix_unitaire_ht: 100 }],
    });
    expect(r).toMatchObject({ ok: true, entite: 'devis', resultat: { dossier_id: null } });
    expect(db.tables.dossiers ?? []).toHaveLength(0);
    expect(db.tables.devis[0]).toMatchObject({ statut: 'brouillon', total_ht: 1100, tva_exoneree: true, contact_id: 'c1' });
    expect(db.tables.devis_lignes).toHaveLength(2);
  });

  it('rattache le devis au dossier existant du contact', async () => {
    const db = fauxDb({ contacts: [{ id: 'c1', nom: 'Martin', prenom: 'Cyril' }], dossiers: [{ id: 'dos1', contact_id: 'c1', formation_id: 'f1' }] });
    await executerMetier(exec(db), 'proposer_creation_devis', { contact_id: 'c1', objet: 'Formation IA', lignes: [{ designation: 'Formation', prix_unitaire_ht: 500 }] });
    expect(db.tables.devis[0]).toMatchObject({ dossier_id: 'dos1' });
    expect(db.tables.dossiers).toHaveLength(1);
  });

  describe('convocations', () => {
    const tables = {
      sessions_formation: [{ id: 's1', titre: 'IA au quotidien', date_debut: '2026-12-15T09:00:00' }],
      session_participants: [
        { id: 'p1', session_id: 's1', contact_id: 'c1', nom: 'Martin', prenom: 'Cyril' },
        { id: 'p2', session_id: 's1', contact_id: 'c2', nom: 'Hoarau', prenom: 'Marie' },
      ],
      qualiopi_dossier_docs: [
        { id: 'l1', session_id: 's1', participant_id: 'p1', type_doc: 'convocation' },
        { id: 'l2', session_id: 's1', participant_id: 'p2', type_doc: 'convocation' },
        { id: 'l3', session_id: 's1', participant_id: 'p1', type_doc: 'attestation_fin' },
      ],
    };
    const fonctions = () => {
      const appels: { url: string; corps: Record<string, unknown> }[] = [];
      globalThis.fetch = (async (url: string, init: { body: string }) => {
        const corps = JSON.parse(init.body);
        appels.push({ url, corps });
        return { ok: true, status: 200, json: async () => ({ ok: true, path: `s1/convocation-${corps.docId}.pdf`, bucket: 'qualiopi' }) } as Response;
      }) as unknown as typeof fetch;
      return appels;
    };

    it('annonce les stagiaires convoqués', async () => {
      const d = await decrireMetier(ctx(fauxDb(tables)), 'proposer_generation_document', { type: 'convocation', session_id: 's1' });
      expect(d).toContain('les 2 convocations');
      expect(d).toContain('Cyril Martin');
      expect(d).toContain('IA au quotidien');
    });

    it('refuse une session sans stagiaire ou un contact non inscrit', async () => {
      const vide = fauxDb({ sessions_formation: tables.sessions_formation });
      expect(await decrireMetier(ctx(vide), 'proposer_generation_document', { type: 'convocation', session_id: 's1' }))
        .toEqual({ erreur: expect.stringContaining('Aucun stagiaire') });
      expect(await decrireMetier(ctx(fauxDb(tables)), 'proposer_generation_document', { type: 'convocation', session_id: 's1', contact_id: 'c9' }))
        .toEqual({ erreur: expect.stringContaining("n'est pas inscrit") });
      expect(await decrireMetier(ctx(fauxDb(tables)), 'proposer_generation_document', { type: 'convocation' }))
        .toEqual({ erreur: expect.stringContaining('introuvable') });
    });

    it('produit une convocation par stagiaire, après avoir préparé le dossier Qualiopi', async () => {
      const appels = fonctions();
      const db = fauxDb(tables);
      const r = await executerMetier(exec(db), 'proposer_generation_document', { type: 'convocation', session_id: 's1' });
      expect(db.appelsRpc).toEqual([{ nom: 'qualiopi_prepare_session', args: { p_session: 's1' } }]);
      expect(appels.map((a) => a.url)).toEqual(['http://local/functions/v1/qualiopi-doc', 'http://local/functions/v1/qualiopi-doc']);
      expect(appels.map((a) => a.corps.docId).sort()).toEqual(['l1', 'l2']);
      expect(r).toMatchObject({ ok: true, entite: 'sessions_formation', entite_id: 's1' });
      expect((r as { resultat: { convocations: unknown[] } }).resultat.convocations).toHaveLength(2);
    });

    it('réunit plusieurs stagiaires sur une seule convocation quand on le demande', async () => {
      const appels = fonctions();
      const args = { type: 'convocation', session_id: 's1', groupee: true, contact_ids: ['c1', 'c2'] };
      expect(await decrireMetier(ctx(fauxDb(tables)), 'proposer_generation_document', args)).toContain('une convocation commune à 2 stagiaires');
      const r = await executerMetier(exec(fauxDb(tables)), 'proposer_generation_document', args);
      expect(appels).toHaveLength(1);
      expect((appels[0].corps.docIds as string[]).sort()).toEqual(['l1', 'l2']);
      expect(r).toMatchObject({ ok: true, resultat: { convocation_commune: { stagiaires: ['Cyril Martin', 'Marie Hoarau'] } } });
    });

    it('se limite au stagiaire demandé', async () => {
      const appels = fonctions();
      const r = await executerMetier(exec(fauxDb(tables)), 'proposer_generation_document', { type: 'convocation', session_id: 's1', contact_id: 'c2' });
      expect(appels.map((a) => a.corps.docId)).toEqual(['l2']);
      expect(r).toMatchObject({ ok: true, resultat: { convocations: [{ stagiaire: 'Marie Hoarau', fichier: 's1/convocation-l2.pdf' }] } });
    });
  });

  describe('attestation de formation', () => {
    const tables = () => ({
      sessions_formation: [{ id: 's1', titre: 'IA au quotidien', date_debut: '2026-01-12T05:00:00Z', date_fin: '2026-01-12T13:00:00Z', statut: 'valide' }],
      session_participants: [
        { id: 'p1', session_id: 's1', contact_id: 'c1', nom: 'Martin', prenom: 'Cyril', email: 'cyril@exemple.re' },
        { id: 'p2', session_id: 's1', contact_id: 'c2', nom: 'Hoarau', prenom: 'Marie', email: 'marie@exemple.re' },
      ],
      emargement_creneaux: [
        { id: 'm', session_id: 's1', date: '2026-01-12', demi_journee: 'matin', heures: 3.5 },
        { id: 'a', session_id: 's1', date: '2026-01-12', demi_journee: 'apres_midi', heures: 3.5 },
      ],
      emargement_signatures: [
        { id: 'x1', creneau_id: 'm', participant_id: 'p1', statut: 'present' },
        { id: 'x2', creneau_id: 'a', participant_id: 'p1', statut: 'present' },
        { id: 'x3', creneau_id: 'm', participant_id: 'p2', statut: 'present' },
      ],
      qualiopi_dossier_docs: [
        { id: 'l1', session_id: 's1', participant_id: 'p1', type_doc: 'attestation_fin', libelle: 'Attestation', fichier_url: 's1/a.pdf', bucket: 'qualiopi' },
        { id: 'l2', session_id: 's1', participant_id: 'p2', type_doc: 'attestation_fin' },
      ],
    });
    const OUTIL = 'proposer_envoi_attestation';

    it("n'accepte l'envoi que pour un émargement complet, et dit ce qui manque", async () => {
      const db = fauxDb(tables());
      expect(await decrireMetier(ctx(db), OUTIL, { session_id: 's1', participant_ids: ['p1'] })).toContain('Cyril Martin <cyril@exemple.re>');
      expect(await decrireMetier(ctx(db), OUTIL, { session_id: 's1', participant_ids: ['p1', 'p2'] }))
        .toEqual({ erreur: expect.stringMatching(/Marie Hoarau \(émargement incomplet : 12\/01\/2026 après-midi\)/) });
      expect(await decrireMetier(ctx(db), OUTIL, { session_id: 's1', participant_ids: [] })).toEqual({ erreur: expect.stringContaining('participant_ids') });
      expect(await decrireMetier(ctx(db), OUTIL, { session_id: 's1', participant_ids: ['c1'] })).toEqual({ erreur: expect.stringContaining('inconnu') });
    });

    it('signale une attestation déjà envoyée et un stagiaire sans e-mail', async () => {
      const t = tables();
      Object.assign(t.qualiopi_dossier_docs[0], { statut: 'envoye' });
      expect(await decrireMetier(ctx(fauxDb(t)), OUTIL, { session_id: 's1', participant_ids: ['p1'] })).toContain('déjà envoyée');
      Object.assign(t.session_participants[0], { email: null });
      expect(await decrireMetier(ctx(fauxDb(t)), OUTIL, { session_id: 's1', participant_ids: ['p1'] })).toEqual({ erreur: expect.stringContaining("pas d'adresse e-mail") });
    });

    it('refuse une session seulement envisagée, pour produire comme pour envoyer', async () => {
      const t = tables();
      t.sessions_formation[0].statut = 'envisage';
      expect(await decrireMetier(ctx(fauxDb(t)), OUTIL, { session_id: 's1', participant_ids: ['p1'] })).toEqual({ erreur: expect.stringContaining('envisagée') });
      expect(await decrireMetier(ctx(fauxDb(t)), 'proposer_generation_document', { type: 'attestation_formation', session_id: 's1' }))
        .toEqual({ erreur: expect.stringContaining('envisagée') });
    });

    it('envoie un stagiaire par appel, et rapporte les échecs sans cacher les envois', async () => {
      const appels: { url: string; corps: Record<string, unknown> }[] = [];
      globalThis.fetch = (async (url: string, init: { body: string }) => {
        const corps = JSON.parse(init.body);
        appels.push({ url, corps });
        const ok = corps.participant_id === 'p1';
        return { ok, status: ok ? 200 : 409, json: async () => (ok ? { ok: true, envoye_a: 'cyril@exemple.re' } : { error: 'émargement incomplet' }) } as Response;
      }) as unknown as typeof fetch;
      const r = await executerMetier(exec(fauxDb(tables())), OUTIL, { session_id: 's1', participant_ids: ['p1', 'p2'] });
      expect(appels.map((a) => a.url)).toEqual(Array(2).fill('http://local/functions/v1/attestation-formation'));
      expect(appels[0].corps).toMatchObject({ session_id: 's1', participant_id: 'p1', origine: 'ia_assistant' });
      expect(r).toMatchObject({ ok: true, resultat: { envoyes: ['cyril@exemple.re'], echecs: [expect.stringContaining('émargement incomplet')] } });
      expect(planAnnulation(OUTIL, {}, { entite: 'sessions_formation', entite_id: 's1' }, []).possible).toBe(false);
    });

    it('produit les attestations demandées sans les envoyer', async () => {
      const urls: string[] = [];
      globalThis.fetch = (async (url: string) => {
        urls.push(url);
        return { ok: true, status: 200, json: async () => ({ ok: true, path: 's1/a.pdf' }) } as Response;
      }) as unknown as typeof fetch;
      const args = { type: 'attestation_formation', session_id: 's1', contact_ids: ['c1'] };
      expect(await decrireMetier(ctx(fauxDb(tables())), 'proposer_generation_document', args)).toContain('Cyril Martin');
      const r = await executerMetier(exec(fauxDb(tables())), 'proposer_generation_document', args);
      expect(urls).toEqual(['http://local/functions/v1/qualiopi-doc']);
      expect(r).toMatchObject({ ok: true, resultat: { attestations: [{ participant_id: 'p1' }] } });
    });

    it("ne se joint jamais à un e-mail libre, même avec un fichier", async () => {
      const db = client(fauxDb(tables()));
      expect(await listerPiecesJointes(db, { contact_id: 'c1' })).toEqual([]);
      expect((await decrirePiecesJointes(db, ['qualiopi:l1'])).rejetees).toEqual(['qualiopi:l1']);
    });

    it("dit dans la fiche de session qui peut la recevoir", async () => {
      const f = await lireMetier(ctx(fauxDb(tables())), 'fiche_session', { session_id: 's1' }) as { participants: { id: string; attestation: unknown }[] };
      expect(f.participants.find((p) => p.id === 'p1')?.attestation).toMatchObject({ envoi_possible: true, heures_presence: 7 });
      expect(f.participants.find((p) => p.id === 'p2')?.attestation).toMatchObject({ envoi_possible: false, emargement: '1/2 demi-journées' });
    });
  });

  describe('pièces jointes du dossier Qualiopi', () => {
    const tables = {
      session_participants: [
        { id: 'p1', session_id: 's1', contact_id: 'c1' },
        { id: 'p2', session_id: 's1', contact_id: 'c2' },
      ],
      qualiopi_dossier_docs: [
        { id: 'l1', session_id: 's1', participant_id: 'p1', type_doc: 'convocation', libelle: 'Convocation', bucket: 'qualiopi', fichier_url: 's1/convocation-l1.pdf', session_participants: { prenom: 'Cyril', nom: 'Martin' }, sessions_formation: { titre: 'IA' } },
        { id: 'l2', session_id: 's1', participant_id: 'p2', type_doc: 'convocation', libelle: 'Convocation', bucket: 'qualiopi', fichier_url: 's1/convocation-l2.pdf', session_participants: { prenom: 'Marie', nom: 'Hoarau' } },
        { id: 'l3', session_id: 's1', participant_id: null, type_doc: 'livret_accueil', libelle: "Livret d'accueil apprenant", bucket: 'qualiopi', fichier_url: 's1/livret_accueil-l3.pdf' },
        { id: 'l4', session_id: 's1', participant_id: null, type_doc: 'convention', libelle: 'Convention de formation', bucket: 'plans', fichier_url: 'x/convention.pdf' },
        { id: 'l5', session_id: 's1', participant_id: 'p1', type_doc: 'attestation_fin', libelle: 'Attestation de fin de formation', bucket: 'qualiopi', fichier_url: null },
      ],
    };

    it('liste la convocation du stagiaire et les pièces communes, pas celles des autres', async () => {
      const pieces = await listerPiecesJointes(client(fauxDb(tables)), { contact_id: 'c1' });
      expect(pieces.map((p) => p.cle)).toEqual(['qualiopi:l1', 'qualiopi:l3']);
      expect(pieces[0]).toMatchObject({ nom: 'Convocation - Cyril MARTIN.pdf', origine: 'Dossier Qualiopi · session IA' });
      expect(await listerPiecesJointes(client(fauxDb(tables)), { contact_id: 'c1', recherche: 'convocation' })).toHaveLength(1);
    });

    it('accepte la clé dans un email et refuse une pièce sans fichier', async () => {
      const r = await decrirePiecesJointes(client(fauxDb(tables)), ['qualiopi:l1', 'qualiopi:l5']);
      expect(r.pieces.map((p) => p.cle)).toEqual(['qualiopi:l1']);
      expect(r.rejetees).toEqual(['qualiopi:l5']);
    });

    it('nomme sans stagiaire une convocation commune', async () => {
      const db = fauxDb({ ...tables, qualiopi_dossier_docs: [{ ...tables.qualiopi_dossier_docs[0], fichier_url: 's1/convocation-groupe-l1.pdf' }] });
      expect((await listerPiecesJointes(client(db), { contact_id: 'c1' }))[0].nom).toBe('Convocation.pdf');
    });
  });

  describe('lien de visio', () => {
    const tables = () => ({
      contacts: [
        { id: 'c1', nom: 'Martin', prenom: 'Cyril', lien_visio: 'https://meet.jit.si/Aissociate-CyrilMartin-abc' },
        { id: 'c2', nom: 'Hoarau', prenom: 'Marie', lien_visio: null },
      ],
      sessions_formation: [{ id: 's1', titre: 'IA au quotidien', lien_visio: null }],
    });
    type Lien = { lien_visio: string; enregistre: boolean; consigne?: string };

    it('rend la salle déjà enregistrée du contact', async () => {
      const r = await lireMetier(ctx(fauxDb(tables())), 'lien_visio', { contact_id: 'c1' }) as Lien;
      expect(r).toMatchObject({ lien_visio: 'https://meet.jit.si/Aissociate-CyrilMartin-abc', enregistre: true });
    });

    it("crée un lien sans rien écrire quand le contact ou la session n'en a pas", async () => {
      const db = fauxDb(tables());
      const contact = await lireMetier(ctx(db), 'lien_visio', { contact_id: 'c2' }) as Lien;
      expect(contact.lien_visio).toMatch(/^https:\/\/meet\.jit\.si\/Aissociate-MarieHoarau-/);
      expect(contact).toMatchObject({ enregistre: false, consigne: expect.stringContaining('proposer_envoi_email') });
      const session = await lireMetier(ctx(db), 'lien_visio', { session_id: 's1' }) as Lien;
      expect(session).toMatchObject({ enregistre: false, consigne: expect.stringContaining('proposer_lien_visio_session') });
      expect(db.tables.contacts[1].lien_visio).toBeNull();
      expect(db.tables.sessions_formation[0].lien_visio).toBeNull();
      expect(db.journal.filter((j) => j.op !== 'select')).toEqual([]);
    });

    it('crée une salle ponctuelle à partir du titre, et refuse une fiche hors périmètre', async () => {
      const r = await lireMetier(ctx(fauxDb()), 'lien_visio', { titre: 'Démo Studio IA' }) as Lien;
      expect(r.lien_visio).toMatch(/^https:\/\/meet\.jit\.si\/Aissociate-DemoStudioIa-/);
      expect(await lireMetier(ctx(fauxDb()), 'lien_visio', { contact_id: 'inconnu' })).toEqual({ erreur: expect.stringContaining('introuvable') });
    });

    it('enregistre le lien sur la session, et se défait', async () => {
      const db = fauxDb(tables());
      const args = { session_id: 's1', lien_visio: 'https://meet.jit.si/Aissociate-IA-xyz' };
      expect(await decrireMetier(ctx(db), 'proposer_lien_visio_session', args)).toContain('Enregistrer le lien de visioformation');
      expect(await decrireMetier(ctx(db), 'proposer_lien_visio_session', { session_id: 's1', lien_visio: 'javascript:alert(1)' }))
        .toEqual({ erreur: expect.stringContaining('invalide') });
      // Copie : le faux client rend la ligne elle-même, modifiée ensuite par l'exécution.
      const avant = structuredClone(await instantane(client(db), 'proposer_lien_visio_session', args));
      const r = await executerMetier(exec(db), 'proposer_lien_visio_session', args);
      expect(r).toMatchObject({ ok: true, entite: 'sessions_formation', entite_id: 's1', resultat: { lien_visio: args.lien_visio } });
      expect(db.tables.sessions_formation[0].lien_visio).toBe(args.lien_visio);
      const plan = planAnnulation('proposer_lien_visio_session', args, { entite: 'sessions_formation', entite_id: 's1' }, avant);
      expect(plan).toMatchObject({ possible: true, etapes: [{ op: 'update', table: 'sessions_formation', id: 's1', valeurs: { lien_visio: null } }] });
    });

    it('génère le lien de la session quand aucun n’est fourni', async () => {
      const db = fauxDb(tables());
      await executerMetier(exec(db), 'proposer_lien_visio_session', { session_id: 's1' });
      expect(db.tables.sessions_formation[0].lien_visio).toMatch(/^https:\/\/meet\.jit\.si\/Aissociate-IaAuQuotidien-/);
    });

    it("range la salle sur la fiche du contact sans écraser celle qu'il a déjà", async () => {
      const db = fauxDb(tables());
      const lien = 'https://meet.jit.si/Aissociate-Nouvelle-123';
      expect(await enregistrerVisioContact(client(db), 'c2', lien)).toBe(true);
      expect(db.tables.contacts[1].lien_visio).toBe(lien);
      expect(await enregistrerVisioContact(client(db), 'c1', lien)).toBe(false);
      expect(db.tables.contacts[0].lien_visio).toBe('https://meet.jit.si/Aissociate-CyrilMartin-abc');
      expect(await enregistrerVisioContact(client(db), 'c2', 'ftp://x')).toBe(false);
    });
  });

  it("laisse la main à index.ts pour les outils qu'il ne connaît pas", async () => {
    expect(await executerMetier(exec(fauxDb()), 'proposer_note_contact', {})).toBeNull();
    expect(await decrireMetier(ctx(fauxDb()), 'proposer_note_contact', {})).toBeNull();
  });
});

describe('transcription (stt)', () => {
  const appels: { url: string; corps: Record<string, unknown> }[] = [];
  const repondre = (reponses: Record<string, { ok: boolean; json: unknown }>) => {
    appels.length = 0;
    globalThis.fetch = (async (url: string, init: { body: string }) => {
      appels.push({ url, corps: JSON.parse(init.body) });
      const r = Object.entries(reponses).find(([cle]) => url.includes(cle))![1];
      return { ok: r.ok, status: r.ok ? 200 : 500, json: async () => r.json } as Response;
    }) as unknown as typeof fetch;
  };
  const demande = { apiKey: 'k', audio: 'AAA', format: 'wav', mode: 'dictee' as const };

  it('passe par Gemini en chat, avec le vocabulaire dans la consigne', async () => {
    repondre({ 'chat/completions': { ok: true, json: { choices: [{ message: { content: 'Relance Cyril Tartampion jeudi.' } }] } } });
    const r = await transcrire({ ...demande, vocabulaire: ['Cyril Tartampion'] });
    expect(r).toEqual({ ok: true, texte: 'Relance Cyril Tartampion jeudi.', modele: MODELE_STT_DEFAUT });
    expect(JSON.stringify(appels[0].corps)).toContain('Cyril Tartampion');
  });

  it('bascule sur le modèle de secours si Gemini échoue', async () => {
    repondre({ 'chat/completions': { ok: false, json: {} }, 'audio/transcriptions': { ok: true, json: { text: 'texte brut' } } });
    const r = await transcrire(demande);
    expect(r).toEqual({ ok: true, texte: 'texte brut', modele: MODELE_STT_SECOURS });
  });

  it("n'envoie pas de webm à Gemini : directement le secours", async () => {
    repondre({ 'audio/transcriptions': { ok: true, json: { text: 'ok' } } });
    await transcrire({ ...demande, format: 'webm' });
    expect(appels.map((a) => a.url)).toEqual(['https://openrouter.ai/api/v1/audio/transcriptions']);
  });

  it('un modèle « whisper » configuré utilise la transcription brute', async () => {
    repondre({ 'audio/transcriptions': { ok: true, json: { text: 'ok' } } });
    const r = await transcrire({ ...demande, modele: 'openai/whisper-1' });
    expect(r).toMatchObject({ ok: true, modele: 'openai/whisper-1' });
    expect(appels).toHaveLength(1);
  });
});
