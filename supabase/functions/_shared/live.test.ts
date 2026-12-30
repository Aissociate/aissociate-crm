import { afterEach, describe, expect, it, vi } from "vitest";
import { consigneLive, creerSessionLive, modeleLive, parolesExactes } from "./live.ts";
import { messagePourAgent } from "../../../src/lib/protocoleDuplex.ts";

afterEach(() => vi.unstubAllGlobals());

const rep = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status });

describe("modeleLive", () => {
  it("n'accepte que les modèles du protocole", () => {
    expect(modeleLive("gemini-live-1")).toBe("gemini-live-1");
    expect(modeleLive("models/gemini-live-1")).toBe("gemini-live-1");
    for (const m of ["", null, "gemini-4-hydrogen", "gemini-4-live", "gemini-live-1/../x"]) expect(modeleLive(m)).toBe("gemini-live-duplex-1");
  });
});

describe("creerSessionLive", () => {
  it("ne renvoie que l'identifiant et le jeton, jamais la clé", async () => {
    const appels: [string, RequestInit][] = [];
    vi.stubGlobal("fetch", async (u: string, o: RequestInit) => {
      appels.push([u, o]);
      return appels.length === 1 ? rep({ id: "abc" }) : rep({ auth_token: "auth_tokens/j", expires_at: "x" });
    });
    const r = await creerSessionLive({ cle: "SECRET", fiche: "Jean Martin" });
    expect(r).toEqual({ ok: true, session: { id: "abc", jeton: "auth_tokens/j", modele: "gemini-live-duplex-1" } });
    expect(JSON.stringify(r)).not.toContain("SECRET");
    expect(appels.map(([u]) => u).join()).not.toContain("SECRET");
    const corps = JSON.parse(String(appels[0][1].body));
    expect(corps.store).toBe(false);
    expect(corps.generation_config.speech_config).toEqual([{ language: "fr-FR" }]);
    expect(corps.system_instruction).toContain("Jean Martin");
    expect(appels[1][0]).toMatch(/\/interactions\/abc\/auth_tokens$/);
  });
  it("explique un refus sans recopier la réponse de Google", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => rep({ error: { message: "détail interne" } }, 403));
    expect(await creerSessionLive({ cle: "x" })).toEqual({ ok: false, erreur: "Voix en direct indisponible : clé Gemini refusée." });
  });
  it("échoue proprement si le jeton manque", async () => {
    vi.stubGlobal("fetch", async () => rep({ id: "abc" }));
    expect((await creerSessionLive({ cle: "x" })).ok).toBe(false);
  });
});

it("consigne : fiche ramenée à une ligne courte", () => {
  const l = consigneLive(`A\nB ${"x".repeat(500)}`).split("\n").at(-1)!;
  expect(l).toContain("« A B x");
  expect(l.length).toBeLessThan(220);
});

describe("parolesExactes", () => {
  it("retient les paroles, pas la reformulation du modèle vocal", () => {
    expect(parolesExactes(messagePourAgent("Devis à 900 euros pour Payet", "fais un devis pour Payet"))).toBe("fais un devis pour Payet");
  });
  it("laisse un message ordinaire intact", () => {
    expect(parolesExactes("Bonjour [note]")).toBe("Bonjour [note]");
    expect(parolesExactes(messagePourAgent("Mes relances", ""))).toBe("Mes relances");
  });
});
