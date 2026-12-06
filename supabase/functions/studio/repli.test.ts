import { describe, expect, it } from "vitest";
import { repliSansReponse } from "./repli.ts";

describe("réponse de repli", () => {
  it("demande de reformuler quand rien n'a été fait", () => {
    expect(repliSansReponse([])).toBe("Je n'ai pas pu produire de réponse. Pouvez-vous reformuler votre demande ?");
    expect(repliSansReponse(["  ", ""])).toContain("reformuler");
  });
  it("dit ce qui a été fait et comment obtenir la suite", () => {
    const r = repliSansReponse(["Recherche d'e-mails : « facture »", "Lecture de l'e-mail « Facture 12 »", "Recherche d'e-mails : « facture »"]);
    expect(r).toContain("- Recherche d'e-mails : « facture »\n- Lecture de l'e-mail « Facture 12 »");
    expect(r.match(/Recherche d'e-mails/g)).toHaveLength(1);
    expect(r).toContain("« continue »");
    expect(r).not.toContain("reformuler");
  });
  it("ne garde que les dernières étapes d'une longue liste", () => {
    const r = repliSansReponse(Array.from({ length: 12 }, (_, i) => `Étape ${i + 1}`));
    expect(r).toContain("- 4 autres étapes avant celles-ci");
    expect(r).not.toContain("- Étape 4\n");
    expect(r).toContain("- Étape 5\n");
    expect(r).toContain("- Étape 12");
  });
});
