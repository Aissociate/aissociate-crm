// Fonction serveur — « Attestation d'assiduité de formation et de règlement »
// de l'AGEFICE, à produire en fin de parcours.
//
// Le document rendu est le modèle officiel 2025/2026 de l'AGEFICE, rempli champ
// par champ (voir _shared/agefice_attestation). Quatre actions, pour que
// l'utilisateur garde la main sur ce qui est attesté :
//   • `preparer` — pré-remplissage depuis le dossier : organisme, signataire,
//     stagiaire, sessions du dossier (dates, formateur, effectif), durées
//     prévues et réalisées d'après l'émargement, règlement d'après la facture.
//     Renvoie aussi les points à vérifier et la dernière saisie validée.
//   • `ia`       — l'IA relit le dossier et propose les champs de fond ; rien
//     n'est produit.
//   • `generer`  — écrit les champs validés à l'écran sur le modèle, dépose le
//     PDF et le référence avec les autres documents du parcours.
//   • `auto`     — pré-remplit et produit en une fois (assistant IA) ; renvoie
//     les points à vérifier avec le document.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { enTetesCors, reponseJson } from "../_shared/http.ts";
import { extraireJson } from "../generate-fifpl/champs.ts";
import {
  normaliser, fusionnerIA, manquants, CLES_IA, type Champs,
} from "../_shared/agefice_attestation/champs.ts";
import { chargerContexte, preremplir, produirePdf, type Contexte } from "../_shared/agefice_attestation/contexte.ts";

const corsHeaders = enTetesCors();
const json = reponseJson(corsHeaders);

/** Même nature que l'ancienne attestation reconstruite : elle vise la même pièce du dossier. */
const KIND = "attestation";
const LIBELLE = "Attestation d'assiduité et de règlement AGEFICE";
/** Dernière saisie validée d'un dossier (bucket `plans`) : rouverte telle quelle. */
const cleValeurs = (dossierId: string) => `agefice/attestation-valeurs-${dossierId}.json`;

// deno-lint-ignore no-explicit-any
type Sb = any;

/** Ce que l'IA lit : le dossier sans l'identité du stagiaire, inutile au calcul. */
function contextePourIA(x: Contexte) {
  return {
    dossier: { intitule: x.dossier.intitule, date_debut: x.dossier.date_debut, date_fin: x.dossier.date_fin },
    formation: x.formation && {
      intitule: x.formation.intitule, duree_heures: x.formation.duree_heures, modalite: x.formation.modalite,
    },
    plan: x.plan && {
      nom: x.plan.nom, duree_heures: x.plan.duree_heures, modalite: x.plan.modalite,
      dates_session: x.plan.dates_session, nb_participants: x.plan.nb_participants,
    },
    sessions_du_dossier: x.sessions.map((s) => ({
      titre: s.titre, date_debut: s.date_debut, date_fin: s.date_fin, modalite: s.modalite, lieu: s.lieu,
      formateur: s.formateur, nombre_de_participants: s.nbParticipants,
      emargement_du_stagiaire: s.creneaux.map((k) => ({
        date: k.date, demi_journee: k.demi_journee, heures: k.heures, presence: k.statut ?? "non émargé",
      })),
    })),
    devis: x.devis.slice(0, 5).map((d) => ({ numero: d.numero, statut: d.statut, total_ht: d.total_ht })),
    factures: x.factures.slice(0, 8).map((f) => ({
      numero: f.numero, statut: f.statut, total_ht: f.total_ht,
      date_reglement: f.date_reglement, mode_reglement: f.mode_reglement,
    })),
  };
}

async function proposerParIA(sb: Sb, x: Contexte, actuels: Champs): Promise<{ champs: Champs; modifies: string[]; remarques: string[] }> {
  const { data: aiRow } = await sb.from("parametres").select("valeur").eq("cle", "ai").maybeSingle();
  const ai = (aiRow?.valeur ?? {}) as Record<string, string>;
  const apiKey = (Deno.env.get("OPENROUTER_API_KEY") || ai.openrouter_key || "").trim();
  if (!apiKey) throw new Error("Clé OpenRouter absente (secret OPENROUTER_API_KEY ou Paramètres > IA)");
  const model = ai.model_plan || ai.model || "anthropic/claude-sonnet-4.5";

  const systeme = [
    "Tu assistes un organisme de formation qui remplit l'« Attestation d'assiduité de formation et de règlement » de l'AGEFICE pour un stagiaire, en fin de formation.",
    "À partir des données du dossier (JSON), tu proposes la valeur des champs du formulaire. Tu ne proposes que ce que les données établissent : si une information manque ou est douteuse, laisse le champ à \"\" et explique-le dans les remarques. N'invente jamais une date, une durée, un nom ou un montant.",
    "Règles du formulaire :",
    "- intitule : intitulé exact de la formation.",
    "- date_debut, date_fin : premier et dernier jour de formation, au format AAAA-MM-JJ.",
    "- formateur : nom et qualité du formateur (ex. « Prénom Nom, formateur »).",
    "- nb_participants : nombre de participants à la session (annulés exclus).",
    "- Durées en heures, prévue et réalisée, pour quatre modalités : présentiel individuel (prevue_pres_ind, realisee_pres_ind : formateur et un seul stagiaire dans un même lieu), présentiel collectif (prevue_pres_col, realisee_pres_col : plusieurs stagiaires dans un même lieu), distanciel synchrone (prevue_sync, realisee_sync : classe virtuelle en direct), distanciel asynchrone (prevue_async, realisee_async : e-learning en autonomie).",
    "- La durée réalisée ne compte que les demi-journées où le stagiaire est émargé « present ». La durée prévue est celle du planning (demi-journées), à défaut celle du plan de formation.",
    "- Une modalité qui ne concerne pas la formation reste vide.",
    "- montant : coût pédagogique H.T. réglé par le stagiaire, en euros, sans symbole (ex. \"1 200,00\"). Préfère les factures aux devis ; ignore les factures annulées ou en brouillon. mode_reglement : virement, chèque, carte bancaire… date_reglement : date(s) de règlement au format JJ/MM/AAAA. Ne renseigne mode et date que si une facture les porte.",
    `Réponds UNIQUEMENT par un objet JSON : {"champs": {…}, "remarques": [string]}. Clés autorisées dans champs : ${CLES_IA.join(", ")}. Toutes les valeurs sont des chaînes ; les nombres s'écrivent avec une virgule décimale.`,
    "remarques : 0 à 6 phrases courtes, en français, sur ce que l'utilisateur doit vérifier (donnée manquante, absence, écart entre planning et plan, facture non réglée…).",
    "Aucun préambule, aucune balise de réflexion, aucun bloc de code.",
  ].join("\n");
  const utilisateur = [
    "Données du dossier (JSON) :\n" + JSON.stringify(contextePourIA(x)),
    "Champs actuellement saisis (JSON) :\n" + JSON.stringify(Object.fromEntries(CLES_IA.map((k) => [k, actuels[k]]))),
  ].join("\n\n");

  const appel = async (rappel: string) => {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json",
        "HTTP-Referer": "https://aissociate.crm", "X-Title": "CRM Formation AIssociate",
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: systeme + rappel }, { role: "user", content: utilisateur }],
        temperature: 0.1, reasoning: { exclude: true }, response_format: { type: "json_object" },
      }),
    });
    if (!r.ok) throw new Error(`OpenRouter ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const d = await r.json();
    return String(d?.choices?.[0]?.message?.content ?? "");
  };
  // Modèle à raisonnement : extraction robuste du JSON, jamais de repli sur le texte brut.
  let rep = extraireJson(await appel(""));
  if (!rep) rep = extraireJson(await appel("\nRAPPEL : réponds par le seul objet JSON demandé, rien avant, rien après."));
  if (!rep) throw new Error("La réponse de l'IA n'est pas exploitable. Relancez, ou complétez les champs à la main.");

  const { champs, modifies } = fusionnerIA(actuels, rep.champs);
  const remarques = (Array.isArray(rep.remarques) ? rep.remarques : [])
    .map((r) => String(r).replace(/\s+/g, " ").trim().slice(0, 300)).filter(Boolean).slice(0, 6);
  return { champs, modifies, remarques };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  try {
    const body = await req.json();
    const action = String(body.action ?? "preparer");
    const dossierId: string | null = body.dossierId ?? null;
    const planId: string | null = body.planId ?? null;
    if (!dossierId && !planId) return json({ error: "dossierId (ou planId) manquant" }, 400);
    if (!["preparer", "ia", "generer", "auto"].includes(action)) return json({ error: "action inconnue (preparer | ia | generer | auto)" }, 400);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const x = await chargerContexte(sb, { dossierId, planId });
    if (!x) return json({ error: "Dossier introuvable" }, 404);
    const idDossier: string | null = x.dossier.id ?? null;

    if (action === "preparer") {
      const { champs, avertissements } = preremplir(x);
      // Dernière saisie validée pour ce dossier, s'il y en a une.
      let precedent: Champs | null = null;
      if (idDossier) {
        const { data: fichier } = await sb.storage.from("plans").download(cleValeurs(idDossier));
        if (fichier) {
          try { precedent = normaliser(JSON.parse(await fichier.text())); } catch { precedent = null; }
        }
      }
      return json({
        ok: true, champs, avertissements, precedent, planId: x.plan?.id ?? null,
        sessions: x.sessions.map((s) => ({
          titre: s.titre, date_debut: s.date_debut, date_fin: s.date_fin, modalite: s.modalite,
          formateur: s.formateur, nb_participants: s.nbParticipants,
          demi_journees: s.creneaux.length,
          presents: s.creneaux.filter((k) => k.statut === "present").length,
        })),
      });
    }

    let avertissements: string[] = [];
    let champs: Champs;
    if (action === "auto") {
      const r = preremplir(x);
      champs = r.champs; avertissements = r.avertissements;
    } else {
      champs = normaliser(body.champs);
    }

    if (action === "ia") {
      const r = await proposerParIA(sb, x, champs);
      return json({ ok: true, ...r });
    }

    // ── generer / auto ──
    // La fenêtre bloque tant qu'un champ essentiel manque. En production directe
    // (assistant), le document sort quand même, complétable à la main, et ce
    // qui manque est signalé.
    const manque = manquants(champs);
    if (manque.length && action === "generer") return json({ error: `Il manque : ${manque.join(", ")}.` }, 400);
    if (manque.length) avertissements = [`Champs restés vides, à compléter sur le document : ${manque.join(", ")}.`, ...avertissements];

    const pdfBytes = await produirePdf(sb, champs, x.org);

    const chemin = `agefice-attestation-${crypto.randomUUID()}.pdf`;
    const { error: upErr } = await sb.storage.from("plans")
      .upload(chemin, pdfBytes, { contentType: "application/pdf", upsert: false });
    if (upErr) return json({ error: `Dépôt du fichier impossible : ${upErr.message}` }, 500);

    if (idDossier && action === "generer") {
      try {
        await sb.storage.from("plans").upload(cleValeurs(idDossier), new TextEncoder().encode(JSON.stringify(champs)),
          { contentType: "application/json", upsert: true });
      } catch (e) { console.error("valeurs attestation agefice", e); }
    }

    const titre = `${LIBELLE} — ${champs.stagiaire || champs.intitule || "à compléter"}`;
    const { error: insErr } = await sb.from("plan_pdfs").insert({
      plan_id: x.plan?.id ?? null, titre, kind: KIND,
      apprenant: champs.stagiaire, organisme: champs.entreprise || champs.organisme,
      fichier_url: chemin, created_by: body.userId ?? null,
    });
    if (insErr) return json({ error: insErr.message }, 500);

    return json({ ok: true, titre, fichier_url: chemin, kind: KIND, planId: x.plan?.id ?? null, avertissements });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
