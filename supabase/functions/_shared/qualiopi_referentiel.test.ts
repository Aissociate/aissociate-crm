import { describe, expect, it } from "vitest";
import { CADRAGE_VIDE, type Cadrage, construireGrille, gravitesPossibles, INDICATEURS, lireCadrage } from "./qualiopi_referentiel.ts";

const cadrage = (c: Partial<Cadrage>): Cadrage => ({ ...CADRAGE_VIDE, ...c });
const retenus = (c: Partial<Cadrage>) => construireGrille(cadrage(c)).filter((l) => l.applicable).map((l) => l.indicateur.numero);
const ligne = (c: Partial<Cadrage>, n: number) => construireGrille(cadrage(c)).find((l) => l.indicateur.numero === n)!;
const COMMUNS = [1, 2, 4, 5, 6, 9, 10, 11, 12, 17, 18, 19, 21, 22, 23, 24, 25, 26, 27, 30, 31, 32];

describe("référentiel V10", () => {
  it("compte 33 indicateurs dont 22 communs, répartis dans les bons critères", () => {
    expect(INDICATEURS.map((i) => i.numero)).toEqual(Array.from({ length: 33 }, (_, k) => k + 1));
    expect(INDICATEURS.filter((i) => !i.categories).map((i) => i.numero)).toEqual(COMMUNS);
    const parCritere = [1, 2, 3, 4, 5, 6, 7].map((c) => INDICATEURS.filter((i) => i.critere === c).length);
    expect(parCritere).toEqual([3, 5, 8, 4, 2, 7, 4]);
  });
  it("n'admet une mineure que sur les 16 indicateurs gradués du guide", () => {
    const gradues = INDICATEURS.filter((i) => gravitesPossibles(i.numero).includes("mineure")).map((i) => i.numero);
    expect(gradues).toEqual([1, 2, 3, 8, 9, 12, 13, 17, 18, 19, 23, 24, 25, 28, 30, 33]);
    expect(gravitesPossibles(31)).toEqual(["majeure"]);
    expect(gravitesPossibles(99)).toEqual([]);
  });
  it("reprend la liste des indicateurs aménagés pour les nouveaux entrants", () => {
    const de = (v: string) => INDICATEURS.filter((i) => i.nouvelEntrant === v).map((i) => i.numero);
    expect(de("processus")).toEqual([2, 3, 11, 13, 14, 19, 24, 25, 26]);
    expect(de("surveillance")).toEqual([22, 32]);
  });
});

describe("grille selon le périmètre", () => {
  it("formation non certifiante : les communs et le 8", () => {
    expect(retenus({ categories: ["formation"], recours_sous_traitance: true })).toEqual([...COMMUNS, 8].sort((a, b) => a - b));
    expect(retenus({ categories: ["formation"] })).not.toContain(27);
    expect(ligne({ categories: ["formation"], plus_de_deux_jours: false }, 12)).toMatchObject({ applicable: false, raison: "Aucune formation de plus de 2 jours déclarée" });
  });
  it("ajoute les indicateurs conditionnels d'une formation", () => {
    const certif = retenus({ categories: ["formation"], certifiante: true });
    for (const n of [3, 7, 16]) expect(certif).toContain(n);
    expect(retenus({ categories: ["formation"], periode_entreprise: true })).toContain(28);
    expect(retenus({ categories: ["formation"], periode_entreprise: true })).not.toContain(13);
    const alternance = retenus({ categories: ["formation"], alternance: true });
    expect(alternance).toContain(13);
    expect(alternance).toContain(28);
    expect(alternance).not.toContain(29);
  });
  it("bilan : les communs seuls, même si la case certifiante est cochée", () => {
    expect(retenus({ categories: ["bilan"], recours_sous_traitance: true, certifiante: true })).toEqual(COMMUNS);
  });
  it("VAE : les communs, le 3 et le 16", () => {
    expect(retenus({ categories: ["vae"], recours_sous_traitance: true })).toEqual([...COMMUNS, 3, 16].sort((a, b) => a - b));
  });
  it("apprentissage : les 33", () => {
    expect(retenus({ categories: ["apprentissage"], recours_sous_traitance: true })).toHaveLength(33);
  });
  it("cumule les catégories et n'en retient aucun sans catégorie", () => {
    expect(retenus({ categories: ["bilan", "vae"] })).toContain(16);
    expect(retenus({})).toEqual([]);
  });
  it("écarte 1, 2 et 3 seulement pour un sous-traitant exclusif", () => {
    const base = { categories: ["formation"], certifiante: true } as Partial<Cadrage>;
    const exclusif = retenus({ ...base, pour_donneur_ordre: "exclusivement" });
    for (const n of [1, 2, 3]) expect(exclusif).not.toContain(n);
    const partiel = ligne({ ...base, pour_donneur_ordre: "en_partie" }, 1);
    expect(partiel.applicable).toBe(true);
    expect(partiel.note).toMatch(/donneur d'ordre/);
  });
});

describe("nouveaux entrants", () => {
  it("allège l'audit initial seulement", () => {
    expect(ligne({ categories: ["formation"], premiere_annee: true }, 24).amenagement).toMatch(/Processus/);
    expect(ligne({ categories: ["formation"], premiere_annee: true }, 32).amenagement).toMatch(/surveillance/);
    expect(ligne({ categories: ["formation"], premiere_annee: true }, 31).amenagement).toBeUndefined();
    expect(ligne({ categories: ["formation"], premiere_annee: true, type_audit: "surveillance" }, 24).amenagement).toBeUndefined();
  });
  it("garde l'exigence complète si l'indicateur vise aussi une catégorie déjà exercée", () => {
    const c = { categories: ["formation", "apprentissage"], nouvelles_categories: ["apprentissage"] } as Partial<Cadrage>;
    expect(ligne(c, 24).amenagement).toBeUndefined();
    expect(ligne(c, 14).amenagement).toMatch(/Processus/);
  });
});

describe("lireCadrage", () => {
  it("complète un cadrage vide ou illisible", () => {
    expect(lireCadrage(null)).toEqual(CADRAGE_VIDE);
    expect(lireCadrage({ categories: "x", type_audit: "autre", certifiante: "oui" })).toEqual(CADRAGE_VIDE);
  });
  it("retire les catégories inconnues et les nouveautés hors périmètre", () => {
    const c = lireCadrage({ categories: ["vae", "zzz", "formation"], nouvelles_categories: ["bilan", "vae"] });
    expect(c.categories).toEqual(["formation", "vae"]);
    expect(c.nouvelles_categories).toEqual(["vae"]);
  });
});
