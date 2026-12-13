import { describe, expect, it } from 'vitest';
import {
  creneauPropose, creneauxLibres, invitationIcs, libelleCreneau, lienGoogleAgenda, localReunion,
  rappelDu, REGLAGES_DEFAUT, reglagesDemo,
} from './demo_creneaux';

// Lundi 14 décembre 2026, 10 h à La Réunion (06:00 UTC).
const LUNDI_10H = new Date('2026-12-14T06:00:00Z');

describe('reglagesDemo', () => {
  it('complète les clés absentes et écarte les valeurs absurdes', () => {
    expect(reglagesDemo(null)).toEqual(REGLAGES_DEFAUT);
    const r = reglagesDemo({ jours: [2, 9], plages: [['10:00', '11:00'], ['18:00', '08:00'], 'x'], pas_min: 1, fermes: ['2026-12-24', 'demain'] });
    expect(r.jours).toEqual([2]);
    expect(r.plages).toEqual([['10:00', '11:00']]);
    expect(r.pas_min).toBe(REGLAGES_DEFAUT.pas_min);
    expect(r.fermes).toEqual(['2026-12-24']);
  });
});

describe('creneauxLibres', () => {
  const libres = creneauxLibres(REGLAGES_DEFAUT, LUNDI_10H);

  it('respecte le délai minimal : premier créneau à 14 h le jour même', () => {
    expect(libres[0]).toBe('2026-12-14T10:00:00.000Z');
    expect(localReunion(libres[0])).toEqual({ date: '2026-12-14', heure: '14:00' });
  });

  it('ne propose que les heures ouvrées, du lundi au vendredi, hors jours fériés', () => {
    for (const c of libres) {
      const { date, heure } = localReunion(c);
      const jour = new Date(`${date}T00:00:00Z`).getUTCDay();
      expect(jour).toBeGreaterThanOrEqual(1);
      expect(jour).toBeLessThanOrEqual(5);
      expect(heure >= '09:00' && heure <= '16:30' && !(heure > '11:30' && heure < '14:00')).toBe(true);
      expect(date).not.toBe('2026-12-25');
    }
    // Le dernier créneau d'une plage laisse le temps de la démo : 11 h 30, pas 12 h.
    expect(libres.some((c) => localReunion(c).heure === '11:30')).toBe(true);
    expect(libres.some((c) => localReunion(c).heure === '12:00')).toBe(false);
  });

  it('retire les créneaux pris et les dates fermées', () => {
    const sans = creneauxLibres({ ...REGLAGES_DEFAUT, fermes: ['2026-12-15'] }, LUNDI_10H, ['2026-12-14T10:00:00Z']);
    expect(sans).not.toContain('2026-12-14T10:00:00.000Z');
    expect(sans.some((c) => localReunion(c).date === '2026-12-15')).toBe(false);
  });

  it('valide un créneau proposé, refuse le reste', () => {
    expect(creneauPropose(REGLAGES_DEFAUT, '2026-12-15T05:00:00.000Z', LUNDI_10H)).toBe(true); // mardi 9 h
    expect(creneauPropose(REGLAGES_DEFAUT, '2026-12-15T05:10:00.000Z', LUNDI_10H)).toBe(false); // hors grille
    expect(creneauPropose(REGLAGES_DEFAUT, '2026-12-14T07:00:00.000Z', LUNDI_10H)).toBe(false); // trop tôt
    expect(creneauPropose(REGLAGES_DEFAUT, '2026-12-15T05:00:00.000Z', LUNDI_10H, ['2026-12-15T05:00:00Z'])).toBe(false);
    expect(creneauPropose(REGLAGES_DEFAUT, 'pas une date', LUNDI_10H)).toBe(false);
  });
});

describe('libelleCreneau', () => {
  it("écrit la date à l'heure de La Réunion", () => {
    expect(libelleCreneau('2026-12-15T10:30:00Z')).toBe('mardi 15 décembre 2026 à 14 h 30');
    expect(libelleCreneau('2026-11-30T21:00:00Z')).toBe('mardi 1er décembre 2026 à 1 h');
  });
});

describe('invitation', () => {
  const inv = { id: 'abc', debut: '2026-12-15T10:30:00Z', duree_min: 20, sequence: 2, titre: 'Démo Studio IA', description: 'Ligne 1\nLigne 2, suite', lien: 'https://meet.jit.si/Aissociate-Demo-x' };

  it('produit un .ics daté en UTC, avec UID stable et séquence', () => {
    const ics = invitationIcs(inv, LUNDI_10H);
    expect(ics).toContain('UID:demo-abc@aissociate.re');
    expect(ics).toContain('SEQUENCE:2');
    expect(ics).toContain('DTSTART:20261215T103000Z');
    expect(ics).toContain('DTEND:20261215T105000Z');
    expect(ics).toContain('DESCRIPTION:Ligne 1\\nLigne 2\\, suite');
    expect(ics).toContain('METHOD:PUBLISH');
    expect(ics.split('\r\n').length).toBeGreaterThan(15);
  });

  it("annonce l'annulation", () => {
    const ics = invitationIcs({ ...inv, annule: true }, LUNDI_10H);
    expect(ics).toContain('METHOD:CANCEL');
    expect(ics).toContain('STATUS:CANCELLED');
    expect(ics).not.toContain('VALARM');
  });

  it('prépare le lien Google Agenda', () => {
    expect(lienGoogleAgenda(inv)).toContain('dates=20261215T103000Z%2F20261215T105000Z');
  });
});

describe('rappelDu', () => {
  const rdv = { debut: '2026-12-16T10:00:00Z', created_at: '2026-12-10T06:00:00Z', rappel_veille_at: null, rappel_heure_at: null };

  it('envoie le rappel de la veille entre 24 h et 3 h avant, une seule fois', () => {
    expect(rappelDu(rdv, new Date('2026-12-15T09:00:00Z'))).toBeNull(); // 25 h avant
    expect(rappelDu(rdv, new Date('2026-12-15T10:05:00Z'))).toBe('veille');
    expect(rappelDu({ ...rdv, rappel_veille_at: 'x' }, new Date('2026-12-15T10:05:00Z'))).toBeNull();
    expect(rappelDu(rdv, new Date('2026-12-16T08:00:00Z'))).toBeNull(); // 2 h avant : trop tard pour « la veille »
  });

  it("n'envoie pas le rappel de la veille juste après la réservation", () => {
    const recent = { ...rdv, created_at: '2026-12-15T12:00:00Z' };
    expect(rappelDu(recent, new Date('2026-12-15T13:00:00Z'))).toBeNull();
    expect(rappelDu(recent, new Date('2026-12-15T15:10:00Z'))).toBe('veille');
  });

  it("envoie le rappel de l'heure qui précède, puis plus rien", () => {
    expect(rappelDu(rdv, new Date('2026-12-16T09:00:00Z'))).toBe('heure');
    expect(rappelDu({ ...rdv, rappel_heure_at: 'x' }, new Date('2026-12-16T09:30:00Z'))).toBeNull();
    expect(rappelDu(rdv, new Date('2026-12-16T10:01:00Z'))).toBeNull();
  });
});
