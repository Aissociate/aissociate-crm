import { describe, expect, it } from 'vitest';
import { planifier } from './analyse';

const agents = (demande: string) => planifier(demande).map((e) => e.agent);

describe('planifier', () => {
  it('fait passer un brief de posts par le marketing, le SEO puis le juridique', () => {
    expect(agents('Prépare-moi un brief sur les posts réseaux sociaux')).toEqual(['hugo', 'ines', 'mael']);
  });

  it('suit l’ordre dans lequel la demande évoque les métiers', () => {
    expect(agents('Une annonce de recrutement puis la facture du mois')).toEqual(['nora', 'theo']);
  });

  it('adapte la bulle au contenu demandé', () => {
    expect(planifier('Crée un visuel pour Instagram')[0].action).toBe('Je crée le visuel');
    expect(planifier('Rédige mes CGV')[0]).toMatchObject({ agent: 'mael', action: 'Je rédige les CGV' });
  });

  it('ignore les accents et les majuscules', () => {
    expect(agents('PRÉVISIONNEL DE TRÉSORERIE')).toEqual(['theo']);
  });

  it('n’ajoute pas de relecture juridique à une demande purement interne', () => {
    expect(agents('Une grille d’entretien pour mon prochain candidat')).toEqual(['nora']);
  });

  it('laisse Léa seule quand aucun métier n’est reconnu', () => {
    expect(planifier('Organise ma semaine')).toEqual([]);
  });
});
