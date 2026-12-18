// Fonction serveur — « Attestation de présence et de règlement » du FIF PL,
// à produire en fin de parcours pour les formations financées par le FIF PL.
//
// Le document rendu est le formulaire officiel (attestation_unique.pdf), rempli
// case par case (voir remplir.ts). Trois actions, pour que l'utilisateur garde
// la main sur ce qui est attesté :
//   • `preparer` — pré-remplissage depuis le dossier : organisme, signataire,
//     stagiaire, formation, dates, décompte des jours d'après l'émargement,
//     montants d'après la facture. Renvoie aussi les points à vérifier et la
//     dernière saisie validée pour ce dossier.
//   • `ia`       — l'IA relit le dossier (plan, sessions, émargement, devis,
//     factures) et propose les champs de fond ; rien n'est imprimé.
//   • `generer`  — imprime les champs validés à l'écran sur le formulaire,
//     dépose le PDF et le référence avec les autres documents du parcours.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.47.10";
import { enTetesCors, reponseJson } from "../_shared/http.ts";
import { partiesLocales } from "../_shared/heure_locale.ts";
import {
  champsVides, normaliser, decompter, decompterDepuisDuree, poserDecompte, montant, nb,
  extraireJson, fusionnerIA, manquants, CLES_IA, type Champs, type Creneau,
} from "./champs.ts";
import { remplirAttestation } from "./remplir.ts";
import { chargerCachetSignataire } from "../_shared/cachet.ts";
import { champsSignataire, lireSignataires, type Signataire } from "../_shared/signataires.ts";

const corsHeaders = enTetesCors();
const json = reponseJson(corsHeaders);

const KIND = "attestation_fifpl";
const LIBELLE = "Attestation de présence et de règlement FIF PL";
/** Dernière saisie validée d'un dossier (bucket `plans`) : rouverte telle quelle. */
const cleValeurs = (dossierId: string) => `fifpl/valeurs-${dossierId}.json`;

// deno-lint-ignore no-explicit-any
type Sb = any;
// deno-lint-ignore no-explicit-any
type Ligne = Record<string, any>;

type Contexte = {
  dossier: Ligne; contact: Ligne | null; entreprise: Ligne | null; formation: Ligne | null;
  plan: Ligne | null; sessions: Ligne[]; devis: Ligne[]; factures: Ligne[];
  /** Demi-journées des sessions, avec la présence émargée du stagiaire (null = non émargé). */
  emargement: (Creneau & { statut: string | null })[];
  org: Record<string, string>; cfg: Record<string, string>;
  signataires: Signataire[];
};

async function chargerContexte(sb: Sb, dossierId: string, planId: string | null): Promise<Contexte | null> {
  const { data: dossier } = await sb.from("dossiers").select("*").eq("id", dossierId).maybeSingle();
  if (!dossier) return null;

  const { data: contact } = dossier.contact_id
    ? await sb.from("contacts").select("*").eq("id", dossier.contact_id).maybeSingle() : { data: null };
  const entrepriseId = dossier.entreprise_id ?? contact?.entreprise_id ?? null;
  const { data: entreprise } = entrepriseId
    ? await sb.from("entreprises").select("*").eq("id", entrepriseId).maybeSingle() : { data: null };
  const { data: formation } = dossier.formation_id
    ? await sb.from("formations").select("*").eq("id", dossier.formation_id).maybeSingle() : { data: null };

  // Plan : celui demandé, sinon le plus récent du dossier.
  let plan: Ligne | null = null;
  if (planId) plan = (await sb.from("plans_formation").select("*").eq("id", planId).maybeSingle()).data;
  if (!plan) {
    plan = (await sb.from("plans_formation").select("*").eq("dossier_id", dossierId)
      .order("created_at", { ascending: false }).limit(1).maybeSingle()).data;
  }

  // Sessions : celles du dossier, et celles où le stagiaire est inscrit pour
  // la formation du dossier (sessions inter-entreprises).
  const sessions = new Map<string, Ligne>();
  const parDossier = await sb.from("sessions_formation").select("*").eq("dossier_id", dossierId);
  for (const s of parDossier.data ?? []) sessions.set(s.id, s);
  let participants: Ligne[] = [];
  if (dossier.contact_id) {
    const r = await sb.from("session_participants").select("id, session_id, statut")
      .eq("contact_id", dossier.contact_id).neq("statut", "annule");
    participants = r.data ?? [];
    const manquantes = [...new Set(participants.map((p) => p.session_id))].filter((id) => !sessions.has(id));
    if (manquantes.length) {
      const r2 = await sb.from("sessions_formation").select("*").in("id", manquantes);
      for (const s of r2.data ?? []) {
        const memeFormation = !dossier.formation_id || !s.formation_id || s.formation_id === dossier.formation_id;
        const autreDossier = s.dossier_id && s.dossier_id !== dossierId;
        if (memeFormation && !autreDossier) sessions.set(s.id, s);
      }
    }
  }
  const listeSessions = [...sessions.values()].sort((a, b) => String(a.date_debut).localeCompare(String(b.date_debut)));

  // Émargement du stagiaire sur ces sessions.
  let emargement: Contexte["emargement"] = [];
  const sessionIds = listeSessions.map((s) => s.id);
  if (sessionIds.length) {
    const rc = await sb.from("emargement_creneaux").select("id, session_id, date, demi_journee, heures")
      .in("session_id", sessionIds).order("date").order("demi_journee", { ascending: false });
    const creneaux: Ligne[] = rc.data ?? [];
    const mesParticipations = participants.filter((p) => sessions.has(p.session_id)).map((p) => p.id);
    const statuts = new Map<string, string>();
    if (creneaux.length && mesParticipations.length) {
      const rs = await sb.from("emargement_signatures").select("creneau_id, statut")
        .in("creneau_id", creneaux.map((c) => c.id)).in("participant_id", mesParticipations);
      for (const s of rs.data ?? []) statuts.set(s.creneau_id, s.statut);
    }
    emargement = creneaux.map((c) => ({
      date: String(c.date).slice(0, 10), demi_journee: c.demi_journee, heures: Number(c.heures) || 0,
      statut: statuts.get(c.id) ?? null,
    }));
  }

  const { data: devis } = await sb.from("devis").select("*").eq("dossier_id", dossierId)
    .order("created_at", { ascending: false });
  const { data: factures } = await sb.from("factures").select("*").eq("dossier_id", dossierId)
    .order("date_emission", { ascending: false });

  const { data: orgRow } = await sb.from("parametres").select("valeur").eq("cle", "organisme").maybeSingle();
  // Le représentant légal est réglé une fois dans Paramètres → « AGEFICE ».
  const { data: cfgRow } = await sb.from("parametres").select("valeur").eq("cle", "agefice").maybeSingle();
  const { data: sigRow } = await sb.from("parametres").select("valeur").eq("cle", "signataires").maybeSingle();

  return {
    dossier, contact, entreprise, formation, plan, sessions: listeSessions,
    devis: devis ?? [], factures: factures ?? [], emargement,
    org: (orgRow?.valeur ?? {}) as Record<string, string>,
    cfg: (cfgRow?.valeur ?? {}) as Record<string, string>,
    signataires: lireSignataires(sigRow?.valeur),
  };
}

/** Pré-remplissage déterministe, et ce que l'utilisateur doit vérifier. */
function preremplir(x: Contexte): { champs: Champs; avertissements: string[] } {
  const c = champsVides();
  const av: string[] = [];
  const { org, cfg, contact, formation, plan, sessions, dossier } = x;

  c.signataire = [cfg.responsable_prenom, cfg.responsable_nom].filter(Boolean).join(" ");
  c.fonction = cfg.responsable_qualite ?? "";
  c.signataire_nom = [String(cfg.responsable_nom ?? "").toUpperCase(), cfg.responsable_prenom].filter(Boolean).join(" ");
  // Un seul signataire enregistré : il est choisi d'office. Sinon, celui qui porte
  // le nom du représentant légal, s'il y en a un.
  const choisi = x.signataires.length === 1 ? x.signataires[0]
    : x.signataires.find((s) => c.signataire && champsSignataire(s).signataire.toLowerCase() === c.signataire.toLowerCase());
  if (choisi) Object.assign(c, champsSignataire(choisi));
  if (!c.signataire && x.signataires.length) av.push("Choisissez le responsable qui signe l'attestation.");
  else if (!c.signataire) av.push("Le responsable de l'organisme n'est pas renseigné (Paramètres, carte « AGEFICE » : représentant légal et qualité).");
  c.organisme = org.nom ?? "";
  c.nda = String(org.nda ?? "").replace(/\D/g, "");
  if (c.nda.length !== 11) av.push(`Le numéro de déclaration d'activité doit compter 11 chiffres (${c.nda.length} trouvé(s) dans Paramètres).`);
  c.stagiaire = [String(contact?.nom ?? "").toUpperCase(), contact?.prenom].filter(Boolean).join(" ");
  if (!c.stagiaire) av.push("Le dossier n'a pas de bénéficiaire : indiquez le nom et le prénom du stagiaire.");
  c.intitule = formation?.intitule || plan?.nom || dossier.intitule || "";

  // Dates : sessions, à défaut celles du dossier.
  const debut = sessions[0]?.date_debut ?? dossier.date_debut ?? null;
  const derniere = sessions.at(-1);
  const fin = derniere?.date_fin ?? derniere?.date_debut ?? dossier.date_fin ?? null;
  c.date_debut = debut ? String(debut).slice(0, 10) : "";
  c.date_fin = fin ? String(fin).slice(0, 10) : "";
  if (!sessions.length) av.push("Aucune session de formation rattachée au dossier : vérifiez les dates.");
  else if (c.date_fin && c.date_fin > partiesLocales().date) av.push("La formation n'est pas terminée : l'attestation se produit en fin de parcours.");

  // Modalité : l'e-learning du FIF PL est l'asynchrone ; une classe virtuelle
  // (distanciel synchrone) se déclare comme du présentiel.
  const modalite = String(plan?.modalite ?? sessions[0]?.modalite ?? formation?.modalite ?? "presentiel");
  c.modalite = modalite === "e-learning" ? "elearning" : modalite === "mixte" ? "blended" : "presentiel";
  if (modalite === "distanciel") av.push("Formation à distance : déclarée ici en partie 1 (classe virtuelle en direct). Passez en e-learning si elle était suivie en autonomie.");

  // Décompte : demi-journées émargées « présent », sinon demi-journées
  // planifiées, sinon la durée prévue.
  const emarges = x.emargement.filter((e) => e.statut !== null);
  const dureePrevue = Number(plan?.duree_heures ?? formation?.duree_heures ?? 0);
  let decompte = decompter([]);
  if (emarges.length) {
    decompte = decompter(emarges.filter((e) => e.statut === "present"));
    const absences = emarges.filter((e) => e.statut !== "present").length;
    const nonSignes = x.emargement.length - emarges.length;
    if (absences) av.push(`${absences} demi-journée(s) émargée(s) « absent » ou « excusé » : le FIF PL attend une présence sur la totalité de la formation.`);
    if (nonSignes) av.push(`${nonSignes} demi-journée(s) planifiée(s) sans émargement du stagiaire : elles ne sont pas comptées.`);
  } else if (x.emargement.length) {
    decompte = decompter(x.emargement);
    av.push("Aucun émargement signé pour ce stagiaire : le décompte reprend les demi-journées planifiées.");
  } else if (dureePrevue > 0) {
    const d = decompterDepuisDuree(dureePrevue);
    decompte = { jours: d.jours, demiJournees: d.demiJournees, heures: dureePrevue, parAnnee: [] };
    av.push("Aucune demi-journée d'émargement : le décompte est estimé d'après la durée prévue (journées de 7 h).");
    if (c.date_debut.slice(0, 4) !== c.date_fin.slice(0, 4) && c.date_debut && c.date_fin) {
      av.push("La formation chevauche deux années civiles : répartissez les jours et les heures par année.");
    }
  } else {
    av.push("Durée de la formation inconnue : renseignez les jours et les heures.");
  }
  if (c.modalite === "elearning") {
    poserDecompte(c, 2, decompte);
  } else {
    poserDecompte(c, 1, decompte);
    if (c.modalite === "blended") av.push("Formation mixte : répartissez les heures entre la partie 1 (présentiel) et la partie 2 (e-learning).");
  }
  if (c.modalite !== "presentiel") {
    av.push("E-learning : indiquez le nombre d'étapes validées et la date de l'évaluation finale.");
    if (dureePrevue > 0 && !c.p2_heures && c.modalite === "elearning") c.p2_heures = nb(dureePrevue);
  }

  // Montants : factures du dossier, à défaut le devis accepté (ou le dernier).
  const factures = x.factures.filter((f) => f.statut !== "annulee" && f.statut !== "brouillon");
  if (factures.length) {
    c.montant_ht = montant(factures.reduce((a, f) => a + Number(f.total_ht || 0), 0));
    c.montant_ttc = montant(factures.reduce((a, f) => a + Number(f.total_ttc || 0), 0));
    const impayees = factures.filter((f) => f.statut !== "payee");
    if (impayees.length) av.push(`Facture(s) non réglée(s) dans le CRM (${impayees.map((f) => f.numero).join(", ")}) : l'attestation certifie que le stagiaire a tout réglé.`);
  } else {
    const d = x.devis.find((v) => v.statut === "accepte") ?? x.devis[0];
    if (d) {
      c.montant_ht = montant(Number(d.total_ht || 0));
      c.montant_ttc = montant(Number(d.total_ttc || 0));
      av.push(`Aucune facture émise pour ce dossier : montants repris du devis ${d.numero}. L'attestation certifie que le stagiaire a tout réglé.`);
    } else {
      av.push("Ni facture ni devis sur ce dossier : saisissez les montants HT et TTC du coût pédagogique.");
    }
  }

  c.fait_a = org.ville ?? "";
  c.fait_le = partiesLocales().date;
  return { champs: normaliser(c), avertissements: av };
}

/** Ce que l'IA lit : le dossier sans l'identité du stagiaire, inutile au calcul. */
function contextePourIA(x: Contexte) {
  return {
    dossier: {
      intitule: x.dossier.intitule, date_debut: x.dossier.date_debut, date_fin: x.dossier.date_fin,
      montant_demande: x.dossier.montant_demande, montant_accorde: x.dossier.montant_accorde,
    },
    formation: x.formation && {
      intitule: x.formation.intitule, duree_heures: x.formation.duree_heures, modalite: x.formation.modalite,
    },
    plan: x.plan && {
      nom: x.plan.nom, duree_heures: x.plan.duree_heures, modalite: x.plan.modalite,
      dates_session: x.plan.dates_session,
      contenu: (Array.isArray(x.plan.contenu) ? x.plan.contenu : []).map((l: unknown) => String(l).slice(0, 200)).slice(0, 20),
    },
    sessions: x.sessions.map((s) => ({
      titre: s.titre, date_debut: s.date_debut, date_fin: s.date_fin, modalite: s.modalite, lieu: s.lieu,
    })),
    emargement_du_stagiaire: x.emargement.map((e) => ({
      date: e.date, demi_journee: e.demi_journee, heures: e.heures, presence: e.statut ?? "non émargé",
    })),
    devis: x.devis.slice(0, 5).map((d) => ({
      numero: d.numero, statut: d.statut, objet: d.objet, total_ht: d.total_ht, total_ttc: d.total_ttc,
    })),
    factures: x.factures.slice(0, 8).map((f) => ({
      numero: f.numero, statut: f.statut, objet: f.objet, total_ht: f.total_ht, total_ttc: f.total_ttc,
      date_reglement: f.date_reglement,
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
    "Tu assistes un organisme de formation qui remplit l'« Attestation de présence et de règlement » du FIF PL pour un stagiaire, en fin de formation.",
    "À partir des données du dossier (JSON), tu proposes la valeur des champs du formulaire. Tu ne proposes que ce que les données établissent : si une information manque ou est douteuse, laisse le champ à \"\" et explique-le dans les remarques. N'invente jamais une date, une durée ou un montant.",
    "Règles du formulaire :",
    "- intitule : intitulé exact de la formation.",
    "- date_debut, date_fin : premier et dernier jour de formation, au format AAAA-MM-JJ.",
    "- modalite : \"presentiel\" (présentiel ou classe virtuelle en direct), \"elearning\" (à distance en autonomie) ou \"blended\" (les deux).",
    "- Partie 1, présentiel (p1_*) : p1_jours = nombre de jours entiers (un jour entier compte 6 heures minimum), p1_demi_journees = nombre de demi-journées en plus (3 heures minimum chacune), p1_heures = nombre total d'heures. Ne compte que les demi-journées où le stagiaire était présent.",
    "- Partie 2, e-learning (p2_*) : p2_heures = nombre total d'heures, p2_etapes = nombre d'étapes validées, p2_date_evaluation = date de l'évaluation finale (AAAA-MM-JJ).",
    "- Si la formation se déroule sur deux années civiles, et seulement dans ce cas, détaille chaque année : pX_annee1, pX_jours1, pX_heures1 puis pX_annee2, pX_jours2, pX_heures2 (jours en équivalent journées, une demi-journée = 0,5).",
    "- montant_ht, montant_ttc : coût pédagogique réglé par le stagiaire, en euros, sans symbole (ex. \"1 200,00\"). Préfère les factures aux devis ; ignore les factures annulées.",
    "- Une partie qui ne concerne pas la modalité retenue reste vide.",
    `Réponds UNIQUEMENT par un objet JSON : {"champs": {…}, "remarques": [string]}. Clés autorisées dans champs : ${CLES_IA.join(", ")}. Toutes les valeurs sont des chaînes ; les nombres s'écrivent avec une virgule décimale.`,
    "remarques : 0 à 6 phrases courtes, en français, sur ce que l'utilisateur doit vérifier (donnée manquante, incohérence entre émargement et durée prévue, facture non réglée, absence…).",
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
    const dossierId: string | undefined = body.dossierId;
    if (!dossierId) return json({ error: "dossierId manquant" }, 400);
    if (!["preparer", "ia", "generer"].includes(action)) return json({ error: "action inconnue (preparer | ia | generer)" }, 400);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const x = await chargerContexte(sb, dossierId, body.planId ?? null);
    if (!x) return json({ error: "Dossier introuvable" }, 404);

    if (action === "preparer") {
      const { champs, avertissements } = preremplir(x);
      // Dernière saisie validée pour ce dossier, s'il y en a une.
      let precedent: Champs | null = null;
      const { data: fichier } = await sb.storage.from("plans").download(cleValeurs(dossierId));
      if (fichier) {
        try { precedent = normaliser(JSON.parse(await fichier.text())); } catch { precedent = null; }
      }
      // Un signataire retiré des Paramètres depuis : la saisie reprise redevient libre.
      if (precedent?.signataire_id && !x.signataires.some((s) => s.id === precedent!.signataire_id)) precedent.signataire_id = "";
      const signataires = x.signataires.map((s) => ({
        ...champsSignataire(s), a_signature: !!s.signature_url, a_cachet_signe: !!s.cachet_url,
      }));
      return json({ ok: true, champs, avertissements, precedent, signataires, planId: x.plan?.id ?? null });
    }

    const champs = normaliser(body.champs);

    if (action === "ia") {
      const r = await proposerParIA(sb, x, champs);
      return json({ ok: true, ...r });
    }

    // ── generer ──
    const manque = manquants(champs);
    if (manque.length) return json({ error: `Il manque : ${manque.join(", ")}.` }, 400);

    // La signature suit le responsable choisi, et seulement si c'est bien son nom qui est imprimé.
    const signataire = champs.signataire_id ? x.signataires.find((s) => s.id === champs.signataire_id) ?? null : null;
    if (champs.signataire_id && !signataire) return json({ error: "Le responsable choisi n'existe plus dans les Paramètres : choisissez-en un autre." }, 400);
    if (signataire) {
      const { signataire: nom, signataire_nom } = champsSignataire(signataire);
      if (champs.signataire !== nom || champs.signataire_nom !== signataire_nom) {
        return json({ error: "Le nom imprimé ne correspond pas au responsable choisi : choisissez-le de nouveau." }, 400);
      }
    }

    const gabarit = await Deno.readFile(new URL("./attestation_unique.pdf", import.meta.url));
    const pdfBytes = await remplirAttestation(gabarit, champs, await chargerCachetSignataire(sb, x.org, signataire));

    const chemin = `fifpl-attestation-${crypto.randomUUID()}.pdf`;
    const { error: upErr } = await sb.storage.from("plans")
      .upload(chemin, pdfBytes, { contentType: "application/pdf", upsert: false });
    if (upErr) return json({ error: `Dépôt du fichier impossible : ${upErr.message}` }, 500);

    try {
      await sb.storage.from("plans").upload(cleValeurs(dossierId), new TextEncoder().encode(JSON.stringify(champs)),
        { contentType: "application/json", upsert: true });
    } catch (e) { console.error("valeurs fifpl", e); }

    const titre = `${LIBELLE} — ${champs.stagiaire}`;
    const { error: insErr } = await sb.from("plan_pdfs").insert({
      plan_id: x.plan?.id ?? null, titre, kind: KIND,
      apprenant: champs.stagiaire, organisme: champs.organisme,
      fichier_url: chemin, created_by: body.userId ?? null,
    });
    if (insErr) return json({ error: insErr.message }, 500);

    return json({ ok: true, titre, fichier_url: chemin, kind: KIND, planId: x.plan?.id ?? null });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
