import { describe, expect, it } from 'vitest';
import { trouverDossierSpam, uidsTrouves } from './dossier_spam';

describe('trouverDossierSpam', () => {
  it("préfère l'attribut \\Junk au nom", () => {
    expect(trouverDossierSpam([
      '* LIST (\\HasNoChildren) "/" INBOX',
      '* LIST (\\HasNoChildren) "/" "Spam"',
      '* LIST (\\HasNoChildren \\Junk) "/" "Filtre"',
    ])).toBe('Filtre');
  });
  it('se rabat sur le nom, y compris en sous-dossier ou accentué', () => {
    expect(trouverDossierSpam(['* LIST (\\HasNoChildren) "/" Junk'])).toBe('Junk');
    expect(trouverDossierSpam(['* LIST () "." "INBOX.Spam"'])).toBe('INBOX.Spam');
    expect(trouverDossierSpam(['* LIST () "/" "Courrier ind&AOk-sirable"'])).toBe('Courrier ind&AOk-sirable');
    expect(trouverDossierSpam(['* LIST () "\\\\" "INBOX\\\\Junk"'])).toBe('INBOX\\Junk');
  });
  it('ignore les dossiers non ouvrables et les noms approchants', () => {
    expect(trouverDossierSpam(['* LIST (\\Noselect) "/" "Spam"', '* LIST () "/" "Antispam clients"', '* LIST () "/" INBOX'])).toBeNull();
  });
});

describe('uidsTrouves', () => {
  it('trie et écarte les messages déjà traités', () => {
    expect(uidsTrouves(['* SEARCH 12 9 71 70'], 70)).toEqual([70, 71]);
    expect(uidsTrouves(['* SEARCH 69'], 70)).toEqual([]);
    expect(uidsTrouves(['* SEARCH'], 0)).toEqual([]);
    expect(uidsTrouves([], 0)).toEqual([]);
  });
});
