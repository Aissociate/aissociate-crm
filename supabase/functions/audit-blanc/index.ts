// Fonction serveur de l'audit blanc Qualiopi, côté direction.
// Toutes les données du lot 2 passent par ici : les tables ne sont pas ouvertes à l'API.
//
//   charger {auditId}                                  → pièces, avis, dépôts, journal, dépense
//   deposer (multipart : auditId, indicateurs, fichier)
//   pieces_crm {auditId} | rattacher {auditId, cle}    → Aissociate seulement
//   ouvrir | modifier_preuve | relire_preuve | supprimer_preuve {auditId, preuveId, …}
//   evaluer {auditId, indicateurs?} | reprendre {auditId}
//   declarer {auditId, indicateur, texte} | valider {auditId, indicateur, avis, motif}
//   historique {auditId, indicateur}
//   accord {auditId, date} | inviter {auditId, nom, email, jours} | revoquer {auditId, depotId}
//   plafond {auditId, montant} | cloturer {auditId}
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { enTetesCors, reponseJson } from "../_shared/http.ts";
import { construireGrille, lireCadrage } from "../_shared/qualiopi_referentiel.ts";
import { TAILLE_MAX } from "../_shared/audit/fichiers.ts";
import { chargerAudit, enregistrerPiece, envoyerEmail, htmlSur, journaliser, lireCorps, nouveauJeton, sha256, supprimerPiece, type AuditCourant } from "../_shared/audit/pieces.ts";
import { bilan, dateIso, motifIrrecevable, numeros, refusValidation, type Avis, type Lecture } from "../_shared/audit/regles.ts";
import { BUCKET, enFond, jourReunion, reprendre, signalerNouveaute, traiter } from "../_shared/audit/travaux.ts";

const corsHeaders = enTetesCors();
const json = reponseJson(corsHeaders);

const SITE = (Deno.env.get("APP_URL") || "https://aissociate.re").replace(/\/+$/, "");
const CONSERVATION_MOIS = 12;
const CHAMPS_PREUVE = "id, audit_id, depot_id, origine, source, nom, mime, taille, indicateurs, lecture_etat, lecture, lecture_erreur, a_remplacer, created_at";
class Refus extends Error {
  constructor(message: string, public statut = 400) { super(message); }
}
const verifier = (error: { message: string } | null) => { if (error) throw new Error(error.message); };

async function charger(sb: SupabaseClient, audit: AuditCourant) {
  const [a, preuves, evaluations, depots, journal] = await Promise.all([
    sb.from("audits_blancs").select("etat, cout_ia, plafond_ia, evaluation_commencee_le, valide_le, purge_le, purge_faite_le").eq("id", audit.id).single(),
    sb.from("audit_preuves").select(CHAMPS_PREUVE).eq("audit_id", audit.id).order("created_at", { ascending: false }),
    sb.from("audit_evaluations").select("*").eq("audit_id", audit.id).order("indicateur"),
    // Jamais les empreintes de jeton ou de code.
    sb.from("audit_depots").select("id, nom, email, expire_le, revoque_le, dernier_acces_le, created_at").eq("audit_id", audit.id).order("created_at", { ascending: false }),
    sb.from("audit_journal").select("id, action, detail, depot_id, created_at, profiles(prenom, nom)").eq("audit_id", audit.id).order("id", { ascending: false }).limit(60),
  ]);
  for (const r of [a, preuves, evaluations, depots, journal]) verifier(r.error);
  return {
    audit: a.data, organisme: audit.audit_organismes, preuves: preuves.data, evaluations: evaluations.data, depots: depots.data, journal: journal.data,
    bilan: bilan(lireCadrage(audit.cadrage), evaluations.data ?? []),
  };
}

// ── Pièces déjà présentes dans le CRM (Aissociate seulement) ─────────────────
type SourceCrm = { cle: string; nom: string; origine: string; indicateurs: number[]; bucket: string; chemin: string };

/** Fichier d'un de nos buckets ; un lien vers un site tiers n'est jamais téléchargé. */
function fichierLocal(valeur: string, bucket: string): string | null {
  if (!/^https?:\/\//i.test(valeur)) return valeur;
  const base = `${Deno.env.get("SUPABASE_URL")!.replace(/\/+$/, "")}/storage/v1/object/public/${bucket}/`;
  return valeur.startsWith(base) ? decodeURIComponent(valeur.slice(base.length).split(/[?#]/)[0]) : null;
}

async function piecesCrm(rls: SupabaseClient): Promise<SourceCrm[]> {
  const [docs, liens, dossier] = await Promise.all([
    rls.from("documents").select("id, titre, categorie, fichier_url").not("fichier_url", "is", null).order("created_at", { ascending: false }).limit(300),
    rls.from("qualiopi_preuves_documents").select("document_id, indicateur_numero"),
    rls.from("qualiopi_dossier_docs").select("id, libelle, fichier_url, bucket, indicateur_numero, sessions_formation(titre)").not("fichier_url", "is", null).order("created_at", { ascending: false }).limit(300),
  ]);
  for (const r of [docs, liens, dossier]) verifier(r.error);
  const nomAvecExt = (nom: string, chemin: string) => { const ext = /\.[A-Za-z0-9]{1,5}$/.exec(chemin)?.[0] ?? ""; return nom.toLowerCase().endsWith(ext.toLowerCase()) ? nom : nom + ext; };
  const sortie: SourceCrm[] = [];
  for (const d of docs.data ?? []) {
    const chemin = fichierLocal(d.fichier_url, "documents");
    if (chemin) sortie.push({ cle: `document:${d.id}`, nom: nomAvecExt(d.titre, chemin), origine: "Documents", bucket: "documents", chemin, indicateurs: numeros((liens.data ?? []).filter((l) => l.document_id === d.id).map((l) => l.indicateur_numero)) });
  }
  for (const d of dossier.data ?? []) {
    const bucket = d.bucket || "qualiopi", chemin = fichierLocal(d.fichier_url, bucket);
    if (chemin) sortie.push({ cle: `qualiopi:${d.id}`, nom: nomAvecExt(d.libelle, chemin), origine: `Session ${(d.sessions_formation as unknown as { titre?: string } | null)?.titre ?? ""}`.trim(), bucket, chemin, indicateurs: numeros([d.indicateur_numero]) });
  }
  return sortie;
}

async function preuveDe(sb: SupabaseClient, audit: AuditCourant, id: unknown) {
  const { data } = await sb.from("audit_preuves").select("id, audit_id, nom, chemin, indicateurs").eq("id", String(id ?? "")).eq("audit_id", audit.id).maybeSingle();
  if (!data) throw new Refus("Pièce introuvable dans cet audit.", 404);
  return data as { id: string; audit_id: string; nom: string; chemin: string; indicateurs: number[] };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  try {
    // ── Direction seulement, vérifié avec l'identité de l'appelant ──
    const url = Deno.env.get("SUPABASE_URL")!, autorisation = req.headers.get("Authorization") ?? "";
    const rls = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: autorisation } }, auth: { persistSession: false } });
    const { data: { user } } = await rls.auth.getUser(autorisation.replace(/^Bearer\s+/i, ""));
    if (!user) return json({ error: "Reconnectez-vous." }, 401);
    const { data: direction } = await rls.rpc("is_manager");
    if (direction !== true) return json({ error: "Réservé à la direction." }, 403);
    const sb = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const user_id = user.id;

    const corps = await lireCorps(req);
    if (!corps) throw new Refus("Fichier trop volumineux (15 Mo au plus).", 413);

    const audit = await chargerAudit(sb, corps.auditId);
    if (!audit) throw new Refus("Audit introuvable.", 404);
    const grille = construireGrille(lireCadrage(audit.cadrage));
    const ligneDe = (n: unknown) => {
      const l = grille.find((g) => g.indicateur.numero === Number(n));
      if (!l?.applicable) throw new Refus("Cet indicateur n'est pas applicable à cet audit.");
      return l;
    };
    const action = String(corps.action ?? "");

    // ── Lectures, possibles même sur un audit validé ──
    if (action === "charger") return json(await charger(sb, audit));
    if (action === "ouvrir") {
      const p = await preuveDe(sb, audit, corps.preuveId);
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(p.chemin, 300);
      if (error || !data) throw new Refus("Fichier introuvable.", 404);
      await journaliser(sb, { audit_id: audit.id, user_id, action: "piece_ouverte", detail: p.nom });
      return json({ url: data.signedUrl });
    }
    if (action === "historique") {
      const { data, error } = await sb.from("audit_evaluations_historique").select("id, par_agent, avis, motif, created_at, profiles(prenom, nom)")
        .eq("audit_id", audit.id).eq("indicateur", Number(corps.indicateur)).order("id", { ascending: false }).limit(30);
      verifier(error);
      return json({ historique: data });
    }

    if (audit.etat === "valide") throw new Refus("Cet audit est validé : il ne peut plus être modifié.", 409);

    switch (action) {
      // ── Pièces ──
      case "deposer": {
        const f = corps.fichier;
        if (!(f instanceof File)) throw new Refus("Aucun fichier reçu.");
        if (f.size > TAILLE_MAX) throw new Refus(`« ${f.name} » dépasse 15 Mo.`, 413);
        const r = await enregistrerPiece(sb, audit, { octets: new Uint8Array(await f.arrayBuffer()), nom: f.name, indicateurs: String(corps.indicateurs ?? "").split(",").filter(Boolean), origine: "direction", user_id });
        if ("erreur" in r) throw new Refus(r.erreur);
        enFond(traiter(sb, audit.id));
        return json({ ok: true });
      }
      case "pieces_crm": {
        if (!audit.audit_organismes.interne) throw new Refus("Les pièces du CRM ne concernent qu'Aissociate.", 403);
        return json({ pieces: (await piecesCrm(rls)).map(({ cle, nom, origine, indicateurs }) => ({ cle, nom, origine, indicateurs })) });
      }
      case "rattacher": {
        if (!audit.audit_organismes.interne) throw new Refus("Les pièces du CRM ne concernent qu'Aissociate.", 403);
        const s = (await piecesCrm(rls)).find((x) => x.cle === corps.cle);
        if (!s) throw new Refus("Pièce introuvable dans le CRM.", 404);
        const { data: blob } = await sb.storage.from(s.bucket).download(s.chemin);
        if (!blob) throw new Refus(`Le fichier « ${s.nom} » est introuvable.`, 404);
        // Copie : l'audit garde la pièce telle qu'elle était à cette date.
        const r = await enregistrerPiece(sb, audit, { octets: new Uint8Array(await blob.arrayBuffer()), nom: s.nom, indicateurs: s.indicateurs, origine: "crm", source: s.cle, user_id });
        if ("erreur" in r) throw new Refus(r.erreur);
        enFond(traiter(sb, audit.id));
        return json({ ok: true });
      }
      case "modifier_preuve": {
        const p = await preuveDe(sb, audit, corps.preuveId);
        const maj: Record<string, unknown> = {};
        if ("indicateurs" in corps) maj.indicateurs = numeros(corps.indicateurs);
        if ("a_remplacer" in corps) maj.a_remplacer = String(corps.a_remplacer ?? "").trim().slice(0, 300) || null;
        verifier((await sb.from("audit_preuves").update(maj).eq("id", p.id)).error);
        if ("a_remplacer" in maj) await signalerNouveaute(sb, audit.id, p.indicateurs);
        if (maj.indicateurs) {
          const apres = maj.indicateurs as number[];
          await signalerNouveaute(sb, audit.id, [...p.indicateurs.filter((n) => !apres.includes(n)), ...apres.filter((n) => !p.indicateurs.includes(n))]);
        }
        enFond(traiter(sb, audit.id));
        return json(await charger(sb, audit));
      }
      case "relire_preuve": {
        const p = await preuveDe(sb, audit, corps.preuveId);
        verifier((await sb.from("audit_preuves").update({ lecture_etat: "en_attente", lecture_erreur: null }).eq("id", p.id).neq("lecture_etat", "en_cours")).error);
        enFond(traiter(sb, audit.id));
        return json(await charger(sb, audit));
      }
      case "supprimer_preuve": {
        await supprimerPiece(sb, await preuveDe(sb, audit, corps.preuveId), { user_id });
        enFond(traiter(sb, audit.id));
        return json(await charger(sb, audit));
      }

      // ── Évaluation ──
      case "evaluer": {
        const demandes = "indicateurs" in corps ? numeros(corps.indicateurs) : null;
        const applicables = grille.filter((l) => l.applicable).map((l) => l.indicateur.numero);
        if (!applicables.length) throw new Refus("Terminez d'abord le cadrage : aucun indicateur n'est applicable.");
        const { data: deja, error } = await sb.from("audit_evaluations").select("indicateur, avis_final, a_revoir, etat").eq("audit_id", audit.id);
        verifier(error);
        const connus = new Map((deja ?? []).map((e) => [e.indicateur, e]));
        // Sans liste : tout sauf ce qui est validé et toujours à jour.
        const cibles = applicables.filter((n) => demandes ? demandes.includes(n) : !connus.get(n)?.avis_final || connus.get(n)?.a_revoir);
        if (!cibles.length) throw new Refus("Tous les avis sont déjà validés.");
        const nouveaux = cibles.filter((n) => !connus.has(n));
        if (nouveaux.length) verifier((await sb.from("audit_evaluations").upsert(nouveaux.map((indicateur) => ({ audit_id: audit.id, indicateur, etat: "en_attente" })), { onConflict: "audit_id,indicateur", ignoreDuplicates: true })).error);
        const anciens = cibles.filter((n) => connus.has(n));
        // Réévaluer annule la validation : elle portait sur l'ancien avis (gardé dans l'historique).
        if (anciens.length) {
          verifier((await sb.from("audit_evaluations").update({ etat: "en_attente", erreur: null, avis_final: null, motif_final: null, valide_par: null, valide_le: null })
            .eq("audit_id", audit.id).in("indicateur", anciens)).error);
        }
        if (!audit.evaluation_commencee_le) {
          verifier((await sb.from("audits_blancs").update({ evaluation_commencee_le: new Date().toISOString(), etat: "en_cours" }).eq("id", audit.id)).error);
        }
        await journaliser(sb, { audit_id: audit.id, user_id, action: "evaluation_lancee", detail: `${cibles.length} indicateur${cibles.length > 1 ? "s" : ""}` });
        enFond(traiter(sb, audit.id));
        return json(await charger(sb, audit));
      }
      case "reprendre": {
        if (await reprendre(sb, audit.id)) enFond(traiter(sb, audit.id));
        return json(await charger(sb, audit));
      }
      case "declarer": {
        const n = ligneDe(corps.indicateur).indicateur.numero;
        const declaration = String(corps.texte ?? "").trim().slice(0, 2000) || null;
        const { data, error } = await sb.from("audit_evaluations").update({ declaration }).eq("audit_id", audit.id).eq("indicateur", n).select("id");
        verifier(error);
        if (!data?.length) throw new Refus("Lancez d'abord l'évaluation de cet indicateur.");
        return json(await charger(sb, audit));
      }
      case "valider": {
        const ligne = ligneDe(corps.indicateur), n = ligne.indicateur.numero;
        const motif = String(corps.motif ?? "").trim().slice(0, 2000);
        const [ev, pr] = await Promise.all([
          sb.from("audit_evaluations").select("id, etat, avis_agent, motif_agent").eq("audit_id", audit.id).eq("indicateur", n).maybeSingle(),
          sb.from("audit_preuves").select("lecture, a_remplacer").eq("audit_id", audit.id).eq("lecture_etat", "lue").contains("indicateurs", [n]),
        ]);
        verifier(ev.error); verifier(pr.error);
        const e = ev.data;
        if (!e || e.etat !== "proposee" && e.etat !== "erreur") throw new Refus("Attendez la fin de l'évaluation de cet indicateur.", 409);
        const recevables = (pr.data ?? []).filter((p) => !motifIrrecevable(p.lecture as Lecture, jourReunion(), p.a_remplacer)).length;
        const refus = refusValidation({ ligne, avis: corps.avis, motif, avisAgent: (e.etat === "proposee" ? e.avis_agent : null) as Avis | null, nbRecevables: recevables });
        if (refus) throw new Refus(refus);
        const { data, error } = await sb.from("audit_evaluations").update({
          avis_final: corps.avis, motif_final: motif || e.motif_agent, valide_par: user_id, valide_le: new Date().toISOString(), a_revoir: false,
        }).eq("id", e.id).eq("etat", e.etat).select("id");
        verifier(error);
        if (!data?.length) throw new Refus("L'avis vient de changer : relisez-le avant de valider.", 409);
        return json(await charger(sb, audit));
      }

      // ── Dépôt du client ──
      case "accord": {
        const le = dateIso(corps.date);
        if (!le || le > jourReunion()) throw new Refus("Indiquez la date de signature de l'accord.");
        verifier((await sb.from("audit_organismes").update({ accord_donnees_le: le }).eq("id", audit.audit_organismes.id)).error);
        await journaliser(sb, { audit_id: audit.id, user_id, action: "accord_donnees", detail: le });
        return json(await charger(sb, (await chargerAudit(sb, audit.id))!));
      }
      case "inviter": {
        const o = audit.audit_organismes;
        if (!o.interne && !o.accord_donnees_le) throw new Refus("Enregistrez d'abord la date de signature de l'accord de sous-traitance des données.");
        if (!grille.some((l) => l.applicable)) throw new Refus("Terminez d'abord le cadrage : le client verrait une liste vide.");
        const nom = String(corps.nom ?? "").replace(/\s+/g, " ").trim().slice(0, 120), email = String(corps.email ?? "").trim().toLowerCase();
        const jours = Math.min(90, Math.max(1, Math.round(Number(corps.jours) || 30)));
        if (!nom) throw new Refus("Indiquez le nom de la personne.");
        if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[a-z]{2,}$/.test(email)) throw new Refus("Cette adresse e-mail n'est pas valide.");
        const jeton = nouveauJeton(), expire = new Date(Date.now() + jours * 86_400_000);
        const { data: d, error } = await sb.from("audit_depots").insert({ audit_id: audit.id, nom, email, jeton_hash: await sha256(jeton), expire_le: expire.toISOString(), created_by: user_id }).select("id").single();
        verifier(error);
        // Un seul lien ouvert par adresse : le nouveau remplace les précédents et reprend leurs pièces.
        const { data: anciens, error: eAnciens } = await sb.from("audit_depots").select("id").eq("audit_id", audit.id).eq("email", email).neq("id", d!.id);
        verifier(eAnciens);
        if (anciens?.length) {
          const ids = anciens.map((a) => a.id);
          verifier((await sb.from("audit_depots").update({ revoque_le: new Date().toISOString() }).in("id", ids).is("revoque_le", null)).error);
          verifier((await sb.from("audit_preuves").update({ depot_id: d!.id }).in("depot_id", ids)).error);
        }
        // Jeton après le « # » : il n'est transmis à aucun serveur web, ni gardé dans ses journaux.
        const lien = `${SITE}/depot-audit#${jeton}`;
        const envoye = await envoyerEmail(email, `Vos pièces pour l'audit blanc Qualiopi de ${o.nom}`, `
          <p>Bonjour ${htmlSur(nom)},</p>
          <p>Aissociate prépare l'audit blanc Qualiopi de ${htmlSur(o.nom)}. Vous pouvez déposer vos pièces dans un espace sécurisé :</p>
          <p><a href="${lien}" style="display:inline-block;background:#f97316;color:#0a0a0a;padding:12px 20px;font-weight:700;text-decoration:none">Ouvrir mon dépôt</a></p>
          <p>À chaque connexion, un code vous sera envoyé à cette adresse. Ce lien est personnel et expire le ${expire.toLocaleDateString("fr-FR", { timeZone: "Indian/Reunion", day: "numeric", month: "long", year: "numeric" })}.</p>
          <p>Avant de déposer une pièce, masquez les données inutiles sur vos stagiaires, surtout celles de santé.</p>
          <p>L'équipe Aissociate</p>`);
        await journaliser(sb, { audit_id: audit.id, user_id, depot_id: d!.id, action: "invitation", detail: email });
        return json({ ...(await charger(sb, audit)), lien, envoye });
      }
      case "revoquer": {
        const { data, error } = await sb.from("audit_depots").update({ revoque_le: new Date().toISOString() }).eq("id", String(corps.depotId ?? "")).eq("audit_id", audit.id).is("revoque_le", null).select("id, email");
        verifier(error);
        if (data?.length) {
          verifier((await sb.from("audit_depot_sessions").delete().eq("depot_id", data[0].id)).error);
          await journaliser(sb, { audit_id: audit.id, user_id, depot_id: data[0].id, action: "acces_revoque", detail: data[0].email });
        }
        return json(await charger(sb, audit));
      }

      // ── Dépense et clôture ──
      case "plafond": {
        const montant = Number(corps.montant);
        if (!(montant >= 0 && montant <= 100)) throw new Refus("Le plafond va de 0 à 100 $.");
        verifier((await sb.from("audits_blancs").update({ plafond_ia: montant }).eq("id", audit.id)).error);
        await journaliser(sb, { audit_id: audit.id, user_id, action: "plafond_ia", detail: `${montant} $` });
        return json(await charger(sb, audit));
      }
      case "cloturer": {
        const { data: evs, error } = await sb.from("audit_evaluations").select("indicateur, avis_final, a_revoir").eq("audit_id", audit.id);
        verifier(error);
        const b = bilan(lireCadrage(audit.cadrage), evs ?? []);
        if (!b.applicables || b.valides < b.applicables) throw new Refus(`Il reste ${b.applicables - b.valides} avis à valider.`);
        const { data: pieces, error: ePieces } = await sb.from("audit_preuves").select("indicateurs, lecture, lecture_etat, a_remplacer").eq("audit_id", audit.id);
        verifier(ePieces);
        if (pieces!.some((p) => p.lecture_etat === "en_attente" || p.lecture_etat === "en_cours")) throw new Refus("Des pièces sont encore en cours de lecture. Attendez la fin.", 409);
        // Une pièce valable à la validation a pu périmer depuis.
        const fragiles = (evs ?? []).filter((e) => e.avis_final === "conforme" && !pieces!.some((p) => p.lecture_etat === "lue" && p.indicateurs.includes(e.indicateur) && !motifIrrecevable(p.lecture as Lecture, jourReunion(), p.a_remplacer))).map((e) => e.indicateur);
        if (fragiles.length) throw new Refus(`Plus aucune pièce recevable pour un avis conforme : indicateur${fragiles.length > 1 ? "s" : ""} ${fragiles.join(", ")}.`, 409);
        const purge = new Date(); purge.setUTCMonth(purge.getUTCMonth() + CONSERVATION_MOIS);
        const maintenant = new Date().toISOString();
        verifier((await sb.from("audits_blancs").update({
          etat: "valide", valide_le: maintenant, valide_par: user_id, purge_le: audit.audit_organismes.interne ? null : purge.toISOString().slice(0, 10),
        }).eq("id", audit.id)).error);
        verifier((await sb.from("audit_depots").update({ revoque_le: maintenant }).eq("audit_id", audit.id).is("revoque_le", null)).error);
        await journaliser(sb, { audit_id: audit.id, user_id, action: "audit_valide" });
        return json(await charger(sb, audit));
      }
    }
    return json({ error: "Action inconnue." }, 400);
  } catch (e) {
    if (e instanceof Refus) return json({ error: e.message }, e.statut);
    console.error("[audit-blanc]", e instanceof Error ? e.message : e);
    return json({ error: e instanceof Error ? e.message : "Erreur inattendue." }, 500);
  }
});
