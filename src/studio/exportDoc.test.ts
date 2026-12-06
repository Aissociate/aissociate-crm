import { describe, expect, it } from 'vitest';
import { analyserEnLigne, analyserMarkdown, celluleCsv, celluleExcel, csvDe, documentHtml, feuillesExcel, lignesEntete, nomFichier } from './exportDoc';

describe('exports Word / PDF du Studio', () => {
  it('découpe une réponse Markdown en blocs', () => {
    const blocs = analyserMarkdown('## Titre\n\nTexte **gras**\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- un\n- deux\n\n1. a\n2. b\n\n---\n```\ncode\n```');
    expect(blocs.map((b) => b.type)).toEqual(['titre', 'paragraphe', 'tableau', 'liste', 'liste', 'separateur', 'code']);
    const tableau = blocs[2] as Extract<(typeof blocs)[number], { type: 'tableau' }>;
    expect(tableau.rangs).toHaveLength(1);
    expect((blocs[4] as { ordonnee: boolean }).ordonnee).toBe(true);
  });

  it('repère gras, italique et code en ligne', () => {
    expect(analyserEnLigne('a **b** *c* `d`')).toEqual([
      { texte: 'a ' }, { texte: 'b', gras: true }, { texte: ' ' }, { texte: 'c', italique: true }, { texte: ' ' }, { texte: 'd', code: true },
    ]);
  });

  it("échappe le HTML d'une réponse (pas d'injection dans le document imprimé)", () => {
    const html = documentHtml({
      titre: '<b>T</b>', meta: 'm', contenu: '<script>alert(1)</script> **ok**',
      entete: { raison_sociale: 'A & B' }, nomEspace: 'X',
    }, 'https://exemple.re/logo.png?x="1"');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('A &amp; B');
    expect(html).toContain('logo.png?x=&quot;1&quot;');
  });

  it("utilise le nom de l'espace quand la raison sociale manque", () => {
    expect(lignesEntete({}, 'Démo — Les Délices').nom).toBe('Les Délices');
    expect(lignesEntete({ siret: '123', mentions: 'RCS' }, 'X').pied).toBe('X · SIRET 123 · RCS');
  });

  it('transforme chaque tableau en feuille Excel, nommée par le titre qui le précède', () => {
    const f = feuillesExcel('## Budget : 2026/27\n\n| Poste | Montant | Part |\n|---|---|---|\n| **Loyer** | 1 250,50 € | 12,5 % |\n\nTexte\n\n| A |\n|---|\n| 3 |\n\n## Budget : 2026/27\n| B |\n|---|\n| x |');
    expect(f.map((x) => x.nom)).toEqual(['Budget 2026 27', 'Tableau 2', 'Budget 2026 27 (2)']);
    expect(f[0].lignes).toEqual([['Poste', 'Montant', 'Part'], ['Loyer', { v: 1250.5, z: '#,##0.00 "€"' }, { v: 0.125, z: '0.0%' }]]);
    expect(feuillesExcel('Pas de tableau ici.')).toEqual([]);
  });

  it('reconnaît les nombres sans abîmer téléphones, codes postaux et SIRET', () => {
    expect(celluleExcel('1 234')).toBe(1234);
    expect(celluleExcel('-3,5')).toBe(-3.5);
    expect(celluleExcel('40 €')).toEqual({ v: 40, z: '#,##0 "€"' });
    expect(celluleExcel('0692 12 34 56')).toBe('0692 12 34 56');
    expect(celluleExcel('01000')).toBe('01000');
    expect(celluleExcel('12345678901234')).toBe('12345678901234');
    expect(celluleExcel('12/11/2026')).toBe('12/11/2026');
  });

  it('écrit un CSV français : point-virgule, virgule décimale, guillemets doublés', () => {
    const [f] = feuillesExcel('| Nom | Montant | Part | Note |\n|---|---|---|---|\n| Dupont; SARL | 1 250,50 € | 12,5 % | dit "ok" |\n| Sud | 1 234 |');
    expect(csvDe(f)).toBe('Nom;Montant;Part;Note\r\n"Dupont; SARL";1250,50 €;12,5%;"dit ""ok"""\r\nSud;1234;;\r\n');
  });

  it('neutralise les formules sans toucher aux téléphones ni aux nombres négatifs', () => {
    expect(celluleCsv('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(celluleCsv('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(celluleCsv('+cmd|x')).toBe("'+cmd|x");
    expect(celluleCsv('+262 692 12 34 56')).toBe('+262 692 12 34 56');
    expect(celluleCsv(-3.5)).toBe('-3,5');
    expect(celluleCsv('0692 12 34 56')).toBe('0692 12 34 56');
  });

  it('nomme un livrable Agent-Titre-Réf-vN', () => {
    expect(nomFichier({ agent: 'Hugo', titre: 'Posts réseaux sociaux — 3 actualités IA', id: '88e7c4db-dfeb-4dc7-9d5b-d3b24ba113a9', version: 2 }, 'pdf'))
      .toBe('Hugo-Posts-reseaux-sociaux-3-actualites-IA-L-88e7c4db-v2.pdf');
    expect(nomFichier({ agent: 'Léa', titre: 'Plan', id: '11112222-0000-0000-0000-000000000000' }, 'doc')).toBe('Lea-Plan-L-11112222-v1.doc');
  });
  it('date un document sans livrable, et tient sans titre ni agent', () => {
    const date = new Date('2026-11-21T08:00:00Z');
    expect(nomFichier({ agent: 'Théo', titre: "Relance d'impayé — CE Sucrerie", date }, 'docx')).toBe('Theo-Relance-d-impaye-CE-Sucrerie-2026-11-21.docx');
    expect(nomFichier({ titre: '—', date }, 'pdf')).toBe('Document-2026-11-21.pdf');
  });
});
