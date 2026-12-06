import { describe, expect, it } from "vitest";
import { celluleCsv, csvDe, feuillesDe, nomTableur, octetsCsv, preparer, texteCellule, LIGNES_MAX } from "./tableur.ts";
import { csvDe as csvNavigateur, feuillesExcel } from "../../../src/studio/exportDoc";

const SUIVI = `## Suivi des mails — 02/12/2026

| Date | Expéditeur | Objet | Montant | Taux | Téléphone |
|---|---|---|---:|---:|---|
| 02/12/2026 | **Dupont SARL** | Devis [n° 12](https://exemple.re/12) | 1 234,50 € | 8,5 % | 0692 12 34 56 |
| 03/12/2026 | Martin ; fils | =SOMME(A1:A9) | 300 € | 20 % | 0262 00 00 00 |
| 04/12/2026 | \`Durand\` | Relance « devis » | -12,5 | | 97400 |
`;

describe("fichiers tableur des agents", () => {
  it("lit un tableau Markdown : en-têtes, nombres à la française, texte gardé", () => {
    const [f] = feuillesDe(SUIVI);
    expect(f.nom).toBe("Suivi des mails — 02 12 2026");
    expect(f.lignes[0]).toEqual(["Date", "Expéditeur", "Objet", "Montant", "Taux", "Téléphone"]);
    expect(f.lignes[1]).toEqual(["02/12/2026", "Dupont SARL", "Devis n° 12", { v: 1234.5, z: '#,##0.00 "€"' }, { v: 0.085, z: "0.0%" }, "0692 12 34 56"]);
    expect(f.lignes[3][3]).toBe(-12.5);
    expect(f.lignes[3][5]).toBe(97400);
    expect(f.lignes[3][1]).toBe("Durand");
  });
  it("produit le même CSV que le bouton « CSV » du navigateur", () => {
    // Seul écart voulu : le serveur ne garde que le texte d'un lien, le navigateur le laisse tel quel.
    const sansLien = SUIVI.replace("[n° 12](https://exemple.re/12)", "n° 12");
    const serveur = feuillesDe(sansLien), navigateur = feuillesExcel(sansLien);
    expect(serveur.map((f) => f.nom)).toEqual(navigateur.map((f) => f.nom));
    expect(csvDe(serveur[0])).toBe(csvNavigateur(navigateur[0]));
  });
  it("écrit un CSV qu'Excel ouvre en français, sans formule active", () => {
    const csv = csvDe(feuillesDe(SUIVI)[0]);
    expect(csv.split("\r\n")[1]).toBe("02/12/2026;Dupont SARL;Devis n° 12;1234,50 €;8,5%;0692 12 34 56");
    expect(csv).toContain('"Martin ; fils";\'=SOMME(A1:A9)');
    expect([...octetsCsv(feuillesDe(SUIVI)[0]).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(celluleCsv("-12 unités")).toBe("'-12 unités");
    expect(celluleCsv("Dupont - Martin")).toBe("Dupont - Martin");
  });
  it("fait une feuille par tableau, aux noms uniques", () => {
    const md = `# Ventes\n| A |\n|---|\n| 1 |\n\n# Ventes\n| B |\n|---|\n| 2 |\n\n| C |\n|---|\n| 3 |`;
    expect(feuillesDe(md).map((f) => f.nom)).toEqual(["Ventes", "Ventes (2)", "Tableau 3"]);
  });
  it("nettoie la mise en forme sans abîmer le texte", () => {
    expect(texteCellule("**Total** *net* `HT`")).toBe("Total net HT");
    expect(texteCellule("a \\| b<br>c")).toBe("a | b c");
    expect(texteCellule("3 * 4 = 12")).toBe("3 * 4 = 12");
    expect(texteCellule("nom_de_fichier_v2")).toBe("nom_de_fichier_v2");
  });
  it("nomme le fichier d'après le titre demandé", () => {
    expect(nomTableur("Suivi des mails : 02/12", "csv")).toBe("Suivi des mails 02 12.csv");
    expect(nomTableur("export.XLSX", "xlsx")).toBe("export.xlsx");
    expect(nomTableur("  ", "csv")).toBe("Tableau.csv");
  });
  it("refuse une demande qu'on ne peut pas fabriquer, en disant pourquoi", () => {
    expect(preparer({ titre: "", tableau: SUIVI, format: "csv" })).toMatchObject({ ok: false });
    expect(preparer({ titre: "T", tableau: "juste du texte", format: "csv" })).toMatchObject({ ok: false });
    expect(preparer({ titre: "T", tableau: "| A |\n|---|", format: "csv" })).toMatchObject({ ok: false });
    expect(preparer({ titre: "T", tableau: SUIVI, format: "pdf" })).toMatchObject({ ok: false });
    expect(preparer({ titre: "T", tableau: `${SUIVI}\n\n| X |\n|---|\n| 1 |`, format: "csv" })).toMatchObject({ ok: false });
    const long = `| A |\n|---|\n${"| 1 |\n".repeat(LIGNES_MAX + 1)}`;
    expect(preparer({ titre: "T", tableau: long, format: "xlsx" })).toMatchObject({ ok: false });
  });
  it("accepte un tableau normal, Excel par défaut", () => {
    expect(preparer({ titre: "Suivi", tableau: SUIVI, format: undefined })).toMatchObject({ ok: true, format: "xlsx", nom: "Suivi.xlsx", lignes: 3 });
    expect(preparer({ titre: "Suivi", tableau: `${SUIVI}\n\n| X |\n|---|\n| 1 |`, format: "XLSX" })).toMatchObject({ ok: true, lignes: 4 });
  });
});
