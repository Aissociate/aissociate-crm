import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));
import { cheminDepuisUrl, cheminImage, estImagePublique, refusImage, TAILLE_MAX_IMAGE, titreImage } from './images';

describe("espace d'images", () => {
  it('accepte PNG et JPG, refuse le reste', () => {
    expect(refusImage({ type: 'image/png', size: 10 })).toBeNull();
    expect(refusImage({ type: 'image/jpeg', size: TAILLE_MAX_IMAGE })).toBeNull();
    expect(refusImage({ type: 'image/svg+xml', size: 10 })).toContain('format');
    expect(refusImage({ type: 'image/png', size: 0 })).toContain('vide');
    expect(refusImage({ type: 'image/png', size: TAILLE_MAX_IMAGE + 1 })).toContain('10 Mo');
  });
  it('compose un chemin lisible, sans accent ni caractère spécial', () => {
    expect(cheminImage('Été à La Réunion (v2).JPEG', 'image/jpeg', 'abcd1234')).toBe('images/ete-a-la-reunion-v2-abcd1234.jpg');
    expect(cheminImage('???.png', 'image/png', 'x')).toBe('images/image-x.png');
    expect(titreImage('Logo Famille.png')).toBe('Logo Famille');
  });
  it('ne retient que les images à adresse publique', () => {
    expect(estImagePublique('https://aissociate.re/marque/logo-famille.png')).toBe(true);
    expect(estImagePublique('preuve.png')).toBe(false);
    expect(estImagePublique('https://aissociate.re/doc.pdf')).toBe(false);
    expect(estImagePublique(null)).toBe(false);
  });
  it("n'efface que les fichiers déposés dans l'espace d'images", () => {
    const base = 'https://api.aissociate.re/storage/v1/object/public/documents/';
    expect(cheminDepuisUrl(`${base}images/logo-1.png`)).toBe('images/logo-1.png');
    expect(cheminDepuisUrl(`${base}autre.png`)).toBeNull();
    expect(cheminDepuisUrl('https://aissociate.re/marque/logo.png')).toBeNull();
  });
});
