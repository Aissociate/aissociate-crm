import { describe, expect, it } from "vitest";
import {
  champsVides, dateFr, entierEnLettres, fusionnerIA, ligneDe, manquants, montant, montantEnLettres, nb,
  normaliser, poserDurees, repartirDurees,
} from "./champs.ts";

describe("attestation AGEFICE — montant en lettres", () => {
  it("écrit les nombres courants", () => {
    expect(entierEnLettres(0)).toBe("zéro");
    expect(entierEnLettres(21)).toBe("vingt et un");
    expect(entierEnLettres(71)).toBe("soixante et onze");
    expect(entierEnLettres(80)).toBe("quatre-vingts");
    expect(entierEnLettres(81)).toBe("quatre-vingt-un");
    expect(entierEnLettres(99)).toBe("quatre-vingt-dix-neuf");
    expect(entierEnLettres(200)).toBe("deux cents");
    expect(entierEnLettres(201)).toBe("deux cent un");
    expect(entierEnLettres(1000)).toBe("mille");
    expect(entierEnLettres(1200)).toBe("mille deux cents");
    expect(entierEnLettres(80000)).toBe("quatre-vingt mille");
    expect(entierEnLettres(200000)).toBe("deux cent mille");
    expect(entierEnLettres(2_000_000)).toBe("deux millions");
  });
  it("n'écrit pas le mot « euros », déjà imprimé sur le modèle", () => {
    expect(montantEnLettres(1200)).toBe("mille deux cents");
    expect(montantEnLettres(1200.5)).toBe("mille deux cents virgule cinquante");
    expect(montantEnLettres(980.05)).toBe("neuf cent quatre-vingts virgule zéro cinq");
    expect(montantEnLettres(0)).toBe("");
  });
  it("formate nombres, montants et dates", () => {
    expect(nb(3.5)).toBe("3,5");
    expect(nb(0)).toBe("");
    expect(montant(1200)).toBe("1 200,00");
    expect(dateFr("2026-12-08")).toBe("08/12/2026");
    expect(dateFr("15/12/2026")).toBe("15/12/2026");
  });
});

describe("attestation AGEFICE — durées par modalité", () => {
  it("range chaque session sur sa ligne", () => {
    expect(ligneDe("presentiel", 1)).toBe("pres_ind");
    expect(ligneDe("presentiel", 4)).toBe("pres_col");
    expect(ligneDe("mixte", 4)).toBe("pres_col");
    expect(ligneDe("distanciel", 4)).toBe("sync");
    expect(ligneDe("e-learning", 1)).toBe("async");
    expect(ligneDe(null, 0)).toBe("pres_ind");
  });
  it("prévue = planning, réalisée = demi-journées émargées « présent »", () => {
    const { durees, realiseeEstimee, sansPlanning } = repartirDurees([
      { modalite: "presentiel", nbParticipants: 4, heuresPlanifiees: 14, heuresPresent: 10.5, emargees: 4 },
      { modalite: "distanciel", nbParticipants: 4, heuresPlanifiees: 3.5, heuresPresent: 3.5, emargees: 1 },
    ], 21);
    expect(durees.pres_col).toEqual({ prevue: 14, realisee: 10.5 });
    expect(durees.sync).toEqual({ prevue: 3.5, realisee: 3.5 });
    expect(durees.pres_ind).toEqual({ prevue: 0, realisee: 0 });
    expect(realiseeEstimee).toBe(false);
    expect(sansPlanning).toBe(false);
    const c = champsVides();
    poserDurees(c, durees);
    expect(c.prevue_pres_col).toBe("14");
    expect(c.realisee_pres_col).toBe("10,5");
    expect(c.prevue_async).toBe("");
  });
  it("un stagiaire absent partout a une durée réalisée nulle, sans estimation", () => {
    const r = repartirDurees([{ modalite: "presentiel", nbParticipants: 2, heuresPlanifiees: 7, heuresPresent: 0, emargees: 2 }], 7);
    expect(r.durees.pres_col).toEqual({ prevue: 7, realisee: 0 });
    expect(r.realiseeEstimee).toBe(false);
  });
  it("sans émargement du stagiaire, reprend le planning et le signale", () => {
    const r = repartirDurees([{ modalite: "presentiel", nbParticipants: 1, heuresPlanifiees: 7, heuresPresent: 0, emargees: 0 }], 7);
    expect(r.durees.pres_ind).toEqual({ prevue: 7, realisee: 7 });
    expect(r.realiseeEstimee).toBe(true);
  });
  it("sans planning, reprend la durée du plan et le signale", () => {
    const r = repartirDurees([{ modalite: "distanciel", nbParticipants: 3, heuresPlanifiees: 0, heuresPresent: 0, emargees: 0 }], 14);
    expect(r.durees.sync).toEqual({ prevue: 14, realisee: 14 });
    expect(r.sansPlanning).toBe(true);
    expect(r.realiseeEstimee).toBe(true);
    expect(repartirDurees([], 0).sansPlanning).toBe(true);
  });
});

describe("attestation AGEFICE — saisie et IA", () => {
  it("normalise une saisie : dates valides, règlement non attesté et cachet apposé par défaut", () => {
    const c = normaliser({ stagiaire: "  Léa   PAYET ", date_debut: "08/12/2026", date_fin: "2026-12-09", inconnu: "x" });
    expect(c.stagiaire).toBe("Léa PAYET");
    expect(c.date_debut).toBe("");
    expect(c.date_fin).toBe("2026-12-09");
    expect(c.reglement).toBe("non");
    expect(c.cachet).toBe("oui");
    expect(normaliser({ cachet: "non", reglement: "oui" })).toMatchObject({ cachet: "non", reglement: "oui" });
    expect("inconnu" in c).toBe(false);
  });
  it("l'IA ne touche ni à l'identité ni à l'attestation de règlement, et n'efface rien", () => {
    const actuels = normaliser({ stagiaire: "Léa PAYET", intitule: "IA niveau 1", date_debut: "2026-12-08", montant: "1 000,00", montant_lettres: "mille" });
    const { champs, modifies } = fusionnerIA(actuels, {
      stagiaire: "Autre", reglement: "oui", cachet: "non", intitule: "", date_debut: "pas une date",
      date_fin: "09/12/2026", realisee_pres_col: 10.5, montant: "1200.00",
    });
    expect(champs.stagiaire).toBe("Léa PAYET");
    expect(champs.reglement).toBe("non");
    expect(champs.cachet).toBe("oui");
    expect(champs.intitule).toBe("IA niveau 1");
    expect(champs.date_debut).toBe("2026-12-08");
    expect(champs.date_fin).toBe("2026-12-09");
    expect(champs.realisee_pres_col).toBe("10,5");
    expect(champs.montant).toBe("1200,00");
    expect(champs.montant_lettres).toBe("mille deux cents");
    expect(modifies.sort()).toEqual(["date_fin", "montant", "realisee_pres_col"]);
  });
  it("liste ce qui manque avant de produire le document", () => {
    expect(manquants(champsVides()).length).toBeGreaterThan(3);
    const ok = normaliser({
      organisme: "OF", stagiaire: "Léa PAYET", intitule: "IA", date_debut: "2026-12-08", date_fin: "2026-12-09",
      realisee_pres_col: "14",
    });
    expect(manquants(ok)).toEqual([]);
    expect(manquants({ ...ok, date_fin: "2026-12-01" })).toHaveLength(1);
    expect(manquants({ ...ok, reglement: "oui" })).toHaveLength(1);
    expect(manquants({ ...ok, reglement: "oui", montant: "1 200,00" })).toEqual([]);
  });
});
