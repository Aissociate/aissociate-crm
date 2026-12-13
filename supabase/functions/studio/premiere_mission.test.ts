import { describe, expect, it } from 'vitest';
import { premiereMission } from './premiere_mission';
import { AGENTS_CATALOGUE } from './questionnaire';

const TOUS = AGENTS_CATALOGUE.map((a) => a.id);
const REPONSES = {
  A1: 'Boulangerie Payet', A2: 'Boulangerie artisanale', B1: 'Pains et viennoiseries pour les habitants de Saint-Pierre',
  B7: 'Les commandes de gâteaux et les réponses aux messages',
};

describe('première mission guidée', () => {
  it("s'adresse au spécialiste demandé au questionnaire, avant Léa", () => {
    const m = premiereMission({ ouverts: TOUS, souhaites: ['lea', 'hugo', 'theo'], reponses: REPONSES, nomEspace: 'Boulangerie Payet' });
    expect(m?.agent_id).toBe('hugo');
    expect(m?.titre).toBe('Trois publications prêtes à poster');
  });
  it("pré-remplit le nom et l'activité de l'entreprise", () => {
    const m = premiereMission({ ouverts: TOUS, souhaites: ['sam'], reponses: REPONSES, nomEspace: 'X' });
    expect(m?.message).toContain('Boulangerie Payet (Boulangerie artisanale)');
    expect(m?.message).toContain('Pains et viennoiseries pour les habitants de Saint-Pierre.');
  });
  it('confie à Léa les tâches qui coûtent le plus de temps quand elle est seule demandée', () => {
    const m = premiereMission({ ouverts: ['lea'], souhaites: ['lea'], reponses: REPONSES, nomEspace: 'X' });
    expect(m?.agent_id).toBe('lea');
    expect(m?.message).toContain('Les commandes de gâteaux et les réponses aux messages.');
  });
  it("ignore un agent demandé mais fermé dans l'espace", () => {
    expect(premiereMission({ ouverts: ['lea', 'theo'], souhaites: ['hugo', 'theo'], reponses: REPONSES, nomEspace: 'X' })?.agent_id).toBe('theo');
    expect(premiereMission({ ouverts: ['lea'], souhaites: ['hugo'], reponses: REPONSES, nomEspace: 'X' })?.agent_id).toBe('lea');
  });
  it("se contente du nom de l'espace sans questionnaire (espace créé depuis le CRM)", () => {
    const m = premiereMission({ ouverts: ['theo'], nomEspace: 'µGarage Hoarau' });
    expect(m?.agent_id).toBe('theo');
    expect(m?.message).toContain('au nom de Garage Hoarau,');
    expect(m?.message).not.toContain('()');
  });
  it('a une mission pour chaque agent du catalogue, et une pour un agent inconnu', () => {
    for (const id of TOUS) {
      const m = premiereMission({ ouverts: [id], souhaites: [id], reponses: REPONSES, nomEspace: 'X' });
      expect(m?.agent_id, id).toBe(id);
      expect(m?.message, id).toContain('Boulangerie Payet');
      expect(m?.message, id).not.toMatch(/undefined|\.\.| {2}/);
    }
    expect(premiereMission({ ouverts: ['zoe'], reponses: REPONSES, nomEspace: 'X' })?.agent_id).toBe('zoe');
  });
  it('ne propose rien sans agent ouvert, et raccourcit une réponse trop longue', () => {
    expect(premiereMission({ ouverts: [], nomEspace: 'X' })).toBeNull();
    const m = premiereMission({ ouverts: ['hugo'], souhaites: ['hugo'], reponses: { ...REPONSES, B1: 'a'.repeat(900) }, nomEspace: 'X' });
    expect(m!.message.length).toBeLessThan(900);
  });
});
