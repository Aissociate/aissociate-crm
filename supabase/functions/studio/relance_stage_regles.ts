// Relance des espaces en Stage (contrat gratuit de 30 jours, 200 missions par mois) — règles PURES, testées.
//
// Deux motifs, repérés chaque jour (relance_stage.ts) :
//   « heures »  : l'espace a consommé au moins 80 % des heures du mois ;
//   « inactif » : l'espace a au moins 7 jours et aucune demande n'a été faite depuis 7 jours.
// Garde-fous : une relance au plus par motif et par mois, jamais deux relances à moins de
// 7 jours d'écart pour un même espace, et deux relances « inactif » au plus dans la vie d'un
// espace (un client qui ne répond pas n'est pas relancé indéfiniment).
// Les textes des deux e-mails sont ici : toute modification passe par l'accord d'Aissociate.

import { ACTIONS_PAR_HEURE, CONTRATS, libelleTemps } from "./contrats.ts";

export const FONCTION_JOB = "studio-relance-stage";
/** Clé de `parametres` : { actif, a_blanc, exclus[] }. Absente = désactivée. */
export const CLE_PARAMETRE = "studio_relance_stage";
export const SEUIL_HEURES = 0.8;
export const JOURS_INACTIF = 7;
export const JOURS_ENTRE_RELANCES = 7;
export const INACTIF_MAX = 2;
const JOUR = 86_400_000;

export type Motif = "heures" | "inactif";

export type Reglage = { actif: boolean; a_blanc: boolean; exclus: string[] };

/** Lecture prudente du réglage : désactivé et « à blanc » tant que rien ne dit le contraire. */
export function lireReglage(v: unknown): Reglage {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    actif: o.actif === true,
    a_blanc: o.a_blanc !== false,
    exclus: Array.isArray(o.exclus) ? o.exclus.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [],
  };
}

export type EspaceStage = {
  id: string; nom: string; created_at: string;
  /** Demandes permises par mois (10 h = 200) ; null = sans limite, jamais relancé pour ses heures. */
  quota: number | null;
  /** Demandes comptées ce mois-ci (même compte que le quota du Studio). */
  demandes_mois: number;
  /** Dernière demande d'un responsable, tous mois confondus ; null = jamais. */
  derniere_demande: string | null;
  proprietaire: { email: string; prenom: string | null } | null;
};

export type RelanceFaite = { workspace_id: string; motif: Motif; mois: string; envoyee_le: string };

export type Relance = {
  espace: EspaceStage; motif: Motif; mois: string;
  /** Part des heures du mois consommée, de 0 à 1 (0 sans quota). */
  part: number;
  /** Vrai si l'espace n'a jamais reçu de demande. */
  jamais: boolean;
};

/** Mois du compteur (UTC, comme le quota du Studio) : « 2026-12 ». */
export const moisDe = (d: Date) => d.toISOString().slice(0, 7);

const emailValide = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

/**
 * Espaces à relancer aujourd'hui, un motif au plus par espace (« heures » passe avant « inactif »).
 * `domainesExclus` écarte les comptes de contrôle ; `exclus` les adresses qui ont demandé à ne plus être relancées.
 */
export function aRelancer(
  espaces: EspaceStage[], faites: RelanceFaite[], maintenant: Date,
  o: { exclus?: string[]; domainesExclus?: string[] } = {},
): Relance[] {
  const mois = moisDe(maintenant), t = maintenant.getTime();
  const exclus = new Set((o.exclus ?? []).map((e) => e.toLowerCase()));
  const sortie: Relance[] = [];
  for (const e of espaces) {
    const email = String(e.proprietaire?.email ?? "").trim().toLowerCase();
    if (!emailValide(email) || exclus.has(email)) continue;
    if ((o.domainesExclus ?? []).some((d) => email.endsWith(`@${d.toLowerCase()}`))) continue;
    const passees = faites.filter((f) => f.workspace_id === e.id);
    if (passees.some((f) => t - new Date(f.envoyee_le).getTime() < JOURS_ENTRE_RELANCES * JOUR)) continue;
    const dejaCeMois = (m: Motif) => passees.some((f) => f.motif === m && f.mois === mois);

    const part = e.quota && e.quota > 0 ? e.demandes_mois / e.quota : 0;
    if (part >= SEUIL_HEURES) {
      if (!dejaCeMois("heures")) sortie.push({ espace: e, motif: "heures", mois, part, jamais: false });
      continue; // un espace qui travaille n'est pas « inactif »
    }
    const age = t - new Date(e.created_at).getTime();
    const silence = e.derniere_demande ? t - new Date(e.derniere_demande).getTime() : Infinity;
    if (!Number.isFinite(age) || age < JOURS_INACTIF * JOUR || silence < JOURS_INACTIF * JOUR) continue;
    if (dejaCeMois("inactif") || passees.filter((f) => f.motif === "inactif").length >= INACTIF_MAX) continue;
    sortie.push({ espace: e, motif: "inactif", mois, part, jamais: !e.derniere_demande });
  }
  return sortie;
}

// ── Textes ───────────────────────────────────────────────────────────────────

/** « 8 h 30 », « 10 h ». */
export function heuresLisibles(heures: number): string {
  const minutes = Math.round(heures * 60);
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

const nombre = (n: number) => String(n).replace(".", ",");
const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dateLongue = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Indian/Reunion" });

/** Les contrats payants, tels que la grille les vend (contrats.ts) : une ligne chacun. */
export function lignesContrats(): string[] {
  return CONTRATS.filter((c) => c.prix > 0).map((c) =>
    `${c.nom} : ${libelleTemps(c.heures)}, ${c.badges} outils reliés — ${c.prix} € HT par mois`);
}

export type Courriel = { objet: string; texte: string; html: string };

type Bloc = string | { liste: string[] } | { bouton: string; lien: string };

function composer(objet: string, blocs: Bloc[]): Courriel {
  const texte = blocs.map((b) => typeof b === "string" ? b : "liste" in b ? b.liste.map((l) => `- ${l}`).join("\n") : `${b.bouton} : ${b.lien}`).join("\n\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#17120e;max-width:560px">${blocs.map((b) =>
    typeof b === "string" ? `<p>${echapper(b)}</p>`
      : "liste" in b ? `<ul>${b.liste.map((l) => `<li>${echapper(l)}</li>`).join("")}</ul>`
      : `<p><a href="${echapper(b.lien)}" style="display:inline-block;background:#17120e;color:#fff;text-decoration:none;padding:10px 18px">${echapper(b.bouton)}</a></p>`).join("")}</div>`;
  return { objet, texte, html };
}

const PIED = "Vous ne souhaitez plus recevoir ces rappels ? Répondez « stop » à cet e-mail.";

/** E-mail envoyé au propriétaire de l'espace. `site` : adresse du site, sans barre finale. */
export function courriel(r: Relance, site: string): Courriel {
  const prenom = String(r.espace.proprietaire?.prenom ?? "").trim();
  const bonjour = `Bonjour${prenom ? ` ${prenom}` : ""},`;
  const nom = r.espace.nom.replace(/^µ/, "").trim();
  const espace = nom ? ` « ${nom} »` : "";
  const demo: Bloc = { bouton: "Choisir un créneau de démo", lien: `${site}/#capture` };

  if (r.motif === "heures") {
    const total = r.espace.quota ?? 0;
    const faites = Math.min(total, r.espace.demandes_mois);
    return composer("Vos agents arrivent au bout de leurs missions du mois", [
      bonjour,
      `Ce mois-ci, les agents de votre Studio IA${espace} ont déjà traité ${faites} missions sur les ${total} de leur stage (${heuresLisibles(faites / ACTIONS_PAR_HEURE)} de travail). C'est bon signe : ils vous sont utiles.`,
      `Une fois les ${total} missions atteintes, ils attendent le 1er du mois suivant pour reprendre. Pour qu'ils continuent sans interruption, vous pouvez leur signer un contrat, sans engagement :`,
      { liste: lignesContrats() },
      { bouton: "Voir les contrats", lien: `${site}/studio/reglages/perimetre/contrat` },
      "Vous hésitez entre deux contrats ? Prenons 20 minutes en visio : nous regardons ensemble ce que vos agents font déjà pour vous, et ce qu'ils pourraient faire de plus.",
      demo,
      "Une question ? Répondez simplement à cet e-mail.",
      "L'équipe Aissociate",
      PIED,
    ]);
  }
  return composer(r.jamais ? "Vos agents attendent leur première mission" : "Vos agents n'ont rien eu à faire cette semaine", [
    bonjour,
    r.jamais
      ? `Votre Studio IA${espace} est prêt depuis le ${dateLongue(r.espace.created_at)}, mais vos agents n'ont pas encore reçu de mission.`
      : `Les agents de votre Studio IA${espace} n'ont reçu aucune demande depuis le ${dateLongue(String(r.espace.derniere_demande))}.`,
    r.jamais
      ? "Le plus simple pour commencer : ouvrez votre Studio. Une première mission, préparée pour votre activité, vous y attend ; elle se lance en un clic et vous rend un résultat en quelques minutes."
      : "Une idée pour reprendre : confiez-leur la tâche qui vous a pris le plus de temps cette semaine. Une phrase suffit, ils préparent et vous validez.",
    { bouton: "Ouvrir mon Studio IA", lien: `${site}/studio` },
    "Vous préférez qu'on vous montre ? Prenons 20 minutes en visio : nous partons de votre activité et vous repartez avec une première mission réglée.",
    demo,
    "Votre stage reste gratuit pendant 30 jours ; ensuite vos agents se mettent en sommeil, sans rien perdre, jusqu'à votre contrat. Une question ? Répondez simplement à cet e-mail.",
    "L'équipe Aissociate",
    PIED,
  ]);
}

/** Action à faire posée sur la fiche du contact dans le CRM, pour le conseiller. */
export function descriptionAction(r: Relance): string {
  const nom = r.espace.nom.replace(/^µ/, "").trim() || "sans nom";
  if (r.motif === "heures") {
    return `Studio IA — stage « ${nom} » : ${Math.round(r.part * 100)} % des heures du mois consommées. E-mail envoyé (démo en visio et rappel des contrats). À faire : appeler pour proposer un contrat.`;
  }
  return `Studio IA — stage « ${nom} » : ${r.jamais ? "aucune mission depuis la création de l'espace" : `aucune demande depuis ${JOURS_INACTIF} jours`}. E-mail envoyé (démo en visio). À faire : appeler pour aider au démarrage.`;
}
