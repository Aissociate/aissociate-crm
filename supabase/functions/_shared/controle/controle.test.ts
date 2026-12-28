import { describe, expect, it } from "vitest";
import { type ContexteLiens, extraireLiens, ipPrivee, type PagesSite, type Reseau, testerLien, verifierLiens, verifierPageSite } from "./liens.ts";
import { graviteDe, lireVerdict, MODELE_CONTROLE_DEFAUT, modeleControle, porteSurUnLien, relire } from "./verificateur.ts";
import { conclure, texteDuHtml } from "./controle_envoi.ts";

const INVENTE = "https://www.runformation.re/formations/creation-contenus-ia-rs6776";
const PAGES: PagesSite = { fixes: ["/", "/formations", "/studio/demarrer"], formations: ["creation-contenus-ia"], articles: ["mon-article"] };

const page = (corps: string, status = 200, entetes: Record<string, string> = {}) =>
  new Response(corps, { status, headers: { "content-type": "text/html", ...entetes } });
const reseau = (pages: Record<string, () => Response>, ips: Record<string, string[]> = {}): Reseau & { appels: string[] } => {
  const appels: string[] = [];
  return {
    appels,
    fetch: async (u) => { appels.push(u); const r = pages[u]; if (!r) throw new Error("injoignable"); return r(); },
    resoudre: async (h) => ips[h] ?? ["93.184.216.34"],
  };
};
const ctx = (r: Reseau, plus: Partial<ContexteLiens> = {}): ContexteLiens => ({ pages: PAGES, reseau: r, origine: "ia", hoteApi: "api.aissociate.re", sources: "", ...plus });

describe("extraireLiens", () => {
  it("retire la ponctuation, décode &amp; et dédoublonne", () => {
    expect(extraireLiens("Voir (https://a.fr/x). Et https://a.fr/x, puis https://b.fr/?a=1&amp;b=2 !")).toEqual(["https://a.fr/x", "https://b.fr/?a=1&b=2"]);
  });
  it("garde une parenthèse qui fait partie de l'adresse", () => {
    expect(extraireLiens("https://fr.wikipedia.org/wiki/Python_(langage)")).toEqual(["https://fr.wikipedia.org/wiki/Python_(langage)"]);
  });
  it("voit les adresses sans https, pas les e-mails", () => {
    expect(extraireLiens("www.runformation.re/x ou runformation.re, écrire à contact@aissociate.re")).toEqual(["https://www.runformation.re/x", "https://runformation.re"]);
  });
  it("n'invente pas de lien dans un texte ordinaire", () => {
    expect(extraireLiens("Prix : 1.489 €, le 12.01.2027 à 9h. Devis DV-2026-0035.pdf")).toEqual([]);
  });
});

describe("pages de notre site", () => {
  it("accepte les vraies pages, avec ou sans barre finale", () => {
    for (const p of ["", "/", "/formations/", "/formations/creation-contenus-ia", "/blog/mon-article", "/evaluation/abc123"]) {
      expect(verifierPageSite(`https://aissociate.re${p}`, PAGES)).toBeNull();
    }
  });
  it("refuse une page inventée, bien que le site réponde 200", () => {
    expect(verifierPageSite("https://aissociate.re/formations/creation-contenus-ia-rs6776", PAGES)).toMatchObject({ type: "lien_page_inconnue", forcable: false });
  });
  it("ne conclut pas quand le catalogue est illisible", () => {
    expect(verifierPageSite("https://aissociate.re/formations/x", { ...PAGES, formations: null })).toMatchObject({ type: "lien_incertain", forcable: true });
  });
});

describe("verifierLiens", () => {
  it("bloque sans recours le lien de l'incident (domaine en page de parking)", async () => {
    const r = reseau({ [INVENTE]: () => page("<title>Parked Domain name on Hostinger DNS system</title>") });
    const [p, ...reste] = await verifierLiens([`Détails de la formation : ${INVENTE}`], ctx(r));
    expect(reste).toEqual([]);
    expect(p).toMatchObject({ type: "lien_mort", gravite: "bloquant", forcable: false, extrait: INVENTE });
  });
  it("bloque un domaine inexistant et une page 404", async () => {
    const r = reseau({ "https://b.fr/x": () => page("", 404) }, { "a.fr": [] });
    expect((await verifierLiens(["https://a.fr https://b.fr/x"], ctx(r))).map((p) => p.type)).toEqual(["lien_mort", "lien_mort"]);
  });
  it("lien externe vivant : arrêté s'il vient de l'IA sans source, accepté si l'utilisateur l'a donné", async () => {
    const r = reseau({ "https://client.fr/": () => page("ok") });
    expect(await verifierLiens(["https://client.fr/"], ctx(r))).toMatchObject([{ type: "lien_non_source", forcable: true }]);
    expect(await verifierLiens(["https://client.fr/"], ctx(r, { sources: "Mets le lien client.fr" }))).toEqual([]);
    expect(await verifierLiens(["https://client.fr/"], ctx(r, { origine: "utilisateur" }))).toEqual([]);
  });
  it("un accès refusé aux robots n'est pas un lien mort", async () => {
    expect((await testerLien("https://x.fr/", reseau({ "https://x.fr/": () => page("", 403) }))).etat).toBe("ok");
  });
  it("n'appelle jamais une adresse interne, même après redirection", async () => {
    const r = reseau({ "https://x.fr/": () => page("", 302, { location: "http://interne.fr/admin" }) }, { "interne.fr": ["10.0.0.5"] });
    expect((await testerLien("https://x.fr/", r)).etat).toBe("incertain");
    expect(r.appels).toEqual(["https://x.fr/"]);
    expect(["127.0.0.1", "172.18.0.2", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1"].every(ipPrivee)).toBe(true);
    expect(["93.184.216.34", "2606:4700::1111"].some(ipPrivee)).toBe(false);
  });
  it("ne teste pas les fichiers de notre stockage ni la visio", async () => {
    const r = reseau({});
    expect(await verifierLiens(["https://api.aissociate.re/storage/v1/object/public/a.pdf https://meet.jit.si/salle"], ctx(r))).toEqual([]);
    expect(r.appels).toEqual([]);
  });
});

describe("Mon Compte Formation", () => {
  const FICHE = "https://www.moncompteformation.gouv.fr/espace-prive/html/#/formation/recherche/123_X-collectif/123_1650";
  it("lien collé par un membre de l'équipe : jamais arrêté", async () => {
    expect(await verifierLiens([FICHE], ctx(reseau({}), { origine: "utilisateur" }))).toEqual([]);
  });
  it("écrit par l'IA : arrêté sans source, accepté s'il vient des notes ou de la demande", async () => {
    expect(await verifierLiens([FICHE], ctx(reseau({})))).toMatchObject([{ type: "lien_non_source", forcable: true }]);
    expect(await verifierLiens([FICHE], ctx(reseau({}), { sources: `Lien individuel : ${FICHE}` }))).toEqual([]);
    expect(await verifierLiens(["https://www.moncompteformation.gouv.fr"], ctx(reseau({})))).toEqual([]);
  });
});

describe("relecture", () => {
  const message = { sujet: "Devis", texte: "Prix : 999 €", pieces: [], faits: "prix 1489", origine: "ia" as const };
  const ia = (contenu: string, status = 200) => {
    const envois: string[] = [];
    return { envois, apiKey: "k", modele: "m", fetch: (async (_u: unknown, i: RequestInit) => { envois.push(String(i.body)); return new Response(JSON.stringify({ choices: [{ message: { content: contenu } }] }), { status }); }) as typeof fetch };
  };
  it("rend les problèmes trouvés", async () => {
    const x = ia('Voici {bla} {"problemes":[{"type":"contredit","extrait":"999 €","explication":"Le catalogue dit 1489 €.","correction":"1489 €"}]}');
    expect(await relire(message, x)).toEqual([{ type: "contredit", gravite: "bloquant", forcable: true, extrait: "999 €", explication: "Le catalogue dit 1489 €.", correction: "1489 €" }]);
    expect(x.envois[0]).toContain("prix 1489");
  });
  it("un lien incohérent alerte sans arrêter, même si le modèle le dit « contredit »", async () => {
    const lien = "https://www.moncompteformation.gouv.fr/espace-prive/html/#/formation/recherche/123_X-collectif/123_1650";
    for (const type of ["lien_incoherent", "contredit", "invente"]) {
      const c = conclure(await relire(message, ia(JSON.stringify({ problemes: [{ type, extrait: lien, explication: "Autre formule." }] }))));
      expect(c).toMatchObject({ ok: true, problemes: [{ type: "lien_incoherent", gravite: "avertissement" }] });
    }
    // Une erreur de prix reste bloquante, même à côté d'un lien.
    expect(porteSurUnLien(`La formation individuelle coûte 999 € au lieu du tarif habituel : ${lien}`)).toBe(false);
  });
  it("transmet les notes internes, et rien quand il n'y en a pas", async () => {
    const x = ia('{"problemes":[]}');
    await relire({ ...message, notes: "Le samedi, autre salle." }, x);
    await relire({ ...message, notes: " " }, x);
    expect(x.envois[0]).toContain("Le samedi, autre salle.");
    expect(x.envois[1]).not.toContain("NOTES INTERNES DE LA DIRECTION");
  });
  it("ne laisse JAMAIS passer quand le contrôle échoue", async () => {
    for (const x of [ia("Tout va bien !"), ia("", 500), { ...ia(""), apiKey: "" }, { ...ia(""), fetch: (async () => { throw new Error("réseau"); }) as typeof fetch }]) {
      const c = conclure(await relire(message, x));
      expect(c.ok).toBe(false);
      expect(c.forcable).toBe(true);
    }
  });
  it("laisse passer un message sans problème", async () => {
    expect(conclure(await relire(message, ia('{"problemes":[]}'))).ok).toBe(true);
  });
  it("un humain peut savoir ce que le CRM ignore", () => {
    expect([graviteDe("invente", "ia"), graviteDe("invente", "utilisateur"), graviteDe("contredit", "utilisateur"), graviteDe("non_verifiable", "ia")])
      .toEqual(["bloquant", "avertissement", "bloquant", "avertissement"]);
  });
  it("le contrôleur n'utilise jamais le modèle du rédacteur", () => {
    expect(modeleControle({})).toBe(MODELE_CONTROLE_DEFAUT);
    expect(modeleControle({ model_agent: "x/y", model_controle: "x/y" })).toBe(MODELE_CONTROLE_DEFAUT);
    expect(modeleControle({ model_agent: MODELE_CONTROLE_DEFAUT })).not.toBe(MODELE_CONTROLE_DEFAUT);
  });
  it("lit un verdict entouré de texte, refuse le reste", () => {
    expect(lireVerdict('<think>{"problemes":[1]}</think>{"problemes":[]}')).toEqual([]);
    expect(lireVerdict("rien")).toBeNull();
  });
  it("un seul blocage définitif interdit de passer outre", () => {
    const b = { type: "lien_mort", gravite: "bloquant", forcable: false, extrait: "", explication: "" } as const;
    expect(conclure([b, { ...b, forcable: true }])).toMatchObject({ ok: false, forcable: false });
  });
  it("texteDuHtml garde le texte lisible", () => {
    expect(texteDuHtml("<style>a{}</style><p>Bonjour&nbsp;L&amp;B</p><p>Fin</p>")).toBe("Bonjour L&B\n Fin");
  });
});
