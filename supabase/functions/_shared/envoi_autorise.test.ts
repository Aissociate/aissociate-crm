import { describe, expect, it, vi } from "vitest";
import { cleServiceConfirmee, controlerAppelant, controlerPieces, type ProfilCrm, urlDuStockage } from "./envoi_autorise.ts";

const API = "https://api.aissociate.re";
const SERVICE = "cle.de.service";

/** Seul « jeton.utilisateur » correspond à un compte ; la clé anon n'en a pas. */
const controle = (authorization: string | null, profil: ProfilCrm | null = null, cleService: string | undefined = SERVICE) =>
  controlerAppelant(authorization, {
    cleService,
    utilisateur: (j) => Promise.resolve(j === "jeton.utilisateur" ? "u1" : null),
    profil: () => Promise.resolve(profil),
  });

describe("controlerAppelant", () => {
  it("refuse (401) sans jeton, avec la clé anon ou un jeton inconnu", async () => {
    for (const a of [null, "", "Bearer ", "jeton.utilisateur", "Bearer cle.anon", "Bearer undefined"]) {
      expect(await controle(a), String(a)).toMatchObject({ ok: false, statut: 401 });
    }
  });

  it("accepte la clé de service sans chercher d'utilisateur", async () => {
    const utilisateur = vi.fn();
    expect(await controlerAppelant(`Bearer ${SERVICE}`, { cleService: SERVICE, utilisateur, profil: vi.fn() }))
      .toEqual({ ok: true, appelant: "service" });
    expect(utilisateur).not.toHaveBeenCalled();
  });

  it("n'ouvre rien si la clé de service manque dans la configuration", async () => {
    expect(await controlerAppelant("Bearer undefined", { cleService: undefined, utilisateur: () => Promise.resolve(null), profil: vi.fn() }))
      .toMatchObject({ ok: false, statut: 401 });
  });

  it("accepte un utilisateur actif et approuvé, ou un administrateur actif", async () => {
    for (const p of [
      { role: "conseiller", actif: true, approved: true },
      { role: "admin", actif: true, approved: false },
      { role: "conseiller", is_admin: true, actif: true, approved: false },
    ]) expect(await controle("Bearer jeton.utilisateur", p)).toEqual({ ok: true, appelant: "utilisateur" });
  });

  it("refuse (403) un compte sans profil, désactivé ou non approuvé", async () => {
    for (const p of [
      null,
      {},
      { role: "conseiller", actif: true, approved: false },
      { role: "conseiller", actif: false, approved: true },
      { role: "admin", is_admin: true, actif: false, approved: true },
    ]) expect(await controle("Bearer jeton.utilisateur", p)).toMatchObject({ ok: false, statut: 403 });
  });
});

describe("urlDuStockage", () => {
  it("accepte les fichiers publics et les liens signés de notre stockage", () => {
    for (const u of [
      `${API}/storage/v1/object/public/documents/3f2a.pdf`,
      `${API}/storage/v1/object/sign/qualiopi/session/attestation.pdf?token=a.b.c`,
    ]) expect(urlDuStockage(u, API)).toBe(u);
    expect(urlDuStockage(`${API}/storage/v1/object/public/documents/mon plan é.pdf`, `${API}/`))
      .toBe(`${API}/storage/v1/object/public/documents/mon%20plan%20%C3%A9.pdf`);
  });

  it("refuse fichiers locaux, adresses internes, autres sites et autres routes de l'API", () => {
    for (const u of [
      "/etc/passwd", "file:///etc/passwd", "session/attestation.pdf", "", "data:text/plain;base64,QQ==",
      "http://127.0.0.1:3000/storage/v1/object/public/documents/a.pdf",
      "http://aissociate-functions:8000/_health",
      "http://api.aissociate.re/storage/v1/object/public/documents/a.pdf",
      "https://exemple.re/storage/v1/object/public/documents/a.pdf",
      "https://api.aissociate.re.exemple.re/storage/v1/object/public/documents/a.pdf",
      "https://api.aissociate.re@exemple.re/storage/v1/object/public/documents/a.pdf",
      "https://moi:secret@api.aissociate.re/storage/v1/object/public/documents/a.pdf",
      "https://api.aissociate.re:8443/storage/v1/object/public/documents/a.pdf",
      `${API}/rest/v1/contacts`,
      `${API}/storage/v1/object/public/documents/`,
      `${API}/storage/v1/object/public/../../../../rest/v1/contacts`,
      `${API}/storage/v1/object/public/%2e%2e/%2e%2e/%2e%2e/%2e%2e/rest/v1/contacts`,
    ]) expect(urlDuStockage(u, API), u).toBeNull();
  });
});

describe("controlerPieces", () => {
  const url = `${API}/storage/v1/object/public/documents/a.pdf`;
  const ics = `data:text/calendar;charset=utf-8;base64,${btoa("BEGIN:VCALENDAR")}`;

  it("convertit les pièces, ignore celles sans URL et nomme celles sans nom", () => {
    expect(controlerPieces(undefined, { baseApi: API, service: false })).toEqual({ ok: true, pieces: [] });
    expect(controlerPieces([{ filename: "Plan.pdf", url }, { url }, { filename: "vide" }, null], { baseApi: API, service: false }))
      .toEqual({ ok: true, pieces: [{ filename: "Plan.pdf", path: url }, { filename: "piece-jointe", path: url }] });
  });

  it("bloque tout l'envoi dès qu'une pièce est refusée, en la nommant", () => {
    const r = controlerPieces([{ filename: "ok.pdf", url }, { filename: "Lien externe", url: "https://exemple.re/a.pdf" }], { baseApi: API, service: true });
    expect(r).toMatchObject({ ok: false, erreur: expect.stringContaining("Lien externe") });
    for (const x of ["texte", { url }, [{ url: { path: "/etc/passwd" } }]]) {
      expect(controlerPieces(x, { baseApi: API, service: true }).ok).toBe(false);
    }
  });

  it("n'accepte l'invitation d'agenda intégrée (demo-rdv) que d'une fonction serveur", () => {
    const pieces = [{ filename: "demo-studio-ia.ics", url: ics }];
    expect(controlerPieces(pieces, { baseApi: API, service: true })).toEqual({ ok: true, pieces: [{ filename: "demo-studio-ia.ics", path: ics }] });
    expect(controlerPieces(pieces, { baseApi: API, service: false }).ok).toBe(false);
    expect(controlerPieces([{ url: ics.replace("calendar", "html") }], { baseApi: API, service: true }).ok).toBe(false);
  });
});

describe("cleServiceConfirmee", () => {
  const jeton = (role: string) => `e30.${btoa(JSON.stringify({ role }))}.sig`;

  it("rend le jeton de service dont la signature est confirmée", async () => {
    expect(await cleServiceConfirmee(`Bearer ${jeton("service_role")}`, () => Promise.resolve(true))).toBe(jeton("service_role"));
  });

  it("refuse un jeton de service forgé, ou dont la vérification échoue", async () => {
    const a = `Bearer ${jeton("service_role")}`;
    expect(await cleServiceConfirmee(a, () => Promise.resolve(false))).toBeUndefined();
    expect(await cleServiceConfirmee(a, () => Promise.reject(new Error("réseau")))).toBeUndefined();
  });

  it("refuse la clé publique et l'absence de jeton, sans interroger l'API", async () => {
    const verif = vi.fn();
    for (const a of [null, "", "Bearer illisible", `Bearer ${jeton("anon")}`, `Bearer ${jeton("authenticated")}`]) {
      expect(await cleServiceConfirmee(a, verif), String(a)).toBeUndefined();
    }
    expect(verif).not.toHaveBeenCalled();
  });
});
