import { describe, expect, it } from 'vitest';
import { AVIS_APPRENANTS, avisPour, NOTE_APPRENANTS, NOTE_TEXTE } from './avisApprenants';

describe('avis des apprenants affichés sur le site', () => {
  it('note au format français, présentée comme une note de fin de formation', () => {
    expect(NOTE_TEXTE).toBe('4,8');
    expect(NOTE_APPRENANTS.moment).toBe('en fin de formation');
  });
  it('une page garde toujours le même extrait, qui existe', () => {
    for (const id of ['ia-manager', 'ia-ressources-humaines', '']) {
      expect(AVIS_APPRENANTS[avisPour(id)]).toBeTruthy();
      expect(avisPour(id)).toBe(avisPour(id));
    }
  });
});
