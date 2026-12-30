// Conversion exécutée pour de vrai (photon-node) sur de petits fichiers WebP.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { enTeteWebp, formatImage, preparerMedias, reseauxRefusant, webpEnJpeg } from "./images_reseaux.ts";
import { executerAction, verifierAction, type ActionLivrable } from "./outils.ts";
import { PhotonImage } from "@silvia-odwyer/photon-node";

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const texte = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const WEBP = b64("UklGRjoAAABXRUJQVlA4IC4AAACQAQCdASoQABAAAsBMJaACdLoAA5gA/u52f/FtI6FTq/+2h/+tD/9aH/SgAAAA"); // 16 x 16, avec perte
const SANS_PERTE = b64("UklGRhwAAABXRUJQVlA4TA8AAAAvD8ACAAcQUf/+ByKi/wEA"); // 16 x 12
const TRANSPARENT = b64("UklGRhoAAABXRUJQVlA4TA0AAAAvB8ABEAcQERGIiP4HAA=="); // 8 x 8, noir entièrement transparent
const ANIME = b64("UklGRgABAABXRUJQVlA4WAoAAAACAAAADwAADwAAQU5JTQYAAAD/////AQBBTk1GdAAAAAAAAAAAAA8AAA8AAPQBAAJWUDggXAAAANABAJ0BKhAAEAAJAKwlsAJ0AOyY3ggAAP6l9DRjQKM16scZujEzQEkFGhY70FdiJGqAdq8GSuo535kOsY+eSaAdAZIXj1/mCZiAlBbhudxSmjGiQjm2Py0ROlAAQU5NRlgAAAAAAAAAAAAIAAAKAAD0AQAAVlA4IEAAAAC0AQCdASoJAAsAAACsJbACdADbICaAAP6l82UDdE18UQnD1ntOneoD1DUEN7wp8jhiyo1bw2gKnnx+rMAmbcAA");
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GIF = texte("GIF89a......");
const MP4 = texte("\0\0\0\x18ftypisom....");

type Visuel = { type?: string; statut?: string; chemin: string | null; octets?: Uint8Array };
/** Faux espace : visuels enregistrés, stockage qui garde ce qu'on y dépose. */
function faux(visuels: Record<string, Visuel> = {}) {
  const depots: Record<string, Uint8Array> = {};
  const sb = {
    from: () => {
      let id = "";
      const q = {
        select: () => q, eq: (c: string, v: string) => { if (c === "id") id = v; return q; },
        maybeSingle: async () => ({ data: visuels[id] ? { type: "image", statut: "pret", ...visuels[id] } : null }),
      };
      return q;
    },
    storage: { from: () => ({
      download: async (c: string) => {
        const o = Object.values(visuels).find((v) => v.chemin === c)?.octets;
        return { data: o ? new Blob([o as Uint8Array<ArrayBuffer>]) : null };
      },
      upload: async (c: string, o: Uint8Array) => { depots[c] = o; return { error: null }; },
      createSignedUrl: async (c: string) => ({ data: { signedUrl: `https://stock/${c}` } }),
    }) },
  } as unknown as SupabaseClient;
  return { sb, depots };
}
const servir = (fichiers: Record<string, Uint8Array>) => vi.stubGlobal("fetch", vi.fn(async (u: string) => {
  const o = fichiers[String(u)];
  return o ? new Response(o as Uint8Array<ArrayBuffer>) : new Response("non", { status: 404 });
}));
const pour = (...reseaux: string[]) => reseaux.map((reseau, i) => ({ id: `c${i}`, nom: "Démo", reseau })) as never;
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("format réel d'une image", () => {
  it("se lit dans les octets", () => {
    expect([WEBP, SANS_PERTE, ANIME, JPEG, PNG, GIF, MP4].map(formatImage)).toEqual(["webp", "webp", "webp", "jpeg", "png", "gif", null]);
    expect(formatImage(texte("\0\0\0\x18ftypavif"))).toBe("avif");
    expect(formatImage(texte("\0\0\0\x18ftypheic"))).toBe("heic");
    expect(formatImage(texte('<?xml version="1.0"?><svg xmlns="x">'))).toBe("svg");
    expect(formatImage(texte("<!doctype html><html>"))).toBeNull();
    expect(formatImage(new Uint8Array(0))).toBeNull();
  });
  it("lit taille et animation d'un WebP", () => {
    expect(enTeteWebp(WEBP)).toEqual({ largeur: 16, hauteur: 16, anime: false });
    expect(enTeteWebp(SANS_PERTE)).toEqual({ largeur: 16, hauteur: 12, anime: false });
    expect(enTeteWebp(ANIME)).toMatchObject({ largeur: 16, hauteur: 16, anime: true });
  });
  it("sait quels réseaux refusent le WebP", () => {
    expect(reseauxRefusant("webp", ["instagram", "threads", "linkedin", "facebook", "googlebusiness", "tiktok", "pinterest", "twitter"]))
      .toEqual(["instagram", "threads", "linkedin"]);
  });
});

describe("WebP en JPG", () => {
  it("garde la taille, avec ou sans perte", async () => {
    for (const [o, l, h] of [[WEBP, 16, 16], [SANS_PERTE, 16, 12]] as const) {
      const j = await webpEnJpeg(o);
      expect(formatImage(j)).toBe("jpeg");
      const i = PhotonImage.new_from_byteslice(j);
      expect([i.get_width(), i.get_height()]).toEqual([l, h]);
    }
  });
  it("pose la transparence sur du blanc, pas sur du noir", async () => {
    const px = PhotonImage.new_from_byteslice(await webpEnJpeg(TRANSPARENT)).get_raw_pixels();
    expect(Math.min(...px)).toBeGreaterThan(250);
  });
});

describe("médias d'une publication", () => {
  it("visuel déjà enregistré en WebP, même nommé .png : part en JPG", async () => {
    const f = faux({ v1: { chemin: "w1/v1.png", octets: WEBP } });
    const r = await preparerMedias(f.sb, "w1", { comptes: pour("instagram"), visuels: [{ id: "v1", type: "image" }] });
    expect(r).toEqual({ medias: ["https://stock/w1/publication/v1.jpg"] });
    expect(formatImage(f.depots["w1/publication/v1.jpg"])).toBe("jpeg");
  });
  it("carrousel mêlé : seules les images refusées sont converties, l'ordre est gardé", async () => {
    servir({ "https://x.fr/a.jpg": JPEG, "https://x.fr/b.jpg": WEBP, "https://x.fr/v.mp4": MP4 });
    const f = faux({ v1: { chemin: "w1/v1.webp", octets: WEBP }, v2: { chemin: "w1/v2.png", octets: PNG }, v3: { type: "video", chemin: "w1/v3.mp4" } });
    const r = await preparerMedias(f.sb, "w1", {
      comptes: pour("facebook", "instagram"), medias: ["https://x.fr/a.jpg", "https://x.fr/b.jpg", "https://x.fr/v.mp4"],
      visuels: [{ id: "v1", type: "image" }, { id: "v2", type: "image" }, { id: "v3", type: "video" }],
    });
    expect(r).toEqual({ medias: [
      "https://x.fr/a.jpg", expect.stringMatching(/^https:\/\/stock\/w1\/publication\/[0-9a-f]{32}\.jpg$/), "https://x.fr/v.mp4",
      "https://stock/w1/publication/v1.jpg", "https://stock/w1/v2.png", "https://stock/w1/v3.mp4",
    ] });
    expect(Object.keys(f.depots)).toHaveLength(2);
  });
  it("laisse le WebP aux réseaux qui l'acceptent", async () => {
    const f = faux({ v1: { chemin: "w1/v1.webp", octets: WEBP } });
    expect(await preparerMedias(f.sb, "w1", { comptes: pour("tiktok", "pinterest"), visuels: [{ id: "v1", type: "image" }] })).toEqual({ medias: ["https://stock/w1/v1.webp"] });
    expect(f.depots).toEqual({});
  });
  it("adresse illisible d'ici : transmise telle quelle", async () => {
    servir({});
    expect(await preparerMedias(faux().sb, "w1", { comptes: pour("instagram"), medias: ["https://x.fr/absent.jpg"] })).toEqual({ medias: ["https://x.fr/absent.jpg"] });
  });
  it("explique en français ce qui ne peut pas être converti", async () => {
    servir({ "https://x.fr/a.jpg": JPEG, "https://x.fr/b.webp": ANIME, "https://x.fr/c.gif": GIF, "https://x.fr/d.webp": WEBP.slice(0, 40) });
    const essai = (medias: string[], ...r: string[]) => preparerMedias(faux().sb, "w1", { comptes: pour(...r), medias }, { controle: true });
    expect(await essai(["https://x.fr/a.jpg", "https://x.fr/b.webp"], "instagram")).toEqual({
      erreur: "L'image n° 2 est au format WebP, qu'Instagram n'accepte pas, et elle n'a pas pu être convertie : elle est animée. Remplacez-la par une image JPG ou PNG.",
    });
    expect(await essai(["https://x.fr/c.gif"], "instagram", "threads")).toEqual({
      erreur: "L'image est au format GIF, qu'Instagram et Threads n'acceptent pas. Remplacez-la par une image JPG ou PNG.",
    });
    expect(await essai(["https://x.fr/d.webp"], "instagram")).toMatchObject({ erreur: expect.stringContaining("abîmé") });
  });
  it("le contrôle n'enregistre rien et distingue un visuel encore en création", async () => {
    const f = faux({ v1: { chemin: "w1/v1.webp", octets: WEBP }, v2: { statut: "en_cours", chemin: null } });
    expect(await preparerMedias(f.sb, "w1", { comptes: pour("instagram"), visuels: [{ id: "v1", type: "image" }] }, { controle: true })).not.toHaveProperty("erreur");
    expect(f.depots).toEqual({});
    expect(await preparerMedias(f.sb, "w1", { comptes: pour("instagram"), visuels: [{ id: "v2", type: "image" }] }, { controle: true })).toMatchObject({ attendre: true });
  });
});

describe("publication validée", () => {
  const action: ActionLivrable = { type: "reseaux_publier", texte: "Le Stage est gratuit.", comptes: pour("instagram"), visuels: [{ id: "v1", type: "image" }] };
  it("envoie à Zernio le lien du JPG, pas celui du WebP", async () => {
    vi.stubGlobal("Deno", { env: { get: () => "cle" } });
    const envois: { mediaItems?: unknown }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (u.includes("/profiles")) return Response.json({ profiles: [{ _id: "p1", externalId: "w-pub" }] });
      if (u.includes("/accounts")) return Response.json({ accounts: [{ _id: "c0", platform: "instagram", profileId: "p1", username: "demo" }] });
      envois.push(JSON.parse(String(init?.body)));
      return Response.json({ post: { _id: "post1", status: "published", platforms: [] } });
    }));
    const f = faux({ v1: { chemin: "w-pub/v1.webp", octets: WEBP } });
    expect(await executerAction(f.sb, "w-pub", action)).toMatchObject({ ok: true, id: "post1" });
    expect(envois).toHaveLength(1);
    expect(envois[0].mediaItems).toEqual([{ url: "https://stock/w-pub/publication/v1.jpg" }]);
  });
  it("une image impossible à convertir est signalée avant la validation", async () => {
    expect(await verifierAction(faux({ v1: { chemin: "w1/v1.webp", octets: ANIME } }).sb, "w1", action)).toContain("animée");
    expect(await verifierAction(faux({ v1: { chemin: "w1/v1.webp", octets: WEBP } }).sb, "w1", action)).toBeNull();
  });
});
