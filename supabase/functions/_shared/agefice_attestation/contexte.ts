// Attestation d'assiduité AGEFICE : lecture du dossier et pré-remplissage.
//
// Tout part des SESSIONS DU DOSSIER, c'est-à-dire des inscriptions du
// stagiaire qui portent ce dossier (`session_participants.dossier_id`). Chaque
// session donne ses dates, sa modalité, son formateur, son nombre de
// participants et l'émargement du stagiaire : c'est ce que l'attestation
// certifie. Partagé par `generate-agefice` (production directe) et
// `generate-agefice-attestation` (fenêtre de contrôle et de saisie).
import { partiesLocales } from "../heure_locale.ts";
import {
  champsVides, normaliser, repartirDurees, poserDurees, ligneDe, montant, montantEnLettres, nb, dateFr,
  LIBELLE_DUREE, type Champs, type SessionDuree,
} from "./champs.ts";
import { remplirAttestationAgefice, type EnTete } from "./remplir.ts";
import { chargerCachet } from "../cachet.ts";

// deno-lint-ignore no-explicit-any
type Sb = any;
// deno-lint-ignore no-explicit-any
type Ligne = Record<string, any>;

export type SessionCtx = {
  id: string; titre: string; date_debut: string; date_fin: string | null; modalite: string | null;
  lieu: string | null; formateur: string | null;
  /** Participants non annulés de la session (tous dossiers confondus). */
  nbParticipants: number;
  /** Demi-journées de la session, avec la présence émargée du stagiaire (null = non émargé). */
  creneaux: { date: string; demi_journee: string; heures: number; statut: string | null }[];
};

export type Contexte = {
  /** Dossier, ou à défaut ce que le plan en dit (contact, entreprise, formation). */
  dossier: Ligne; contact: Ligne | null; entreprise: Ligne | null; formation: Ligne | null;
  plan: Ligne | null; sessions: SessionCtx[]; devis: Ligne[]; factures: Ligne[];
  org: Record<string, string>; cfg: Record<string, string>;
};

const nomFormateur = (f: Ligne | null | undefined) => [f?.prenom, f?.nom].filter(Boolean).join(" ");

/**
 * Charge le contexte depuis un dossier, ou depuis un plan (documents produits
 * dans « Plans de formation »). Sans dossier, le plan tient lieu de dossier.
 */
export async function chargerContexte(sb: Sb, o: { dossierId?: string | null; planId?: string | null }): Promise<Contexte | null> {
  let plan: Ligne | null = null;
  if (o.planId) plan = (await sb.from("plans_formation").select("*").eq("id", o.planId).maybeSingle()).data;
  const dossierId = o.dossierId ?? plan?.dossier_id ?? null;

  let dossier: Ligne | null = null;
  if (dossierId) dossier = (await sb.from("dossiers").select("*").eq("id", dossierId).maybeSingle()).data;
  if (!dossier && !plan) return null;
  if (dossier && !plan) {
    plan = (await sb.from("plans_formation").select("*").eq("dossier_id", dossier.id)
      .order("created_at", { ascending: false }).limit(1).maybeSingle()).data;
  }
  const base: Ligne = dossier ?? {
    id: null, intitule: plan!.nom, contact_id: plan!.contact_id, entreprise_id: plan!.entreprise_id,
    formation_id: plan!.formation_id, date_debut: null, date_fin: null,
  };

  const { data: contact } = base.contact_id
    ? await sb.from("contacts").select("*").eq("id", base.contact_id).maybeSingle() : { data: null };
  const entrepriseId = base.entreprise_id ?? plan?.entreprise_id ?? contact?.entreprise_id ?? null;
  const { data: entreprise } = entrepriseId
    ? await sb.from("entreprises").select("*").eq("id", entrepriseId).maybeSingle() : { data: null };
  const formationId = base.formation_id ?? plan?.formation_id ?? null;
  const { data: formation } = formationId
    ? await sb.from("formations").select("*").eq("id", formationId).maybeSingle() : { data: null };

  // ── Inscriptions du stagiaire ──
  // 1. Celles qui portent ce dossier (lien participant → dossier).
  // 2. À défaut (lien pas encore posé) : celles du bénéficiaire, sans dossier,
  //    sur une session de la même formation.
  let inscriptions: Ligne[] = [];
  if (base.id) {
    const r = await sb.from("session_participants").select("id, session_id, statut, dossier_id")
      .eq("dossier_id", base.id).neq("statut", "annule");
    inscriptions = r.data ?? [];
  }
  let sessionsBrutes: Ligne[] = [];
  if (inscriptions.length) {
    const r = await sb.from("sessions_formation").select("*").in("id", [...new Set(inscriptions.map((p) => p.session_id))]);
    sessionsBrutes = r.data ?? [];
  } else if (base.contact_id) {
    const r = await sb.from("session_participants").select("id, session_id, statut, dossier_id")
      .eq("contact_id", base.contact_id).neq("statut", "annule");
    const libres = ((r.data ?? []) as Ligne[]).filter((p) => !p.dossier_id || p.dossier_id === base.id);
    if (libres.length) {
      const r2 = await sb.from("sessions_formation").select("*").in("id", [...new Set(libres.map((p) => p.session_id))]);
      sessionsBrutes = ((r2.data ?? []) as Ligne[])
        .filter((s) => !formationId || !s.formation_id || s.formation_id === formationId);
      const gardees = new Set(sessionsBrutes.map((s) => s.id));
      inscriptions = libres.filter((p) => gardees.has(p.session_id));
    }
  }
  sessionsBrutes.sort((a, b) => String(a.date_debut).localeCompare(String(b.date_debut)));
  const sessionIds = sessionsBrutes.map((s) => s.id);

  // ── Effectif, formateurs et émargement de ces sessions ──
  const effectif = new Map<string, number>();
  const formateurs = new Map<string, Ligne>();
  let creneaux: Ligne[] = [];
  const statuts = new Map<string, string>();
  if (sessionIds.length) {
    const [rp, rc] = await Promise.all([
      sb.from("session_participants").select("session_id, statut").in("session_id", sessionIds),
      sb.from("emargement_creneaux").select("id, session_id, date, demi_journee, heures")
        .in("session_id", sessionIds).order("date").order("demi_journee", { ascending: false }),
    ]);
    for (const p of rp.data ?? []) {
      if (p.statut !== "annule") effectif.set(p.session_id, (effectif.get(p.session_id) ?? 0) + 1);
    }
    creneaux = rc.data ?? [];
    if (creneaux.length && inscriptions.length) {
      const rs = await sb.from("emargement_signatures").select("creneau_id, statut")
        .in("creneau_id", creneaux.map((c) => c.id)).in("participant_id", inscriptions.map((p) => p.id));
      for (const s of rs.data ?? []) statuts.set(s.creneau_id, s.statut);
    }
    const idsFormateurs = [...new Set(sessionsBrutes.map((s) => s.formateur_id).filter(Boolean))];
    if (idsFormateurs.length) {
      const rf = await sb.from("formateurs").select("id, nom, prenom, specialites").in("id", idsFormateurs);
      for (const f of rf.data ?? []) formateurs.set(f.id, f);
    }
  }
  const sessions: SessionCtx[] = sessionsBrutes.map((s) => ({
    id: s.id, titre: s.titre, date_debut: s.date_debut, date_fin: s.date_fin ?? null,
    modalite: s.modalite ?? null, lieu: s.lieu ?? null,
    formateur: nomFormateur(formateurs.get(s.formateur_id)) || s.formateur || null,
    nbParticipants: effectif.get(s.id) ?? 0,
    creneaux: creneaux.filter((c) => c.session_id === s.id).map((c) => ({
      date: String(c.date).slice(0, 10), demi_journee: c.demi_journee, heures: Number(c.heures) || 0,
      statut: statuts.get(c.id) ?? null,
    })),
  }));

  // ── Devis et factures du dossier ──
  let devis: Ligne[] = [], factures: Ligne[] = [];
  if (base.id) {
    const [rd, rf] = await Promise.all([
      sb.from("devis").select("*").eq("dossier_id", base.id).order("created_at", { ascending: false }),
      sb.from("factures").select("*").eq("dossier_id", base.id).order("date_emission", { ascending: false }),
    ]);
    devis = rd.data ?? []; factures = rf.data ?? [];
  }

  const { data: orgRow } = await sb.from("parametres").select("valeur").eq("cle", "organisme").maybeSingle();
  // Représentant légal, qualité et région de la DREETS : Paramètres → « AGEFICE ».
  const { data: cfgRow } = await sb.from("parametres").select("valeur").eq("cle", "agefice").maybeSingle();

  return {
    dossier: base, contact, entreprise, formation, plan, sessions, devis, factures,
    org: (orgRow?.valeur ?? {}) as Record<string, string>,
    cfg: (cfgRow?.valeur ?? {}) as Record<string, string>,
  };
}

const MODES: Record<string, string> = {
  virement: "virement", cb: "carte bancaire", carte: "carte bancaire", cheque: "chèque", "chèque": "chèque",
  especes: "espèces", "espèces": "espèces", prelevement: "prélèvement", "prélèvement": "prélèvement",
};

/** Pré-remplissage déterministe, et ce que l'utilisateur doit vérifier avant de signer. */
export function preremplir(x: Contexte, aujourdhui: string = partiesLocales().date): { champs: Champs; avertissements: string[] } {
  const c = champsVides();
  const av: string[] = [];
  const { org, cfg, contact, entreprise, formation, plan, sessions, dossier } = x;

  // ── Déclarant ──
  c.responsable = [cfg.responsable_prenom, cfg.responsable_nom].filter(Boolean).join(" ");
  c.qualite = cfg.responsable_qualite ?? "";
  if (!c.responsable) av.push("Le responsable de l'organisme n'est pas renseigné (Paramètres, carte « AGEFICE » : représentant légal et qualité).");
  c.organisme = org.nom ?? "";
  c.nda = org.nda ?? "";
  if (!c.nda) av.push("Le numéro de déclaration d'activité n'est pas renseigné dans Paramètres.");
  c.region = cfg.prefet_region ?? "";
  if (!c.region) av.push("La région de la DREETS/DEETS n'est pas renseignée (Paramètres, carte « AGEFICE »).");

  // ── Stagiaire ──
  c.stagiaire = [contact?.prenom, String(contact?.nom ?? "").toUpperCase()].filter(Boolean).join(" ");
  if (!c.stagiaire) av.push("Le dossier n'a pas de bénéficiaire : indiquez le nom et le prénom du stagiaire.");
  c.entreprise = entreprise?.raison_sociale ?? "";
  if (!c.entreprise) av.push("Aucune entreprise rattachée au stagiaire : indiquez sa raison sociale (ligne « de : »).");

  // ── Formation ──
  c.intitule = formation?.intitule || plan?.nom || dossier.intitule || "";
  const debut = sessions[0]?.date_debut ?? dossier.date_debut ?? null;
  const derniere = sessions.at(-1);
  const fin = derniere?.date_fin ?? derniere?.date_debut ?? dossier.date_fin ?? null;
  c.date_debut = debut ? String(debut).slice(0, 10) : "";
  c.date_fin = fin ? String(fin).slice(0, 10) : "";
  if (!sessions.length) av.push("Aucune session rattachée à ce dossier : les dates, le formateur, l'effectif et les durées sont à vérifier (étape « Formation » du dossier).");
  else if (c.date_fin && c.date_fin > aujourdhui) av.push("La formation n'est pas terminée : l'attestation se produit en fin de parcours.");

  const noms = [...new Set(sessions.map((s) => (s.formateur ?? "").trim()).filter(Boolean))];
  c.formateur = noms.length ? noms.map((n) => `${n}, formateur`).join(" ; ") : (formation?.formateur ? `${formation.formateur}, formateur` : "");
  if (!c.formateur) av.push("Le formateur n'est pas renseigné sur la session : indiquez son nom et sa qualité.");

  // Effectif : le plus grand nombre de participants des sessions du dossier.
  const effectif = Math.max(0, ...sessions.map((s) => s.nbParticipants));
  c.nb_participants = nb(effectif || Number(plan?.nb_participants) || 1);

  // ── Durées prévues / réalisées, par modalité ──
  const parSession: SessionDuree[] = sessions.map((s) => ({
    modalite: s.modalite, nbParticipants: s.nbParticipants,
    heuresPlanifiees: s.creneaux.reduce((a, k) => a + k.heures, 0),
    heuresPresent: s.creneaux.filter((k) => k.statut === "present").reduce((a, k) => a + k.heures, 0),
    emargees: s.creneaux.filter((k) => k.statut !== null).length,
  }));
  const dureePrevue = Number(plan?.duree_heures ?? formation?.duree_heures ?? 0);
  const modaliteSansSession = String(plan?.modalite ?? formation?.modalite ?? "presentiel");
  const { durees, realiseeEstimee, sansPlanning } = repartirDurees(
    parSession.length ? parSession
      : [{ modalite: modaliteSansSession, nbParticipants: effectif || Number(plan?.nb_participants) || 1, heuresPlanifiees: 0, heuresPresent: 0, emargees: 0 }],
    dureePrevue,
  );
  poserDurees(c, durees);

  const tousCreneaux = sessions.flatMap((s) => s.creneaux);
  const absences = tousCreneaux.filter((k) => k.statut === "absent" || k.statut === "excuse").length;
  const nonSignes = tousCreneaux.filter((k) => k.statut === null).length;
  if (sansPlanning && dureePrevue > 0) {
    av.push(`Aucune demi-journée d'émargement planifiée : la durée prévue du plan (${nb(dureePrevue)} h) est reprise en prévue ET en réalisée. Vérifiez la durée réellement suivie.`);
  } else if (sansPlanning) {
    av.push("Durée de la formation inconnue (ni émargement, ni durée sur le plan) : saisissez les heures prévues et réalisées.");
  } else {
    const planifie = parSession.reduce((a, s) => a + s.heuresPlanifiees, 0);
    if (dureePrevue > 0 && Math.abs(planifie - dureePrevue) >= 0.5) {
      av.push(`Les demi-journées planifiées totalisent ${nb(planifie)} h, le plan de formation en prévoit ${nb(dureePrevue)} h : la durée prévue reprend le planning.`);
    }
    if (absences) av.push(`${absences} demi-journée(s) émargée(s) « absent » ou « excusé » : elles ne sont pas comptées dans la durée réalisée.`);
    if (realiseeEstimee) av.push("Aucun émargement du stagiaire sur au moins une session : sa durée réalisée reprend la durée planifiée. À vérifier avant de signer.");
    else if (nonSignes) av.push(`${nonSignes} demi-journée(s) planifiée(s) sans émargement du stagiaire : elles ne sont pas comptées dans la durée réalisée.`);
  }
  const mixtes = sessions.filter((s) => s.modalite === "mixte");
  if (mixtes.length) {
    const l = ligneDe("mixte", mixtes[0].nbParticipants);
    av.push(`Session mixte : toutes ses heures sont rangées en ${LIBELLE_DUREE[l]}. Répartissez la part à distance (synchrone ou asynchrone).`);
  }

  // ── Règlement : attesté seulement si les factures du dossier sont réglées ──
  const factures = x.factures.filter((f) => f.statut !== "annulee" && f.statut !== "brouillon");
  if (factures.length) {
    const total = factures.reduce((a, f) => a + Number(f.total_ht || 0), 0);
    c.montant = montant(total);
    c.montant_lettres = montantEnLettres(total);
    const impayees = factures.filter((f) => f.statut !== "payee");
    const modes = [...new Set(factures.map((f) => String(f.mode_reglement ?? "").trim().toLowerCase()).filter(Boolean))];
    c.mode_reglement = modes.map((m) => MODES[m] ?? m).join(", ");
    c.date_reglement = [...new Set(factures.map((f) => f.date_reglement).filter(Boolean).map((d) => dateFr(String(d))))].join(", ");
    if (impayees.length) {
      av.push(`Facture(s) non réglée(s) dans le CRM (${impayees.map((f) => f.numero).join(", ")}) : le règlement n'est pas attesté. Cochez « Attester le règlement » seulement s'il a bien eu lieu.`);
    } else {
      c.reglement = "oui";
      if (!c.mode_reglement) av.push("Le mode de règlement n'est pas renseigné sur la facture : indiquez-le.");
      if (!c.date_reglement) av.push("La date de règlement n'est pas renseignée sur la facture : indiquez-la.");
    }
  } else {
    const d = x.devis.find((v) => v.statut === "accepte") ?? x.devis[0];
    if (d) {
      c.montant = montant(Number(d.total_ht || 0));
      c.montant_lettres = montantEnLettres(Number(d.total_ht || 0));
      av.push(`Aucune facture émise pour ce dossier : le montant est repris du devis ${d.numero} et le règlement n'est pas attesté. Joignez la facture acquittée, ou cochez « Attester le règlement ».`);
    } else {
      av.push("Ni facture ni devis sur ce dossier : le règlement n'est pas attesté (joindre la facture acquittée à l'envoi).");
    }
  }

  // ── Signature ──
  c.fait_a = org.ville ?? "";
  c.fait_le = aujourdhui;
  c.signataire_of = [c.responsable, c.qualite].filter(Boolean).join(", ");
  c.signataire_stagiaire = c.stagiaire;
  return { champs: normaliser(c), avertissements: av };
}

/** En-tête de l'organisme (logo, cachet et signature s'ils sont joignables) pour le document. */
export async function enTeteOrganisme(sb: Sb, org: Record<string, string>): Promise<EnTete> {
  let logo: Uint8Array | null = null;
  if (org.logo_url) {
    try {
      const r = await fetch(org.logo_url);
      if (r.ok) logo = new Uint8Array(await r.arrayBuffer());
    } catch (e) { console.error("attestation AGEFICE : logo", e); }
  }
  return { ...org, logo, cachet: await chargerCachet(sb, org) };
}

/** Modèle officiel embarqué avec le code (republié chaque campagne par l'AGEFICE). */
export const lireGabarit = () => Deno.readFile(new URL("./attestation_assiduite_2025_2026.pdf", import.meta.url));

/** Écrit les champs sur le modèle officiel. */
export async function produirePdf(sb: Sb, champs: Champs, org: Record<string, string>): Promise<Uint8Array> {
  return await remplirAttestationAgefice(await lireGabarit(), champs, await enTeteOrganisme(sb, org));
}
