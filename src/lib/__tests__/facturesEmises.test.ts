import { describe, it, expect } from 'vitest';
import {
  controlerFacture, derniereFacture, joursDepuis, lireDate, lireFinancement, lireMontant, lireRegle,
  lireTauxTva, normaliserNumero, numeroSuivant, produitsCadreC,
  type FactureBrute,
} from '@/lib/facturesEmises';

const base: FactureBrute = {
  numero: '26-08-6', date_emission: '14/08/2026', client: 'SARL Exemple',
  montant_ht: '1 200,00', tva: '', financement: 'OPCO EP', regle: 'oui', date_reglement: '02/09/2026',
};

describe('lecture des valeurs', () => {
  it('lit les montants français et anglais', () => {
    expect(lireMontant('1 234,56 €')).toBe(1234.56);
    expect(lireMontant('1.234,56')).toBe(1234.56);
    expect(lireMontant('1,234.56')).toBe(1234.56);
    expect(lireMontant('1200')).toBe(1200);
    expect(lireMontant('-150,5')).toBe(-150.5);
    expect(lireMontant('douze')).toBeNull();
    expect(lireMontant('')).toBeNull();
  });
  it('lit les dates et refuse les dates impossibles', () => {
    expect(lireDate('14/09/2026')).toBe('2026-09-14');
    expect(lireDate('4/9/26')).toBe('2026-09-04');
    expect(lireDate('2026-09-14')).toBe('2026-09-14');
    expect(lireDate('14.09.2026')).toBe('2026-09-14');
    expect(lireDate('31/02/2026')).toBeNull();
    expect(lireDate('septembre')).toBeNull();
  });
  it('lit le taux de TVA', () => {
    expect(lireTauxTva('')).toBe(0);
    expect(lireTauxTva('Exonérée')).toBe(0);
    expect(lireTauxTva('8,5 %')).toBe(8.5);
    expect(lireTauxTva('abc')).toBeNull();
  });
  it('lit le statut de règlement', () => {
    expect(lireRegle('Réglée')).toBe(true);
    expect(lireRegle('payé')).toBe(true);
    expect(lireRegle('Non réglée')).toBe(false);
    expect(lireRegle('')).toBe(false);
    expect(lireRegle('peut-être')).toBeNull();
  });
  it('reconnaît le financement', () => {
    expect(lireFinancement('OPCO EP')).toBe('opco');
    expect(lireFinancement('cpf')).toBe('cpf');
    expect(lireFinancement('AGEFICE')).toBe('agefice');
    expect(lireFinancement('France Travail')).toBe('france_travail');
    expect(lireFinancement('Entreprise')).toBe('entreprise');
    expect(lireFinancement('Particulier')).toBe('particulier');
    expect(lireFinancement('conseil_regional')).toBe('conseil_regional');
    expect(lireFinancement('zzz')).toBeNull();
  });
  it('normalise le numéro', () => {
    expect(normaliserNumero(' 26 – 08 – 6 ')).toBe('26-08-6');
  });
});

describe('controlerFacture', () => {
  it('accepte une facture complète et calcule les totaux', () => {
    const c = controlerFacture({ ...base, tva: '8,5' });
    expect(c.erreurs).toEqual([]);
    expect(c.facture).toMatchObject({
      numero: '26-08-6', date_emission: '2026-08-14', client_nom: 'SARL Exemple',
      total_ht: 1200, tva_taux: 8.5, tva_exoneree: false, total_tva: 102, total_ttc: 1302,
      financement_type: 'opco', statut: 'payee', date_reglement: '2026-09-02', origine: 'hors_crm',
    });
  });
  it('sans TVA : exonérée', () => {
    const c = controlerFacture(base);
    expect(c.facture).toMatchObject({ tva_exoneree: true, total_tva: 0, total_ttc: 1200 });
  });
  it('refuse un numéro mal formé ou déjà présent', () => {
    expect(controlerFacture({ ...base, numero: 'FACT-00012' }).erreurs[0]).toMatch(/AA-MM-rang/);
    expect(controlerFacture({ ...base, numero: '26-13-2' }).erreurs[0]).toMatch(/mois/);
    const c = controlerFacture(base, { numerosPris: new Set(['26-08-6']) });
    expect(c.erreurs).toEqual(['Numéro « 26-08-6 » déjà présent']);
    expect(c.facture).toBeNull();
  });
  it('signale chaque champ manquant ou illisible', () => {
    const c = controlerFacture({ numero: '', date_emission: 'hier', client: ' ', montant_ht: 'x', financement: '' });
    expect(c.erreurs).toEqual([
      'Numéro manquant', 'Date « hier » illisible (attendu JJ/MM/AAAA)', 'Client manquant',
      'Montant « x » illisible', 'Financeur manquant',
    ]);
  });
  it('refuse un montant nul, alerte sur un avoir', () => {
    expect(controlerFacture({ ...base, montant_ht: '0' }).erreurs).toEqual(['Montant HT nul']);
    const c = controlerFacture({ ...base, montant_ht: '-200' });
    expect(c.erreurs).toEqual([]);
    expect(c.alertes).toContain('Montant négatif : compté comme un avoir');
  });
  it('alerte quand le numéro ne correspond pas au mois de la date', () => {
    const c = controlerFacture({ ...base, date_emission: '03/09/2026' });
    expect(c.erreurs).toEqual([]);
    expect(c.alertes[0]).toMatch(/ne correspond pas au mois/);
  });
  it("le financement n'est pas exigé si un financeur du CRM est rattaché", () => {
    const c = controlerFacture({ ...base, financement: '' }, { financementConnu: true });
    expect(c.erreurs).toEqual([]);
    expect(c.facture?.financement_type).toBeNull();
  });
  it('gère le règlement : date seule, non réglée, date illisible', () => {
    expect(controlerFacture({ ...base, regle: '' }).facture?.statut).toBe('payee');
    const non = controlerFacture({ ...base, regle: 'non', date_reglement: '' });
    expect(non.facture).toMatchObject({ statut: 'envoyee', date_reglement: null });
    const ignoree = controlerFacture({ ...base, regle: 'non' });
    expect(ignoree.facture?.date_reglement).toBeNull();
    expect(ignoree.alertes[0]).toMatch(/date ignorée/);
    expect(controlerFacture({ ...base, date_reglement: '??' }).erreurs[0]).toMatch(/règlement/);
    expect(controlerFacture({ ...base, date_reglement: '' }).alertes).toContain('Réglée, sans date de règlement');
  });
});

describe('numeroSuivant', () => {
  it("continue le rang de l'année, quel que soit le mois", () => {
    expect(numeroSuivant(['26-01-1', '26-08-6', '25-12-40', 'FACT-00003'], '2026-12-14')).toBe('26-12-7');
    expect(numeroSuivant(['26-08-6'], '2027-01-05')).toBe('27-01-1');
  });
});

describe('bilan, cadre C', () => {
  const financeurs = [{ id: 'f-opco', type: 'opco' as const }, { id: 'f-cpf', type: 'cpf' as const }];
  const f = (o: Partial<Parameters<typeof produitsCadreC>[0][number]>) => ({
    date_emission: '2026-05-10', statut: 'payee' as const, total_ht: 1000, financeur_id: null, financement_type: null, ...o,
  });
  it('ventile les factures reprises hors CRM comme les autres', () => {
    const r = produitsCadreC([
      f({ financeur_id: 'f-opco' }),                                   // facture du CRM, financeur rattaché
      f({ financement_type: 'entreprise', total_ht: 2500.5 }),         // reprise hors CRM
      f({ financement_type: 'agefice', statut: 'envoyee', total_ht: 300 }),
      f({ total_ht: 400 }),                                            // sans financement → C.6
      f({ financement_type: 'cpf', statut: 'annulee' }),               // exclue
      f({ financement_type: 'cpf', statut: 'brouillon' }),             // exclue
      f({ financement_type: 'cpf', date_emission: '2025-12-31' }),     // autre exercice
    ], financeurs, 2026);
    const par = Object.fromEntries(r.produits.map((p) => [p.code, p.montant]));
    expect(par).toEqual({ 'C.1': 2500.5, 'C.2': 1000, 'C.3': 0, 'C.4': 0, 'C.5': 300, 'C.6': 400, 'C.7': 0 });
    expect(r.total).toBe(4200.5);
    expect(r.nb).toBe(4);
  });
  it('donne la dernière facture émise connue', () => {
    const d = derniereFacture([
      { date_emission: '2026-09-14', statut: 'payee' as const },
      { date_emission: '2026-11-02', statut: 'envoyee' as const },
      { date_emission: '2026-12-01', statut: 'brouillon' as const },
    ]);
    expect(d?.date_emission).toBe('2026-11-02');
    expect(derniereFacture([])).toBeNull();
    expect(joursDepuis('2026-11-02', new Date(2026, 11, 14, 15))).toBe(42);
  });
});
