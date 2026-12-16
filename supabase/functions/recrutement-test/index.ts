// Fonction serveur publique — résultat du test « Commercial indépendant – Agents IA »
// (/recrutement/ et /affiliation/test ; ce dernier n'envoie pas de code dossier).
//
// La page du test (public/recrutement/index.html) envoie ici, à la fin du test,
// le profil du candidat, le rapport calculé dans le navigateur et le code dossier.
// Le candidat arrive dans la table `candidats` (offre « Commercial indépendant –
// Agents IA »), avec le rapport complet dans `metadata.test_commercial`, et la
// direction reçoit une notification. Il apparaît dans Conseillers > Candidats.
//
// Le score est calculé par la page : il reste vérifiable en collant le code
// dossier dans l'espace recruteur (/recrutement/#recruteur).
// Si le candidat repasse le test avec la même adresse, le rapport est remplacé
// mais son statut (présélection, retenu…) est conservé.
//
// POST JSON { profil, rapport, code } → { ok: true } ou { erreur, code }.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { enTetesCors, reponseJson } from "../_shared/http.ts";

const corsHeaders = enTetesCors();
const json = reponseJson(corsHeaders);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OFFRE = "Commercial indépendant – Agents IA";
const TAILLE_MAX = 200_000;

const txt = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const ligne = (v: unknown, max: number) => txt(v, max).replace(/\s+/g, " ");
const nombre = (v: unknown, min: number, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};
const liste = <T>(v: unknown, max: number, f: (x: Record<string, unknown>) => T): T[] =>
  Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === "object").map((x) => f(x as Record<string, unknown>)) : [];

/** Rapport nettoyé : seules les rubriques connues, textes bornés. */
function rapportPropre(r: Record<string, unknown>, code: string) {
  const parts = (r.parts ?? {}) as Record<string, unknown>;
  const cls = ["good", "warn", "bad"].includes(String(r.cls)) ? String(r.cls) : "bad";
  return {
    version: 1,
    global: nombre(r.global, 0, 100),
    verdict: ligne(r.verdict, 80),
    cls,
    ko: liste(r.ko, 10, (x) => ligne(x.texte, 200)).filter(Boolean),
    parts: { sjt: nombre(parts.sjt, 0, 55), calc: nombre(parts.calc, 0, 15), prof: nombre(parts.prof, 0, 30) },
    competences: liste(r.competences, 12, (x) => ({ libelle: ligne(x.libelle, 80), pct: nombre(x.pct, 0, 100) })),
    a_creuser: liste(r.a_creuser, 4, (x) => ({ libelle: ligne(x.libelle, 80), question: ligne(x.question, 400) })),
    situations: liste(r.situations, 30, (x) => ({
      competence: ligne(x.competence, 80), question: ligne(x.question, 600), reponse: ligne(x.reponse, 600),
      attendu: ligne(x.attendu, 600), points: nombre(x.points, 0, 3),
    })),
    calculs: liste(r.calculs, 10, (x) => ({
      question: ligne(x.question, 400), reponse: ligne(x.reponse, 40), attendu: ligne(x.attendu, 60), ok: x.ok === true,
    })),
    profil_declare: liste(r.profil_declare, 15, (x) => ({ question: ligne(x.question, 300), reponse: ligne(x.reponse, 300), points: nombre(x.points, 0, 100) })),
    ecrites: liste(r.ecrites, 6, (x) => ({ question: ligne(x.question, 400), reponse: txt(x.reponse, 4000) })),
    duree_ms: nombre(r.duree_ms, 0, 24 * 3600_000),
    passe_le: new Date(nombre(r.passe_le, 0, 8.64e15) || Date.now()).toISOString(),
    code: code.slice(0, 60_000),
    recu_le: new Date().toISOString(),
  };
}

async function offreId(sb: SupabaseClient): Promise<string | null> {
  const { data } = await sb.from("offres_recrutement").select("id").eq("titre", OFFRE).maybeSingle();
  if (data?.id) return data.id;
  const ins = await sb.from("offres_recrutement").insert({ titre: OFFRE, statut: "ouverte" }).select("id").single();
  return ins.data?.id ?? null;
}

/** Notification in-app à la direction (administrateurs, directeurs commerciaux). */
async function prevenirDirection(sb: SupabaseClient, id: string, nom: string, global: number, verdict: string) {
  try {
    const { data: profils } = await sb.from("profiles").select("id, role, is_admin, actif, approved");
    const cibles = (profils ?? []).filter((p) => p.actif !== false && p.approved !== false && (p.is_admin || p.role === "admin" || p.role === "directeur_commercial"));
    if (!cibles.length) return;
    const { error } = await sb.from("notifications").insert(cibles.map((p) => ({
      user_id: p.id, type: "info", titre: `Test de recrutement : ${nom}`,
      corps: `${global}/100 — ${verdict}`,
      lien: `/conseillers?onglet=candidats&candidat=${id}`,
      dedupe_key: `test-recrutement-${id}-${Date.now()}`,
    })));
    if (error) console.error("[recrutement-test] notification non créée :", error.message);
  } catch (e) { console.error("[recrutement-test] notification non créée :", e instanceof Error ? e.message : e); }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  try {
    const brut = await req.text();
    if (brut.length > TAILLE_MAX) return json({ erreur: "Dossier trop volumineux.", code: "trop_gros" });
    const c = JSON.parse(brut || "{}") as Record<string, unknown>;
    const P = (c.profil ?? {}) as Record<string, unknown>;
    const email = ligne(P.email, 200).toLowerCase();
    const nom = ligne(P.nom, 100), prenom = ligne(P.prenom, 100);
    if (!EMAIL.test(email)) return json({ erreur: "Adresse e-mail invalide.", code: "email" });
    if (!nom && !prenom) return json({ erreur: "Nom manquant.", code: "nom" });
    if (!c.rapport || typeof c.rapport !== "object") return json({ erreur: "Rapport manquant.", code: "rapport" });

    const rapport = { ...rapportPropre(c.rapport as Record<string, unknown>, txt(c.code, 60_000)), linkedin: ligne(P.linkedin, 300) || null };
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const externalId = `test-recrutement:${email}`;

    const { data: existant } = await sb.from("candidats").select("id, metadata").eq("external_id", externalId).maybeSingle();
    const commun = {
      nom: nom || prenom, prenom: nom ? prenom || null : null, email,
      telephone: ligne(P.tel, 40) || null, ville: ligne(P.commune, 120) || null,
      score: rapport.global, rgpd_consent: true,
    };
    let id: string;
    if (existant?.id) {
      const metadata = { ...((existant.metadata as Record<string, unknown>) ?? {}), test_commercial: rapport };
      const { error } = await sb.from("candidats").update({ ...commun, metadata }).eq("id", existant.id);
      if (error) throw new Error(error.message);
      id = existant.id;
    } else {
      const { data, error } = await sb.from("candidats").insert({
        ...commun, external_id: externalId, offre_id: await offreId(sb), statut: "recu",
        metadata: { test_commercial: rapport },
      }).select("id").single();
      if (error) throw new Error(error.message);
      id = data.id;
    }
    await prevenirDirection(sb, id, `${prenom} ${nom}`.trim(), rapport.global, rapport.verdict);
    return json({ ok: true });
  } catch (e) {
    console.error("[recrutement-test]", e instanceof Error ? e.message : e);
    return json({ erreur: "Enregistrement impossible pour le moment.", code: "serveur" });
  }
});
