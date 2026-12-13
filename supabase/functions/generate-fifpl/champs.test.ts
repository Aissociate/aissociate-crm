import { describe, expect, it } from "vitest";
import {
  champsVides, decompter, decompterDepuisDuree, extraireJson, fusionnerIA, manquants, montant, nb,
  normaliser, poserDecompte,
} from "./champs.ts";

describe("decompter", () => {
  it("compte un jour entier dès 6 h dans la journée, sinon des demi-journées de 3 h", () => {
    const d = decompter([
      { date: "2026-12-14", demi_journee: "matin", heures: 3.5 },
      { date: "2026-12-14", demi_journee: "apres_midi", heures: 3.5 },
      { date: "2026-12-15", demi_journee: "matin", heures: 3.5 },
      { date: "2026-12-16", demi_journee: "matin", heures: 2 }, // trop court pour une demi-journée
    ]);
    expect(d).toMatchObject({ jours: 1, demiJournees: 1, heures: 12.5 });
    expect(d.parAnnee).toEqual([{ annee: "2026", jours: 1.5, heures: 12.5 }]);
  });

  it("répartit par année civile", () => {
    const d = decompter([
      { date: "2026-12-30", demi_journee: "matin", heures: 3.5 },
      { date: "2026-12-30", demi_journee: "apres_midi", heures: 3.5 },
      { date: "2027-01-05", demi_journee: "matin", heures: 3 },
    ]);
    expect(d.parAnnee).toEqual([
      { annee: "2026", jours: 1, heures: 7 },
      { annee: "2027", jours: 0.5, heures: 3 },
    ]);
  });
});

describe("decompterDepuisDuree", () => {
  it("découpe en journées de 7 h", () => {
    expect(decompterDepuisDuree(14)).toEqual({ jours: 2, demiJournees: 0 });
    expect(decompterDepuisDuree(17.5)).toEqual({ jours: 2, demiJournees: 1 });
    expect(decompterDepuisDuree(6)).toEqual({ jours: 1, demiJournees: 0 });
    expect(decompterDepuisDuree(2)).toEqual({ jours: 0, demiJournees: 0 });
  });
});

describe("poserDecompte", () => {
  it("ne détaille les années que sur deux années civiles", () => {
    const c = champsVides();
    poserDecompte(c, 1, { jours: 2, demiJournees: 0, heures: 14, parAnnee: [{ annee: "2026", jours: 2, heures: 14 }] });
    expect([c.p1_jours, c.p1_heures, c.p1_annee1]).toEqual(["2", "14", ""]);
    poserDecompte(c, 1, {
      jours: 2, demiJournees: 1, heures: 17.5,
      parAnnee: [{ annee: "2026", jours: 1.5, heures: 10.5 }, { annee: "2027", jours: 1, heures: 7 }],
    });
    expect([c.p1_annee1, c.p1_jours1, c.p1_heures1, c.p1_annee2, c.p1_heures2]).toEqual(["2026", "1,5", "10,5", "2027", "7"]);
  });
});

describe("formats", () => {
  it("écrit les nombres et les montants à la française", () => {
    expect(nb(3)).toBe("3");
    expect(nb(3.5)).toBe("3,5");
    expect(nb(0)).toBe("");
    expect(montant(1200)).toBe("1 200,00");
    expect(montant(1302.5)).toBe("1 302,50");
  });

  it("normalise une saisie : modalité et dates invalides écartées", () => {
    const c = normaliser({ modalite: "autre", date_debut: "14/12/2026", date_fin: "2026-12-15", intitule: "  IA   générative " });
    expect(c.modalite).toBe("presentiel");
    expect(c.date_debut).toBe("");
    expect(c.date_fin).toBe("2026-12-15");
    expect(c.intitule).toBe("IA générative");
  });
});

describe("réponse de l'IA", () => {
  it("extrait le JSON malgré un préambule et des réflexions", () => {
    const brut = '<think>{"champs": "non"}</think>Voici : {"note": 1} puis {"champs": {"p1_jours": "2"}, "remarques": ["ok"]}';
    expect(extraireJson(brut)).toEqual({ champs: { p1_jours: "2" }, remarques: ["ok"] });
    expect(extraireJson("désolé, impossible")).toBeNull();
  });

  it("ne reprend que les champs autorisés et bien formés", () => {
    const actuels = normaliser({ stagiaire: "MARTIN Jean", organisme: "OF", p1_jours: "1", montant_ht: "900,00", date_debut: "2026-12-14" });
    const { champs, modifies } = fusionnerIA(actuels, {
      stagiaire: "Quelqu'un d'autre", // identité : jamais reprise
      p1_jours: 2, p1_heures: "14.5 h", modalite: "E-learning",
      date_debut: "15/12/2026", date_fin: "pas une date",
      montant_ht: "", // vide : ne remplace pas
    });
    expect(champs.stagiaire).toBe("MARTIN Jean");
    expect(champs.p1_jours).toBe("2");
    expect(champs.p1_heures).toBe("14,5");
    expect(champs.modalite).toBe("elearning");
    expect(champs.date_debut).toBe("2026-12-15");
    expect(champs.date_fin).toBe("");
    expect(champs.montant_ht).toBe("900,00");
    expect(modifies.sort()).toEqual(["date_debut", "modalite", "p1_heures", "p1_jours"]);
  });
});

describe("manquants", () => {
  it("signale les champs indispensables et les dates inversées", () => {
    expect(manquants(champsVides())).toHaveLength(4);
    const c = normaliser({ organisme: "OF", stagiaire: "A B", intitule: "X", date_debut: "2026-12-15", date_fin: "2026-12-14" });
    expect(manquants(c)).toEqual(["une date de fin postérieure à la date de début"]);
  });
});

describe("attestation FIF PL — cachet", () => {
  it("apposé par défaut, retiré seulement sur « non », et jamais touché par l'IA", () => {
    expect(champsVides().cachet).toBe("oui");
    expect(normaliser({}).cachet).toBe("oui");
    expect(normaliser({ cachet: "non" }).cachet).toBe("non");
    expect(normaliser({ cachet: "n'importe quoi" }).cachet).toBe("oui");
    expect(fusionnerIA(normaliser({ cachet: "non" }), { cachet: "oui" }).champs.cachet).toBe("non");
  });
});
