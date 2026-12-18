import { describe, expect, it } from "vitest";
import { champsSignataire, lireSignataires } from "./signataires.ts";

describe("lireSignataires", () => {
  it("ignore les entrées sans nom ou sans identifiant, et les valeurs illisibles", () => {
    expect(lireSignataires(null)).toEqual([]);
    expect(lireSignataires({ items: "x" })).toEqual([]);
    const l = lireSignataires({ items: [null, { id: "a", nom: " " }, { nom: "Sans id" }, { id: "b", prenom: "Ana", nom: " Test ", signature_url: 3 }] });
    expect(l).toEqual([{ id: "b", prenom: "Ana", nom: "Test", qualite: "", signature_url: "", cachet_url: "" }]);
  });
});

describe("champsSignataire", () => {
  it("remplit le nom, la fonction et le nom sous la signature", () => {
    const [s] = lireSignataires({ items: [{ id: "b", prenom: "Ana", nom: "Test", qualite: "Gérante" }] });
    expect(champsSignataire(s)).toEqual({ signataire_id: "b", signataire: "Ana Test", fonction: "Gérante", signataire_nom: "TEST Ana" });
  });
});
