// Rendu de la carte « première mission » sans navigateur (rendu serveur de React).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

const etat = vi.hoisted(() => ({ me: {} as Record<string, unknown> }));
vi.mock('../StudioApp', () => ({ useStudio: () => ({ me: etat.me }) }));

import PremiereMission from './PremiereMission';

const HUGO = { id: 'hugo', prenom: 'Hugo', couleur: '#B24A0C', photo: null };
const rendre = () => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(PremiereMission)));

describe('carte « première mission »', () => {
  it("montre la mission, l'agent et le bouton de lancement", () => {
    etat.me = { agents: [HUGO], premiere_mission: { agent_id: 'hugo', titre: 'Trois publications prêtes à poster', message: 'Rédige trois publications pour Boulangerie Payet.' } };
    const html = rendre();
    expect(html).toContain('Trois publications prêtes à poster');
    expect(html).toContain('Rédige trois publications pour Boulangerie Payet.');
    expect(html).toContain('Lancer la mission');
    expect(html).toContain('demander à Hugo');
  });
  it("ne montre rien sans mission, ou si l'agent n'est plus dans l'équipe", () => {
    etat.me = { agents: [HUGO], premiere_mission: null };
    expect(rendre()).toBe('');
    etat.me = { agents: [HUGO] };
    expect(rendre()).toBe('');
    etat.me = { agents: [], premiere_mission: { agent_id: 'hugo', titre: 'T', message: 'M' } };
    expect(rendre()).toBe('');
  });
});
