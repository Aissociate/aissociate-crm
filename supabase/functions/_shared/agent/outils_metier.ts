// Outils « métier » de l'agent : commercial (entreprises, opportunités, devis,
// factures, leads), formation (dossiers, plans, sessions, inscriptions,
// émargement, évaluations) et production de documents (PDF devis/facture,
// documents AGEFICE).
//
// Même contrat que les outils historiques d'index.ts :
//   • lecture  → client RLS de l'utilisateur, montants masqués sans droit finances ;
//   • écriture → `proposer_*` : on vérifie la cible et on rédige la description
//     de la proposition ; l'exécution n'a lieu qu'après validation explicite,
//     avec le JWT de l'utilisateur (la RLS s'applique aussi à l'exécution).
//
// Chaque fonction renvoie `null` quand l'outil ne relève pas de ce module :
// index.ts garde ainsi la main sur ses propres outils.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { journaliserEmail } from "../journal_email.ts";
import { blocageSession, jourLocal, messageAttestation, TYPE_ATTESTATION } from "../attestation.ts";
import { chargerAttestations } from "../attestation_donnees.ts";
import { genererLienVisio, lienVisioValide, modaliteAvecVisio } from "../visio.ts";

export type DroitsMetier = {
  contacts?: boolean; dossiers?: boolean; formations?: boolean; pipeline?: boolean;
  entreprises?: boolean; devis?: boolean; agenda?: boolean; leads?: boolean;
};

export type CtxMetier = {
  db: SupabaseClient;
  user: { id: string };
  isDirection: boolean;
  finances: boolean;
  droits: DroitsMetier;
};

export type ExecMetier = {
  db: SupabaseClient;
  authHeader: string;
  supabaseUrl: string;
  /** Origine du CRM (liens publics d'émargement, d'évaluation). */
  origin: string | null;
};

type Res = { ok: true; entite: string; entite_id: string | null; resultat?: unknown } | { ok: false; erreur: string };
type Tool = (name: string, description: string, properties: Record<string, unknown>, required?: string[]) => void;

const str = (v: unknown): string | null => (v == null || v === "" ? null : String(v));
const num = (v: unknown): number | null => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const plusJours = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const fullName = (p: string | null | undefined, n: string | null | undefined) => `${p ?? ""} ${n ?? ""}`.trim();

const DEVIS_STATUTS = ["brouillon", "envoye", "accepte", "refuse", "expire"];
const FACTURE_STATUTS = ["brouillon", "envoyee", "payee", "annulee"];
const DEMIS = { matin: "Matin", apres_midi: "Après-midi" } as const;
const TYPES_DOCUMENT = ["devis_pdf", "facture_pdf", "agefice_demande", "convention", "feuille_emargement", "attestation_assiduite", "convocation", "attestation_formation"];
const AGEFICE: Record<string, string> = {
  agefice_demande: "demande", convention: "convention",
  feuille_emargement: "emargement", attestation_assiduite: "attestation",
};
/** Pièces créées avec un dossier (miroir de src/lib/dossierClient.ts). */
const PIECES_DEFAUT = [
  "Devis signé", "Programme de formation", "Convention / contrat de formation",
  "Pièce d'identité du bénéficiaire", "Justificatif d'éligibilité", "Demande de prise en charge",
  "Feuille d'émargement", "Attestation d'assiduité", "Attestation CPF", "RIB", "Avis Sirene",
];

// ─────────────────────────────────────────────────────────────────────────────
// Catalogue
// ─────────────────────────────────────────────────────────────────────────────

export function definitionsMetier(ctx: CtxMetier, tool: Tool): void {
  const on = (k: keyof DroitsMetier) => ctx.droits[k] !== false;
  const ligneDevis = {
    type: "object",
    properties: {
      designation: { type: "string" }, description: { type: "string" },
      quantite: { type: "number" }, unite: { type: "string", description: "heure, jour, forfait, personne…" },
      prix_unitaire_ht: { type: "number" },
    },
    required: ["designation", "quantite", "prix_unitaire_ht"],
  };

  // ── Lectures ──
  if (on("contacts")) {
    tool("lire_conversation_enregistree",
      "Transcription et compte-rendu d'une conversation enregistrée (appel, rendez-vous) : point de départ pour proposer les suites à donner dans le CRM. Le compte-rendu est déjà déposé sur la fiche du contact lié : ne pas le reproposer en note.",
      { conversation_id: { type: "string" } }, ["conversation_id"]);
  }
  if (on("devis")) {
    tool("fiche_devis", "Détail d'un devis : en-tête, lignes, contact et dossier liés.",
      { devis_id: { type: "string" }, numero: { type: "string" } });
  }
  if (ctx.finances && on("devis")) {
    tool("lister_factures", "Factures (numéro, statut, échéance, objet, total, règlement).",
      { statut: { type: "string", enum: FACTURE_STATUTS }, contact_id: { type: "string" } });
  }
  if (on("dossiers")) {
    tool("lister_financeurs", "Financeurs actifs (CPF, OPCO, AGEFICE…) avec leur id — à utiliser avant de rattacher un financeur.", {});
    tool("lister_plans", "Plans de formation (nom, statut, effectif, dates), filtrables par contact ou dossier. Nécessaires pour les documents AGEFICE.",
      { contact_id: { type: "string" }, dossier_id: { type: "string" } });
  }
  if (on("agenda")) {
    tool("fiche_session", "Détail d'une session : statut au calendrier (envisage, valide, realise, non_realise), participants inscrits, demi-journées d'émargement, liens d'évaluation, et pour chaque participant si son attestation de formation peut être envoyée (émargement complet) ou le motif qui l'empêche.",
      { session_id: { type: "string" } }, ["session_id"]);
  }

  // ── Écritures (propositions) ──
  if (on("contacts")) {
    tool("proposer_maj_contact",
      "Propose de compléter ou corriger la fiche d'un contact (coordonnées, qualification, rattachement entreprise). Ne renseigner que les champs à modifier.",
      {
        contact_id: { type: "string" }, prenom: { type: "string" }, nom: { type: "string" },
        email: { type: "string" }, telephone: { type: "string" }, ville: { type: "string" }, fonction: { type: "string" },
        besoin_resume: { type: "string" }, formation_envisagee: { type: "string" },
        financement_envisage: { type: "string" }, interet: { type: "string" },
        entreprise_id: { type: "string", description: "Entreprise à rattacher (id vu via rechercher_entreprises)" },
      }, ["contact_id"]);
    tool("proposer_action_faite",
      "Propose de marquer comme faite une action/relance planifiée (id vu via lister_actions_a_faire), avec un compte-rendu facultatif.",
      { action_id: { type: "string" }, compte_rendu: { type: "string" } }, ["action_id"]);
  }
  if (on("entreprises")) {
    tool("proposer_creation_entreprise",
      "Propose de créer une entreprise (vérifier d'abord qu'elle n'existe pas avec rechercher_entreprises), éventuellement rattachée à un contact.",
      {
        raison_sociale: { type: "string" }, siret: { type: "string" }, ville: { type: "string" },
        secteur: { type: "string" }, telephone: { type: "string" }, email: { type: "string" },
        contact_id: { type: "string", description: "Contact à rattacher à cette entreprise" },
      }, ["raison_sociale"]);
  }
  if (on("pipeline")) {
    tool("proposer_creation_opportunite",
      "Propose de créer une opportunité commerciale dans le pipeline (clé d'étape existante, défaut « nouveau »).",
      {
        titre: { type: "string" }, contact_id: { type: "string" }, entreprise_id: { type: "string" },
        montant: { type: "number" }, etape: { type: "string" }, probabilite: { type: "number" },
        date_cloture_prev: { type: "string", description: "AAAA-MM-JJ" }, notes: { type: "string" },
      }, ["titre"]);
  }
  if (on("devis") && ctx.finances) {
    tool("proposer_creation_devis",
      "Propose de créer un devis en brouillon (numéro attribué automatiquement, TVA exonérée comme les devis du CRM). Rattaché au dossier client du contact s'il existe ; sinon le dossier s'ouvrira à son inscription à une session (n'en propose pas la création, sauf demande explicite). Prix : partir du catalogue (catalogue_formations) sauf indication contraire.",
      {
        contact_id: { type: "string" }, objet: { type: "string" },
        lignes: { type: "array", items: ligneDevis },
        formation_id: { type: "string" }, financeur_id: { type: "string" },
        date_validite: { type: "string", description: "AAAA-MM-JJ (défaut : +30 jours)" },
        conditions: { type: "string" },
        generer_pdf: { type: "boolean", description: "Générer aussi le PDF du devis" },
      }, ["contact_id", "objet", "lignes"]);
    tool("proposer_maj_statut_devis", "Propose de changer le statut d'un devis.",
      { devis_id: { type: "string" }, statut: { type: "string", enum: DEVIS_STATUTS } }, ["devis_id", "statut"]);
  }
  if (on("devis") && ctx.finances && ctx.isDirection) {
    tool("proposer_creation_facture",
      "Propose de créer une facture en brouillon à partir d'un devis (lignes et montants repris).",
      { devis_id: { type: "string" }, date_echeance: { type: "string", description: "AAAA-MM-JJ (défaut : +30 jours)" } }, ["devis_id"]);
    tool("proposer_maj_statut_facture",
      "Propose de changer le statut d'une facture (ex. payée, avec date et mode de règlement).",
      {
        facture_id: { type: "string" }, statut: { type: "string", enum: FACTURE_STATUTS },
        date_reglement: { type: "string", description: "AAAA-MM-JJ" }, mode_reglement: { type: "string" },
      }, ["facture_id", "statut"]);
  }
  if (on("dossiers")) {
    tool("proposer_creation_dossier",
      "Propose d'ouvrir un dossier client (un par couple contact + formation ; l'existant est réutilisé), avec sa checklist de pièces.",
      { contact_id: { type: "string" }, formation_id: { type: "string" }, financeur_id: { type: "string" } }, ["contact_id"]);
    tool("proposer_creation_plan",
      "Propose de créer un plan de formation (programme repris du catalogue) pour un contact — préalable aux documents AGEFICE.",
      {
        contact_id: { type: "string" }, formation_id: { type: "string" }, dossier_id: { type: "string" },
        nom: { type: "string" }, nb_participants: { type: "number" },
        dates_session: { type: "string", description: "Texte libre, ex. « 12 et 13 novembre 2026 »" },
        objectifs: { type: "string" },
      }, ["contact_id", "formation_id"]);
    tool("proposer_generation_document",
      "Propose de générer un document : PDF d'un devis (devis_id) ou d'une facture (facture_id) ; un document AGEFICE à partir d'un plan (plan_id) : demande préalable, convention, feuille d'émargement ; l'attestation d'assiduité et de règlement AGEFICE de fin de parcours (type « attestation_assiduite », à partir du dossier : dossier_id, ou à défaut plan_id) : le modèle officiel de l'AGEFICE rempli depuis les sessions du dossier, l'émargement du stagiaire et la facture — le résultat liste les points à vérifier, à relayer tels quels à l'utilisateur, qui peut tout corriger dans le dossier (étape « Après la formation », « Préparer l'attestation ») ; ou les convocations d'une session (type « convocation », session_id vu via lister_sessions) : un PDF par stagiaire inscrit (défaut), ou une seule convocation commune listant plusieurs stagiaires avec groupee=true ; contact_ids limite aux stagiaires voulus. Les convocations sont rangées dans le dossier Qualiopi de la session et deviennent joignables à un email : le résultat donne leur clé de pièce jointe (« qualiopi:… »), aussi renvoyée par lister_pieces_jointes pour le contact du stagiaire. Enfin l'attestation de formation des stagiaires (type « attestation_formation », session_id, contact_ids facultatif) : session validée au calendrier et terminée ; elle est rangée dans le dossier Qualiopi et s'envoie avec proposer_envoi_attestation, jamais en pièce jointe d'un autre email. Ne pas la confondre avec l'attestation d'assiduité AGEFICE.",
      {
        type: { type: "string", enum: TYPES_DOCUMENT },
        devis_id: { type: "string" }, facture_id: { type: "string" }, plan_id: { type: "string" },
        dossier_id: { type: "string", description: "Attestation d'assiduité AGEFICE : le dossier du stagiaire (vu via fiche_dossier ou lister_dossiers)" },
        session_id: { type: "string", description: "Requis pour une convocation ou une attestation de formation" },
        contact_ids: { type: "array", items: { type: "string" }, description: "Convocation ou attestation de formation : limiter à ces stagiaires (défaut : tous les inscrits)" },
        groupee: { type: "boolean", description: "Convocation : true = un seul PDF pour tous les stagiaires retenus ; false (défaut) = un PDF par stagiaire" },
      }, ["type"]);
  }
  if (on("contacts") || on("agenda")) {
    tool("lien_visio",
      "Donne le lien de visio Jitsi Meet à transmettre (e-mail d'invitation, rendez-vous, relance, démonstration). contact_id : salle de visio du contact ; session_id : visioformation de la session ; sinon titre : salle ponctuelle. Renvoie le lien déjà enregistré, ou en crée un nouveau (`enregistre: false`) : le passer alors dans `lien_visio` de proposer_envoi_email ou de proposer_creation_action (contact), ou de proposer_lien_visio_session (session), pour qu'il soit conservé à la validation. Toujours passer par cet outil : ne jamais inventer un lien de visio.",
      {
        contact_id: { type: "string" }, session_id: { type: "string" },
        titre: { type: "string", description: "Nom de la salle quand il n'y a ni contact ni session (ex. « Démo Studio IA »)" },
      });
  }
  if (on("agenda")) {
    tool("proposer_lien_visio_session",
      "Propose d'enregistrer un lien de visioformation sur une session qui n'en a pas (ou de le remplacer). Sans lien_visio, un lien Jitsi Meet est généré à la validation.",
      {
        session_id: { type: "string" },
        lien_visio: { type: "string", description: "Lien renvoyé par l'outil lien_visio, ou lien existant (https://…)" },
      }, ["session_id"]);
    tool("proposer_creation_session",
      "Propose de planifier une session de formation. En distanciel ou mixte, un lien de visioformation Jitsi Meet est généré à la création (sauf si lien_visio est fourni) ; fiche_session le restitue.",
      {
        titre: { type: "string" }, formation_id: { type: "string" }, dossier_id: { type: "string" },
        date_debut: { type: "string", description: "AAAA-MM-JJTHH:MM" }, date_fin: { type: "string", description: "AAAA-MM-JJTHH:MM" },
        lieu: { type: "string" }, modalite: { type: "string", enum: ["presentiel", "distanciel", "mixte"] },
        lien_visio: { type: "string", description: "Lien de visio déjà existant (https://…). Vide : généré automatiquement en distanciel ou mixte." },
        formateur: { type: "string" },
      }, ["titre", "date_debut"]);
    tool("proposer_inscription_session",
      "Propose d'inscrire un contact à une session (sans doublon).",
      { session_id: { type: "string" }, contact_id: { type: "string" } }, ["session_id", "contact_id"]);
    tool("proposer_envoi_emargement",
      "Propose d'ouvrir les demi-journées d'émargement d'une date et d'envoyer à chaque participant inscrit (avec e-mail) le lien de sa feuille.",
      {
        session_id: { type: "string" }, date: { type: "string", description: "AAAA-MM-JJ" },
        demi_journees: { type: "array", items: { type: "string", enum: ["matin", "apres_midi"] } },
      }, ["session_id", "date", "demi_journees"]);
    tool("proposer_envoi_attestation",
      "Propose d'envoyer par e-mail leur attestation de formation (PDF) à des stagiaires d'une session. Refusé si la session n'est pas validée et terminée, ou si l'émargement d'un stagiaire n'est pas complet : consulter d'abord fiche_session (champ attestation de chaque participant) et ne passer que ceux dont envoi_possible vaut true ; pour les autres, dire à l'utilisateur le motif. Le PDF est produit au moment de l'envoi : inutile de le générer avant. Rien ne part sans validation.",
      {
        session_id: { type: "string" },
        participant_ids: { type: "array", items: { type: "string" }, description: "Champ id des participants dans fiche_session (pas l'id du contact)" },
        objet: { type: "string", description: "Objet de l'e-mail (facultatif)" },
        message: { type: "string", description: "Texte de l'e-mail sans « Bonjour » ni signature, ajoutés automatiquement (facultatif)" },
      }, ["session_id", "participant_ids"]);
    tool("proposer_envoi_evaluation",
      "Propose d'envoyer l'évaluation de fin de formation : « chaud » (envoyée tout de suite) ou « froid » (créée maintenant, à envoyer à J+30 depuis la page Évaluations).",
      {
        type: { type: "string", enum: ["chaud", "froid"] }, contact_id: { type: "string" },
        session_id: { type: "string" }, dossier_id: { type: "string" },
      }, ["type", "contact_id"]);
  }
  if (ctx.isDirection && on("leads")) {
    tool("proposer_conversion_lead",
      "Propose de convertir une demande entrante du site (id vu via lister_leads) en contact prospect (réutilise le contact existant s'il a le même e-mail).",
      { lead_id: { type: "string" } }, ["lead_id"]);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Lectures
// ─────────────────────────────────────────────────────────────────────────────

export async function lireMetier(ctx: CtxMetier, name: string, a: Record<string, unknown>): Promise<unknown | null> {
  const { db, finances } = ctx;
  switch (name) {
    case "lire_conversation_enregistree": {
      const { data: c } = await db.from("conversations")
        .select("id, titre, telephone, contact_id, demarree_at, duree_secondes, statut, transcription, compte_rendu, action_id")
        .eq("id", String(a.conversation_id)).maybeSingle();
      if (!c) return { erreur: "Conversation introuvable (ou hors de votre périmètre)." };
      if (c.statut !== "traitee") return { erreur: `Conversation pas encore transcrite (statut : ${c.statut}).` };
      const contact = c.contact_id
        ? (await db.from("contacts").select("id, nom, prenom, email, telephone, statut_prospect").eq("id", c.contact_id).maybeSingle()).data
        : null;
      const transcription = String(c.transcription ?? "");
      return {
        interlocuteur: contact ?? { titre: c.titre, telephone: c.telephone, note: "Aucune fiche liée : la retrouver (rechercher_contacts) ou proposer sa création." },
        date: c.demarree_at, duree_minutes: Math.round(Number(c.duree_secondes ?? 0) / 60),
        compte_rendu_depose_sur_la_fiche: Boolean(c.action_id),
        analyse: c.compte_rendu,
        transcription: transcription.length > 24000 ? `${transcription.slice(0, 24000)}
[…transcription tronquée]` : transcription,
      };
    }
    case "fiche_devis": {
      let q = db.from("devis").select("id, numero, statut, date_emission, date_validite, objet, conditions, total_ht, total_ttc, contact_id, dossier_id, financeur_id, fichier_url");
      q = a.devis_id ? q.eq("id", String(a.devis_id)) : q.ilike("numero", `%${a.numero ?? ""}%`);
      const { data: devis } = await q.limit(1).maybeSingle();
      if (!devis) return { erreur: "Devis introuvable (ou hors de votre périmètre)." };
      const { data: lignes } = await db.from("devis_lignes")
        .select("designation, description, quantite, unite, prix_unitaire_ht").eq("devis_id", devis.id).order("ordre");
      const d = { ...devis } as Record<string, unknown>;
      if (!finances) { delete d.total_ht; delete d.total_ttc; }
      return { devis: d, lignes: finances ? lignes ?? [] : (lignes ?? []).map(({ prix_unitaire_ht: _p, ...l }) => l) };
    }
    case "lister_factures": {
      if (!finances) return { erreur: "Accès aux montants non autorisé." };
      let q = db.from("factures")
        .select("id, numero, statut, date_emission, date_echeance, objet, total_ttc, date_reglement, contact_id, devis_id")
        .order("date_emission", { ascending: false }).limit(100);
      if (a.statut) q = q.eq("statut", String(a.statut));
      if (a.contact_id) q = q.eq("contact_id", String(a.contact_id));
      const { data, error } = await q;
      if (error) return { erreur: error.message };
      return { total: data?.length ?? 0, factures: data ?? [] };
    }
    case "lister_financeurs": {
      const { data } = await db.from("financeurs").select("id, code, nom, type").eq("actif", true).order("code");
      return { financeurs: data ?? [] };
    }
    case "lister_plans": {
      let q = db.from("plans_formation")
        .select("id, nom, statut, formation_id, contact_id, dossier_id, nb_participants, dates_session, duree_heures, modalite")
        .order("updated_at", { ascending: false }).limit(50);
      if (a.contact_id) q = q.eq("contact_id", String(a.contact_id));
      if (a.dossier_id) q = q.eq("dossier_id", String(a.dossier_id));
      const { data, error } = await q;
      if (error) return { erreur: error.message };
      return { plans: data ?? [] };
    }
    case "lien_visio": {
      // Lecture seule : un lien Jitsi suffit à ouvrir la salle, rien n'est écrit
      // ici. Un lien nouveau n'est conservé qu'à la validation d'une proposition.
      if (a.session_id) {
        const { data: s } = await db.from("sessions_formation").select("id, titre, lien_visio").eq("id", String(a.session_id)).maybeSingle();
        if (!s) return { erreur: "Session introuvable (ou hors de votre périmètre)." };
        const existant = lienVisioValide(s.lien_visio);
        return existant
          ? { lien_visio: existant, enregistre: true, pour: `session « ${s.titre} »` }
          : {
            lien_visio: genererLienVisio(String(s.titre)), enregistre: false, pour: `session « ${s.titre} »`,
            consigne: "Lien nouveau, pas encore conservé : le passer dans lien_visio de proposer_lien_visio_session (à proposer en même temps que l'envoi).",
          };
      }
      if (a.contact_id) {
        const { data: c } = await db.from("contacts").select("id, nom, prenom, lien_visio").eq("id", String(a.contact_id)).maybeSingle();
        if (!c) return { erreur: "Contact introuvable (ou hors de votre périmètre)." };
        const qui = fullName(c.prenom, c.nom);
        const existant = lienVisioValide(c.lien_visio);
        return existant
          ? { lien_visio: existant, enregistre: true, pour: qui }
          : {
            lien_visio: genererLienVisio(qui || "Visio"), enregistre: false, pour: qui,
            consigne: "Lien nouveau, pas encore conservé : le passer dans lien_visio de proposer_envoi_email ou de proposer_creation_action pour qu'il soit enregistré sur la fiche à la validation.",
          };
      }
      return {
        lien_visio: genererLienVisio(str(a.titre) ?? "Visio"), enregistre: false,
        consigne: "Salle ponctuelle, rattachée à aucune fiche : elle n'est conservée nulle part en dehors du message qui la transmet.",
      };
    }
    case "fiche_session": {
      const id = String(a.session_id);
      const { data: session } = await db.from("sessions_formation")
        .select("id, titre, formation_id, dossier_id, date_debut, date_fin, lieu, modalite, lien_visio, formateur, notes, statut").eq("id", id).maybeSingle();
      if (!session) return { erreur: "Session introuvable (ou hors de votre périmètre)." };
      const [{ data: participants }, { data: creneaux }, { data: evaluations }, attestations] = await Promise.all([
        db.from("session_participants").select("id, contact_id, nom, prenom, email, statut").eq("session_id", id).order("nom"),
        db.from("emargement_creneaux").select("date, demi_journee").eq("session_id", id).order("date"),
        db.from("evaluation_liens").select("type, destinataire_nom, statut, envoi_prevu_le").eq("session_id", id),
        chargerAttestations(db, id),
      ]);
      const attestationDe = (pid: string) => {
        const p = attestations?.participants.find((x) => x.id === pid);
        if (!p) return null;
        const motif = p.etat.blocageEnvoi ?? (p.email ? null : "pas d'adresse e-mail");
        return {
          envoi_possible: !motif, ...(motif ? { motif } : {}),
          emargement: `${p.etat.repondues}/${p.etat.total} demi-journées`, heures_presence: p.etat.heuresPresent,
          ...(p.etat.avertissements.length ? { a_verifier: p.etat.avertissements } : {}),
        };
      };
      return { session, participants: (participants ?? []).map((p) => ({ ...p, attestation: attestationDe(String(p.id)) })), demi_journees_emargement: creneaux ?? [], evaluations: evaluations ?? [] };
    }
    default: return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Propositions : vérification de la cible + description lisible
// ─────────────────────────────────────────────────────────────────────────────

async function libelleContact(db: SupabaseClient, id: unknown): Promise<string | null> {
  if (!id) return null;
  const { data } = await db.from("contacts").select("nom, prenom").eq("id", String(id)).maybeSingle();
  return data ? fullName(data.prenom, data.nom) : null;
}

/**
 * Lien de visio transmis par une action validée (e-mail, rendez-vous) : il
 * devient la salle du contact, visible dans le bloc « Visio » de sa fiche.
 * Une salle déjà enregistrée n'est jamais écrasée.
 */
export async function enregistrerVisioContact(db: SupabaseClient, contactId: unknown, lien: unknown): Promise<boolean> {
  const valide = lienVisioValide(str(lien));
  if (!contactId || !valide) return false;
  const { data } = await db.from("contacts").select("lien_visio").eq("id", String(contactId)).maybeSingle();
  if (!data || data.lien_visio) return false;
  const { error } = await db.from("contacts").update({ lien_visio: valide }).eq("id", String(contactId));
  return !error;
}

async function libelleFormation(db: SupabaseClient, id: unknown): Promise<string | null> {
  if (!id) return null;
  const { data } = await db.from("formations").select("intitule").eq("id", String(id)).maybeSingle();
  return data?.intitule ?? null;
}

const CHAMPS_CONTACT = ["prenom", "nom", "email", "telephone", "ville", "fonction", "besoin_resume", "formation_envisagee", "financement_envisage", "interet", "entreprise_id"];

export async function decrireMetier(ctx: CtxMetier, name: string, a: Record<string, unknown>): Promise<string | { erreur: string } | null> {
  const { db } = ctx;
  const introuvable = (quoi: string) => ({ erreur: `${quoi} introuvable (ou hors de votre périmètre) : proposition impossible.` });

  switch (name) {
    case "proposer_maj_contact": {
      const who = await libelleContact(db, a.contact_id); if (!who) return introuvable("Contact");
      const champs = CHAMPS_CONTACT.filter((k) => a[k] != null && a[k] !== "");
      if (!champs.length) return { erreur: "Aucun champ à modifier." };
      let entreprise: string | null = null;
      if (a.entreprise_id) {
        const { data } = await db.from("entreprises").select("raison_sociale").eq("id", String(a.entreprise_id)).maybeSingle();
        if (!data) return introuvable("Entreprise");
        entreprise = data.raison_sociale;
      }
      const detail = champs.map((k) => k === "entreprise_id" ? `entreprise : ${entreprise}` : `${k.replaceAll("_", " ")} : ${String(a[k]).slice(0, 80)}`);
      return `Mettre à jour la fiche de ${who} — ${detail.join(" · ")}`;
    }
    case "proposer_action_faite": {
      const { data } = await db.from("contact_actions").select("type, description, date_action, contact_id").eq("id", String(a.action_id)).maybeSingle();
      if (!data) return introuvable("Action");
      const who = await libelleContact(db, data.contact_id);
      return `Marquer comme faite l'action « ${data.type} » du ${data.date_action} (${who ?? "contact"}) — ${String(data.description).slice(0, 100)}${a.compte_rendu ? ` · compte-rendu : ${String(a.compte_rendu).slice(0, 120)}` : ""}`;
    }
    case "proposer_creation_entreprise": {
      const who = a.contact_id ? await libelleContact(db, a.contact_id) : null;
      if (a.contact_id && !who) return introuvable("Contact");
      return `Créer l'entreprise ${a.raison_sociale}${a.ville ? ` (${a.ville})` : ""}${who ? ` et y rattacher ${who}` : ""}`;
    }
    case "proposer_creation_opportunite": {
      const who = a.contact_id ? await libelleContact(db, a.contact_id) : null;
      if (a.contact_id && !who) return introuvable("Contact");
      const etape = String(a.etape ?? "nouveau");
      const { data: pRow } = await db.from("parametres").select("valeur").eq("cle", "pipeline").maybeSingle();
      const colonnes = ((pRow?.valeur as { colonnes?: { cle: string }[] } | null)?.colonnes ?? []).map((c) => c.cle);
      const valides = colonnes.length ? colonnes : ["nouveau", "qualifie", "proposition", "negociation", "gagne", "perdu"];
      if (!valides.includes(etape)) return { erreur: `Étape inconnue « ${etape} ». Étapes valides : ${valides.join(", ")}.` };
      return `Créer l'opportunité « ${a.titre} »${who ? ` pour ${who}` : ""} à l'étape « ${etape} »${num(a.montant) != null ? ` — ${euros(num(a.montant)!)}` : ""}`;
    }
    case "proposer_creation_devis": {
      const who = await libelleContact(db, a.contact_id); if (!who) return introuvable("Contact");
      const lignes = Array.isArray(a.lignes) ? a.lignes as Record<string, unknown>[] : [];
      if (!lignes.length) return { erreur: "Un devis doit comporter au moins une ligne." };
      if (a.formation_id && !(await libelleFormation(db, a.formation_id))) return introuvable("Formation");
      const total = lignes.reduce((t, l) => t + (num(l.quantite) ?? 1) * (num(l.prix_unitaire_ht) ?? 0), 0);
      const detail = lignes.map((l) => `${num(l.quantite) ?? 1} ${l.unite ?? "×"} ${l.designation} à ${euros(num(l.prix_unitaire_ht) ?? 0)}`).join(" ; ");
      return `Créer un devis brouillon pour ${who} — « ${a.objet} » : ${detail} — total ${euros(total)} HT (TVA exonérée)${a.generer_pdf ? ", avec son PDF" : ""}`;
    }
    case "proposer_maj_statut_devis": {
      const { data } = await db.from("devis").select("numero").eq("id", String(a.devis_id)).maybeSingle();
      if (!data) return introuvable("Devis");
      return `Passer le devis ${data.numero} au statut « ${a.statut} »`;
    }
    case "proposer_creation_facture": {
      const { data } = await db.from("devis").select("numero, objet, total_ttc").eq("id", String(a.devis_id)).maybeSingle();
      if (!data) return introuvable("Devis");
      return `Créer une facture brouillon depuis le devis ${data.numero} (${data.objet ?? "sans objet"}) — ${euros(Number(data.total_ttc ?? 0))} TTC`;
    }
    case "proposer_maj_statut_facture": {
      const { data } = await db.from("factures").select("numero").eq("id", String(a.facture_id)).maybeSingle();
      if (!data) return introuvable("Facture");
      return `Passer la facture ${data.numero} au statut « ${a.statut} »${a.date_reglement ? ` (réglée le ${a.date_reglement}${a.mode_reglement ? `, ${a.mode_reglement}` : ""})` : ""}`;
    }
    case "proposer_creation_dossier": {
      const who = await libelleContact(db, a.contact_id); if (!who) return introuvable("Contact");
      const formation = a.formation_id ? await libelleFormation(db, a.formation_id) : null;
      if (a.formation_id && !formation) return introuvable("Formation");
      return `Ouvrir le dossier client de ${who}${formation ? ` pour « ${formation} »` : ""} (réutilisé s'il existe déjà)`;
    }
    case "proposer_creation_plan": {
      const who = await libelleContact(db, a.contact_id); if (!who) return introuvable("Contact");
      const formation = await libelleFormation(db, a.formation_id); if (!formation) return introuvable("Formation");
      return `Créer le plan de formation « ${a.nom ?? formation} » pour ${who}${a.nb_participants ? ` — ${a.nb_participants} participant(s)` : ""}${a.dates_session ? ` — ${a.dates_session}` : ""}`;
    }
    case "proposer_generation_document": {
      const type = String(a.type);
      if (type === "devis_pdf") {
        const { data } = await db.from("devis").select("numero").eq("id", String(a.devis_id ?? "")).maybeSingle();
        return data ? `Générer le PDF du devis ${data.numero}` : introuvable("Devis");
      }
      if (type === "facture_pdf") {
        const { data } = await db.from("factures").select("numero").eq("id", String(a.facture_id ?? "")).maybeSingle();
        return data ? `Générer le PDF de la facture ${data.numero}` : introuvable("Facture");
      }
      if (type === "convocation") {
        const { data: s } = await db.from("sessions_formation").select("titre, date_debut").eq("id", String(a.session_id ?? "")).maybeSingle();
        if (!s) return introuvable("Session (requise pour une convocation)");
        const voulus = contactsVoulus(a);
        const { stagiaires, absents } = await stagiairesConvoques(db, String(a.session_id), voulus);
        if (absents.length) return { erreur: `${absents.length > 1 ? "Ces contacts ne sont pas inscrits" : "Ce contact n'est pas inscrit"} à cette session (${absents.join(", ")}) : inscrivez-${absents.length > 1 ? "les" : "le"} d'abord.` };
        if (!stagiaires.length) return { erreur: "Aucun stagiaire inscrit à cette session : inscrivez-les d'abord." };
        const noms = stagiaires.map((p) => fullName(p.prenom, p.nom) || "stagiaire sans nom");
        const qui = noms.length === 1 ? `la convocation de ${noms[0]}`
          : a.groupee === true ? `une convocation commune à ${noms.length} stagiaires (${noms.join(", ")})`
          : `les ${noms.length} convocations (${noms.join(", ")})`;
        return `Générer ${qui} pour la session « ${s.titre} » du ${String(s.date_debut ?? "").slice(0, 10)}`;
      }
      if (type === "attestation_formation") {
        const d = await chargerAttestations(db, String(a.session_id ?? ""));
        if (!d) return introuvable("Session (requise pour une attestation de formation)");
        const blocage = blocageSession(d.session, jourLocal(new Date().toISOString()));
        if (blocage) return { erreur: `Attestation impossible : ${blocage}.` };
        const voulus = contactsVoulus(a);
        const absents = voulus.filter((id) => !d.participants.some((p) => p.contact_id === id));
        if (absents.length) return { erreur: `Contact(s) non inscrit(s) à cette session (${absents.join(", ")}).` };
        const retenus = d.participants.filter((p) => !voulus.length || (!!p.contact_id && voulus.includes(p.contact_id)));
        if (!retenus.length) return { erreur: "Aucun stagiaire inscrit à cette session : inscrivez-les d'abord." };
        const possibles = retenus.filter((p) => !p.etat.blocageProduction);
        const nomDe = (p: { prenom: string | null; nom: string | null }) => fullName(p.prenom, p.nom) || "stagiaire sans nom";
        if (!possibles.length) return { erreur: `Attestation impossible : ${retenus.map((p) => `${nomDe(p)} (${p.etat.blocageProduction})`).join(" ; ")}.` };
        const exclus = retenus.filter((p) => p.etat.blocageProduction);
        return `Générer l'attestation de formation de ${possibles.map(nomDe).join(", ")} pour la session « ${d.session.titre} »${exclus.length ? ` — sans ${exclus.map((p) => `${nomDe(p)} (${p.etat.blocageProduction})`).join(", ")}` : ""}`;
      }
      if (!AGEFICE[type]) return { erreur: `Type de document inconnu : ${type}` };
      if (type === "attestation_assiduite" && a.dossier_id) {
        const { data: d } = await db.from("dossiers").select("intitule, contacts(prenom, nom)").eq("id", String(a.dossier_id)).maybeSingle();
        if (!d) return introuvable("Dossier");
        // Selon le client, la jointure revient en objet ou en tableau d'un élément.
        const brut = d.contacts as unknown;
        const c = (Array.isArray(brut) ? brut[0] : brut) as { prenom: string | null; nom: string | null } | null | undefined;
        return `Générer l'attestation d'assiduité et de règlement AGEFICE (modèle officiel) de ${fullName(c?.prenom, c?.nom) || "ce stagiaire"} pour le dossier « ${d.intitule ?? ""} »`;
      }
      const { data } = await db.from("plans_formation").select("nom").eq("id", String(a.plan_id ?? "")).maybeSingle();
      if (!data) return introuvable("Plan de formation (requis pour un document AGEFICE)");
      const libelles: Record<string, string> = {
        agefice_demande: "la demande préalable AGEFICE", convention: "la convention de formation",
        feuille_emargement: "la feuille d'émargement", attestation_assiduite: "l'attestation d'assiduité et de règlement AGEFICE (modèle officiel)",
      };
      return `Générer ${libelles[type]} du plan « ${data.nom} »`;
    }
    case "proposer_creation_session": {
      if (a.formation_id && !(await libelleFormation(db, a.formation_id))) return introuvable("Formation");
      return `Planifier la session « ${a.titre} » le ${String(a.date_debut).replace("T", " à ")}${a.lieu ? ` — ${a.lieu}` : ""}${a.modalite ? ` (${a.modalite})` : ""}${a.lien_visio ? ` — visio : ${a.lien_visio}` : modaliteAvecVisio(str(a.modalite)) ? " — lien de visioformation Jitsi généré à la création" : ""}`;
    }
    case "proposer_lien_visio_session": {
      const { data } = await db.from("sessions_formation").select("titre, lien_visio").eq("id", String(a.session_id)).maybeSingle();
      if (!data) return introuvable("Session");
      if (a.lien_visio && !lienVisioValide(str(a.lien_visio))) return { erreur: "Lien de visio invalide : il doit commencer par https://." };
      const lien = lienVisioValide(str(a.lien_visio));
      return `${data.lien_visio ? "Remplacer" : "Enregistrer"} le lien de visioformation de la session « ${data.titre} »${lien ? ` : ${lien}` : " (lien Jitsi généré à la validation)"}`;
    }
    case "proposer_inscription_session": {
      const who = await libelleContact(db, a.contact_id); if (!who) return introuvable("Contact");
      const { data } = await db.from("sessions_formation").select("titre, date_debut").eq("id", String(a.session_id)).maybeSingle();
      if (!data) return introuvable("Session");
      return `Inscrire ${who} à la session « ${data.titre} » du ${String(data.date_debut).slice(0, 10)}`;
    }
    case "proposer_envoi_emargement": {
      const { data } = await db.from("sessions_formation").select("titre").eq("id", String(a.session_id)).maybeSingle();
      if (!data) return introuvable("Session");
      const demis = (Array.isArray(a.demi_journees) ? a.demi_journees : []).filter((d): d is keyof typeof DEMIS => typeof d === "string" && d in DEMIS);
      if (!demis.length) return { erreur: "Indiquer au moins une demi-journée (matin, apres_midi)." };
      const { count } = await db.from("session_participants").select("id", { count: "exact", head: true })
        .eq("session_id", String(a.session_id)).not("email", "is", null);
      if (!count) return { erreur: "Aucun participant inscrit avec une adresse e-mail sur cette session." };
      return `Envoyer la feuille d'émargement du ${a.date} (${demis.map((d) => DEMIS[d].toLowerCase()).join(" et ")}) aux ${count} participant(s) de « ${data.titre} »`;
    }
    case "proposer_envoi_attestation": {
      const d = await chargerAttestations(db, String(a.session_id ?? ""));
      if (!d) return introuvable("Session");
      const ids = participantsVoulus(a);
      if (!ids.length) return { erreur: "Indiquer les stagiaires (participant_ids, vus dans fiche_session)." };
      const inconnus = ids.filter((id) => !d.participants.some((p) => p.id === id));
      if (inconnus.length) return { erreur: `Participant(s) inconnu(s) dans cette session : ${inconnus.join(", ")}. Utiliser le champ id des participants de fiche_session.` };
      const retenus = d.participants.filter((p) => ids.includes(p.id));
      const bloques = retenus.flatMap((p) => {
        const motif = p.etat.blocageEnvoi ?? (p.email ? null : "pas d'adresse e-mail");
        return motif ? [`${fullName(p.prenom, p.nom)} (${motif})`] : [];
      });
      if (bloques.length) return { erreur: `Envoi impossible pour ${bloques.join(" ; ")}. Proposer l'envoi sans ces stagiaires, et dire à l'utilisateur ce qui manque.` };
      const { data: dejaEnvoyees } = await db.from("qualiopi_dossier_docs").select("participant_id")
        .eq("session_id", d.session.id).eq("type_doc", TYPE_ATTESTATION).eq("statut", "envoye").in("participant_id", ids);
      const deja = new Set((dejaEnvoyees ?? []).map((l) => l.participant_id));
      return `Envoyer par e-mail l'attestation de formation « ${d.session.titre} » à ${retenus.map((p) => `${fullName(p.prenom, p.nom)} <${p.email}>${deja.has(p.id) ? " (déjà envoyée)" : ""}`).join(", ")}${str(a.message) ? "" : " — avec le message standard"}`;
    }
    case "proposer_envoi_evaluation": {
      const { data: c } = await db.from("contacts").select("nom, prenom, email").eq("id", String(a.contact_id)).maybeSingle();
      if (!c) return introuvable("Contact");
      if (!c.email) return { erreur: "Ce contact n'a pas d'adresse e-mail." };
      return a.type === "chaud"
        ? `Envoyer l'évaluation à chaud à ${fullName(c.prenom, c.nom)} <${c.email}>`
        : `Préparer l'évaluation à froid (J+30) de ${fullName(c.prenom, c.nom)} — à envoyer depuis la page Évaluations à l'échéance`;
    }
    case "proposer_conversion_lead": {
      const { data } = await db.from("contact_requests").select("first_name, last_name, email, status").eq("id", String(a.lead_id)).maybeSingle();
      if (!data) return introuvable("Demande");
      if (data.status === "converti") return { erreur: "Cette demande est déjà convertie." };
      return `Convertir la demande de ${fullName(data.first_name, data.last_name) || data.email} en contact prospect`;
    }
    default: return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Exécution d'une proposition validée
// ─────────────────────────────────────────────────────────────────────────────

async function appelFonction(x: ExecMetier, nom: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> | null; erreur?: string }> {
  const resp = await fetch(`${x.supabaseUrl}/functions/v1/${nom}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": x.authHeader },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => null) as Record<string, unknown> | null;
  if (!resp.ok || data?.error) return { ok: false, data, erreur: `${nom} : ${String(data?.error ?? resp.status)}` };
  return { ok: true, data };
}

type Stagiaire = { id: string; contact_id: string | null; nom: string | null; prenom: string | null };

/** Contacts demandés pour une convocation (contact_ids, ou l'ancien contact_id seul). */
function contactsVoulus(a: Record<string, unknown>): string[] {
  const ids = Array.isArray(a.contact_ids) ? a.contact_ids.map(String) : [];
  if (a.contact_id) ids.push(String(a.contact_id));
  return [...new Set(ids.filter(Boolean))];
}

/** Stagiaires d'une session à convoquer : tous les inscrits, ou ceux des contacts donnés (`absents` : contacts non inscrits). */
async function stagiairesConvoques(db: SupabaseClient, sessionId: string, contactIds: string[]): Promise<{ stagiaires: Stagiaire[]; absents: string[] }> {
  const { data } = await db.from("session_participants").select("id, contact_id, nom, prenom").eq("session_id", sessionId).order("nom");
  const tous = (data ?? []) as Stagiaire[];
  if (!contactIds.length) return { stagiaires: tous, absents: [] };
  return {
    stagiaires: tous.filter((p) => !!p.contact_id && contactIds.includes(p.contact_id)),
    absents: contactIds.filter((id) => !tous.some((p) => p.contact_id === id)),
  };
}

/**
 * Convocations d'une session : une par stagiaire, produites par qualiopi-doc
 * (même modèle que les pages Qualiopi et dossier) et rangées dans la checklist
 * Qualiopi, dont les lignes sont créées au besoin.
 */
async function genererConvocations(x: ExecMetier, sessionId: string, contactIds: string[], groupee: boolean): Promise<Res> {
  const { db } = x;
  const { stagiaires } = await stagiairesConvoques(db, sessionId, contactIds);
  if (!stagiaires.length) return { ok: false, erreur: "Aucun stagiaire inscrit à cette session." };
  const { error: eP } = await db.rpc("qualiopi_prepare_session", { p_session: sessionId });
  if (eP) return { ok: false, erreur: `Préparation du dossier Qualiopi : ${eP.message}` };
  const { data: lignes, error: eL } = await db.from("qualiopi_dossier_docs").select("id, participant_id")
    .eq("session_id", sessionId).eq("type_doc", "convocation");
  if (eL) return { ok: false, erreur: eL.message };
  const rangement = "Dossier Qualiopi de la session (page Qualiopi › Dossiers de formation, ou onglet Parcours du dossier client)";

  // Convocation commune : un seul PDF, rattaché à la ligne de chaque stagiaire.
  if (groupee && stagiaires.length > 1) {
    const sansLigne = stagiaires.filter((p) => !(lignes ?? []).some((l) => l.participant_id === p.id));
    if (sansLigne.length) return { ok: false, erreur: `Pas de ligne « Convocation » dans le dossier Qualiopi pour : ${sansLigne.map((p) => fullName(p.prenom, p.nom)).join(", ")}` };
    const docIds = stagiaires.map((p) => (lignes ?? []).find((l) => l.participant_id === p.id)!.id);
    const r = await appelFonction(x, "qualiopi-doc", { docIds });
    if (!r.ok) return { ok: false, erreur: r.erreur! };
    return {
      ok: true, entite: "sessions_formation", entite_id: sessionId,
      resultat: {
        convocation_commune: { stagiaires: stagiaires.map((p) => fullName(p.prenom, p.nom) || "stagiaire sans nom"), fichier: r.data?.path ?? null, bucket: r.data?.bucket ?? "qualiopi", cle_piece_jointe: `qualiopi:${docIds[0]}` },
        rangement,
      },
    };
  }

  const produites: { stagiaire: string; fichier: unknown; bucket: unknown; cle_piece_jointe: string }[] = [];
  const echecs: string[] = [];
  for (const p of stagiaires) {
    const nom = fullName(p.prenom, p.nom) || "stagiaire sans nom";
    const ligne = (lignes ?? []).find((l) => l.participant_id === p.id);
    if (!ligne) { echecs.push(`${nom} : pas de ligne « Convocation » dans le dossier Qualiopi`); continue; }
    const r = await appelFonction(x, "qualiopi-doc", { docId: ligne.id });
    if (r.ok) produites.push({ stagiaire: nom, fichier: r.data?.path ?? null, bucket: r.data?.bucket ?? "qualiopi", cle_piece_jointe: `qualiopi:${ligne.id}` });
    else echecs.push(`${nom} : ${r.erreur}`);
  }
  if (!produites.length) return { ok: false, erreur: echecs.join(" ; ") };
  return {
    ok: true, entite: "sessions_formation", entite_id: sessionId,
    resultat: {
      convocations: produites, ...(echecs.length ? { echecs } : {}), rangement,
    },
  };
}

/** Stagiaires désignés par leur inscription (champ id de fiche_session). */
const participantsVoulus = (a: Record<string, unknown>): string[] =>
  Array.isArray(a.participant_ids) ? [...new Set(a.participant_ids.map(String).filter(Boolean))] : [];

/** Attestations de formation d'une session, rangées dans le dossier Qualiopi (la règle est contrôlée par qualiopi-doc). */
async function genererAttestations(x: ExecMetier, sessionId: string, contactIds: string[]): Promise<Res> {
  const { db } = x;
  const { stagiaires } = await stagiairesConvoques(db, sessionId, contactIds);
  if (!stagiaires.length) return { ok: false, erreur: "Aucun stagiaire inscrit à cette session." };
  const { error: eP } = await db.rpc("qualiopi_prepare_session", { p_session: sessionId });
  if (eP) return { ok: false, erreur: `Préparation du dossier Qualiopi : ${eP.message}` };
  const { data: lignes, error: eL } = await db.from("qualiopi_dossier_docs").select("id, participant_id")
    .eq("session_id", sessionId).eq("type_doc", TYPE_ATTESTATION);
  if (eL) return { ok: false, erreur: eL.message };
  const attestations: { stagiaire: string; participant_id: string; fichier: unknown }[] = [];
  const echecs: string[] = [];
  for (const p of stagiaires) {
    const nom = fullName(p.prenom, p.nom) || "stagiaire sans nom";
    const ligne = (lignes ?? []).find((l) => l.participant_id === p.id);
    if (!ligne) { echecs.push(`${nom} : pas de ligne « Attestation » dans le dossier Qualiopi`); continue; }
    const r = await appelFonction(x, "qualiopi-doc", { docId: ligne.id });
    if (r.ok) attestations.push({ stagiaire: nom, participant_id: p.id, fichier: r.data?.path ?? null });
    else echecs.push(`${nom} : ${r.erreur}`);
  }
  if (!attestations.length) return { ok: false, erreur: echecs.join(" ; ") };
  return {
    ok: true, entite: "sessions_formation", entite_id: sessionId,
    resultat: { attestations, ...(echecs.length ? { echecs } : {}), rangement: "Dossier Qualiopi de la session ; envoi avec proposer_envoi_attestation ou depuis la page Émargement." },
  };
}

async function moi(db: SupabaseClient): Promise<string | null> {
  const { data } = await db.auth.getUser();
  return data?.user?.id ?? null;
}

/** Envoi d'un e-mail + trace en Messagerie, comme les écrans du CRM. */
async function envoyerMail(
  x: ExecMetier, to: string, sujet: string, html: string, texte: string,
  liens: { contact_id?: string | null; dossier_id?: string | null },
): Promise<string | null> {
  const r = await appelFonction(x, "send-email", { to, subject: sujet, html, text: texte, modele: true });
  if (!r.ok) return r.erreur ?? "Envoi impossible";
  await journaliserEmail(x.db, {
    destinataires: [to], sujet, corps: texte,
    contact_id: liens.contact_id ?? null, dossier_id: liens.dossier_id ?? null,
    owner_id: await moi(x.db),
  }, { origine: "ia_assistant", libelle: "Assistant IA" });
  return null;
}

/** Dossier existant du contact, sans jamais en créer — miroir de trouverDossierClient. */
async function trouverDossier(db: SupabaseClient, contactId: string, formationId: string | null): Promise<string | null> {
  const { data } = await db.from("dossiers").select("id, formation_id").eq("contact_id", contactId);
  const liste = (data ?? []) as { id: string; formation_id: string | null }[];
  return (liste.find((d) => (d.formation_id ?? null) === formationId) ?? (liste.length === 1 ? liste[0] : null))?.id ?? null;
}

/** Ouvre un dossier à la demande de l'utilisateur : un par (contact, formation), l'existant est réutilisé. */
async function assurerDossier(db: SupabaseClient, contactId: string, formationId: string | null, financeurId: string | null): Promise<{ id: string; cree: boolean } | { erreur: string }> {
  let q = db.from("dossiers").select("id").eq("contact_id", contactId);
  q = formationId ? q.eq("formation_id", formationId) : q.is("formation_id", null);
  const { data: existant } = await q.limit(1).maybeSingle();
  if (existant) return { id: existant.id, cree: false };

  const { data: c } = await db.from("contacts").select("nom, prenom, entreprise_id").eq("id", contactId).maybeSingle();
  if (!c) return { erreur: "Contact introuvable" };
  const formation = formationId ? await libelleFormation(db, formationId) : null;
  const nom = fullName(c.prenom, c.nom);
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(2, 14);
  const { data: cree, error } = await db.from("dossiers").insert({
    reference: `DOS-${stamp}-${Math.random().toString(36).slice(2, 5)}`,
    intitule: formation ? `${nom} — ${formation}` : `Dossier ${nom}`,
    contact_id: contactId, formation_id: formationId, entreprise_id: c.entreprise_id ?? null,
    financeur_id: financeurId, statut: "brouillon", owner_id: await moi(db),
  }).select("id").single();
  if (error || !cree) return { erreur: error?.message ?? "Création du dossier impossible" };
  await db.from("dossier_pieces").insert(PIECES_DEFAUT.map((libelle) => ({
    dossier_id: cree.id, libelle, obligatoire: true, statut: "manquante",
  })));
  return { id: cree.id, cree: true };
}

export async function executerMetier(x: ExecMetier, outil: string, a: Record<string, unknown>): Promise<Res | null> {
  const { db } = x;
  const echec = (e: { message: string } | null | undefined, defaut = "Erreur inconnue"): Res => ({ ok: false, erreur: e?.message ?? defaut });

  switch (outil) {
    case "proposer_maj_contact": {
      const maj: Record<string, unknown> = {};
      for (const k of CHAMPS_CONTACT) if (a[k] != null && a[k] !== "") maj[k] = String(a[k]);
      const { error } = await db.from("contacts").update(maj).eq("id", String(a.contact_id));
      return error ? echec(error) : { ok: true, entite: "contacts", entite_id: String(a.contact_id) };
    }
    case "proposer_action_faite": {
      const id = String(a.action_id);
      const { data: act, error: e1 } = await db.from("contact_actions").select("description").eq("id", id).single();
      if (e1) return echec(e1);
      const description = a.compte_rendu ? `${act.description}\n— Compte-rendu : ${a.compte_rendu}` : act.description;
      const { error } = await db.from("contact_actions").update({ faite: true, description }).eq("id", id);
      return error ? echec(error) : { ok: true, entite: "contact_actions", entite_id: id };
    }
    case "proposer_creation_entreprise": {
      const { data, error } = await db.from("entreprises").insert({
        raison_sociale: String(a.raison_sociale), siret: str(a.siret), ville: str(a.ville), secteur: str(a.secteur),
        telephone: str(a.telephone), email: str(a.email), owner_id: await moi(db),
      }).select("id").single();
      if (error) return echec(error);
      if (a.contact_id) await db.from("contacts").update({ entreprise_id: data.id }).eq("id", String(a.contact_id));
      return { ok: true, entite: "entreprises", entite_id: data.id };
    }
    case "proposer_creation_opportunite": {
      const { data, error } = await db.from("opportunites").insert({
        titre: String(a.titre), contact_id: str(a.contact_id), entreprise_id: str(a.entreprise_id),
        montant: num(a.montant) ?? 0, stage: String(a.etape ?? "nouveau"), probabilite: num(a.probabilite) ?? 10,
        date_cloture_prev: str(a.date_cloture_prev), notes: str(a.notes), owner_id: await moi(db),
      }).select("id").single();
      return error ? echec(error) : { ok: true, entite: "opportunites", entite_id: data.id };
    }
    case "proposer_creation_devis": {
      const contactId = String(a.contact_id);
      const dossierId = await trouverDossier(db, contactId, str(a.formation_id));
      const { data: c } = await db.from("contacts").select("entreprise_id").eq("id", contactId).maybeSingle();
      const lignes = (Array.isArray(a.lignes) ? a.lignes : []) as Record<string, unknown>[];
      const total = lignes.reduce((t, l) => t + (num(l.quantite) ?? 1) * (num(l.prix_unitaire_ht) ?? 0), 0);
      const { data: devis, error } = await db.from("devis").insert({
        contact_id: contactId, entreprise_id: c?.entreprise_id ?? null, financeur_id: str(a.financeur_id),
        dossier_id: dossierId, date_emission: aujourdhui(), date_validite: str(a.date_validite) ?? plusJours(30),
        objet: String(a.objet), conditions: str(a.conditions) ?? "Règlement à 30 jours. Acompte de 30 % à la commande.",
        statut: "brouillon", tva_exoneree: true, tva_taux: 0, total_ht: total, total_tva: 0, total_ttc: total,
        owner_id: await moi(db),
      }).select("id, numero").single();
      if (error) return echec(error);
      const { error: eL } = await db.from("devis_lignes").insert(lignes.map((l, i) => ({
        devis_id: devis.id, designation: String(l.designation), description: str(l.description),
        quantite: num(l.quantite) ?? 1, unite: str(l.unite) ?? "heure", prix_unitaire_ht: num(l.prix_unitaire_ht) ?? 0, ordre: i,
      })));
      if (eL) return { ok: false, erreur: `Devis ${devis.numero} créé, mais lignes non enregistrées : ${eL.message}` };
      let pdf: string | null = null;
      if (a.generer_pdf) {
        const r = await appelFonction(x, "generate-devis", { devisId: devis.id });
        pdf = r.ok ? "généré" : `échec (${r.erreur})`;
      }
      return { ok: true, entite: "devis", entite_id: devis.id, resultat: { numero: devis.numero, dossier_id: dossierId, ...(pdf ? { pdf } : {}) } };
    }
    case "proposer_maj_statut_devis": {
      const { error } = await db.from("devis").update({ statut: String(a.statut) }).eq("id", String(a.devis_id));
      return error ? echec(error) : { ok: true, entite: "devis", entite_id: String(a.devis_id) };
    }
    case "proposer_creation_facture": {
      const { data: d, error: e1 } = await db.from("devis").select("*").eq("id", String(a.devis_id)).single();
      if (e1) return echec(e1);
      const { data: dossier } = d.dossier_id
        ? await db.from("dossiers").select("formation_id").eq("id", d.dossier_id).maybeSingle()
        : { data: null };
      const { data: f, error } = await db.from("factures").insert({
        devis_id: d.id, contact_id: d.contact_id, entreprise_id: d.entreprise_id, financeur_id: d.financeur_id,
        dossier_id: d.dossier_id, formation_id: dossier?.formation_id ?? null,
        date_emission: aujourdhui(), date_echeance: str(a.date_echeance) ?? plusJours(30), statut: "brouillon",
        tva_taux: d.tva_taux, tva_exoneree: d.tva_exoneree, total_ht: d.total_ht, total_tva: d.total_tva, total_ttc: d.total_ttc,
        objet: d.objet, conditions: d.conditions, owner_id: await moi(db),
      }).select("id, numero").single();
      if (error) return echec(error);
      const { data: lignes } = await db.from("devis_lignes").select("designation, description, quantite, unite, prix_unitaire_ht, ordre").eq("devis_id", d.id);
      if (lignes?.length) await db.from("facture_lignes").insert(lignes.map((l) => ({ ...l, facture_id: f.id })));
      return { ok: true, entite: "factures", entite_id: f.id, resultat: { numero: f.numero } };
    }
    case "proposer_maj_statut_facture": {
      const maj: Record<string, unknown> = { statut: String(a.statut) };
      if (a.statut === "payee") { maj.date_reglement = str(a.date_reglement) ?? aujourdhui(); if (a.mode_reglement) maj.mode_reglement = String(a.mode_reglement); }
      const { error } = await db.from("factures").update(maj).eq("id", String(a.facture_id));
      return error ? echec(error) : { ok: true, entite: "factures", entite_id: String(a.facture_id) };
    }
    case "proposer_creation_dossier": {
      const r = await assurerDossier(db, String(a.contact_id), str(a.formation_id), str(a.financeur_id));
      if ("erreur" in r) return { ok: false, erreur: r.erreur };
      return { ok: true, entite: "dossiers", entite_id: r.id, resultat: { existait_deja: !r.cree } };
    }
    case "proposer_creation_plan": {
      const { data: fo, error: e1 } = await db.from("formations").select("intitule, objectifs, programme, duree_heures, modalite").eq("id", String(a.formation_id)).single();
      if (e1) return echec(e1);
      const contenu = (Array.isArray(fo.programme) ? fo.programme : []).map((m: unknown) => {
        if (m && typeof m === "object") { const o = m as { titre?: string; contenu?: string }; return [o.titre, o.contenu].filter(Boolean).join(" — "); }
        return String(m ?? "");
      });
      const { data: c } = await db.from("contacts").select("entreprise_id").eq("id", String(a.contact_id)).maybeSingle();
      const { data, error } = await db.from("plans_formation").insert({
        nom: str(a.nom) ?? fo.intitule, formation_id: String(a.formation_id), contact_id: String(a.contact_id),
        entreprise_id: c?.entreprise_id ?? null, dossier_id: str(a.dossier_id), objectifs: str(a.objectifs) ?? fo.objectifs,
        contenu, duree_heures: fo.duree_heures ?? 0, modalite: fo.modalite ?? "presentiel", statut: "brouillon", version: 1,
        nb_participants: num(a.nb_participants), dates_session: str(a.dates_session), owner_id: await moi(db),
      }).select("id").single();
      return error ? echec(error) : { ok: true, entite: "plans_formation", entite_id: data.id };
    }
    case "proposer_generation_document": {
      const type = String(a.type);
      if (type === "devis_pdf") {
        const r = await appelFonction(x, "generate-devis", { devisId: String(a.devis_id) });
        return r.ok ? { ok: true, entite: "devis", entite_id: String(a.devis_id), resultat: r.data } : { ok: false, erreur: r.erreur! };
      }
      if (type === "facture_pdf") {
        const r = await appelFonction(x, "generate-facture", { factureId: String(a.facture_id) });
        return r.ok ? { ok: true, entite: "factures", entite_id: String(a.facture_id), resultat: r.data } : { ok: false, erreur: r.erreur! };
      }
      if (type === "convocation") return await genererConvocations(x, String(a.session_id), contactsVoulus(a), a.groupee === true);
      if (type === "attestation_formation") return await genererAttestations(x, String(a.session_id), contactsVoulus(a));
      if (!AGEFICE[type]) return { ok: false, erreur: `Type de document inconnu : ${type}` };
      if (type === "attestation_assiduite") {
        // Modèle officiel, rempli depuis les sessions du dossier ; les points à
        // vérifier reviennent dans le résultat pour que l'assistant les relaie.
        const dossierId = str(a.dossier_id), planId = str(a.plan_id);
        if (!dossierId && !planId) return { ok: false, erreur: "Indiquez le dossier (dossier_id) ou le plan (plan_id) de l'attestation." };
        const r = await appelFonction(x, "generate-agefice-attestation", { action: "auto", dossierId, planId, userId: await moi(db) });
        if (!r.ok) return { ok: false, erreur: r.erreur! };
        const points = Array.isArray(r.data?.avertissements) ? r.data!.avertissements : [];
        return {
          ok: true, entite: dossierId ? "dossiers" : "plans_formation", entite_id: (dossierId ?? planId)!,
          resultat: { ...r.data, points_a_verifier: points, ou_corriger: "Dossier, étape « Après la formation » : « Préparer l'attestation » (tous les champs sont modifiables avant de produire le PDF)." },
        };
      }
      const r = await appelFonction(x, "generate-agefice", { planId: String(a.plan_id), type: AGEFICE[type], userId: await moi(db) });
      return r.ok ? { ok: true, entite: "plans_formation", entite_id: String(a.plan_id), resultat: r.data } : { ok: false, erreur: r.erreur! };
    }
    case "proposer_creation_session": {
      // Distanciel ou mixte : la salle Jitsi est prête dès la création (le lien suffit à l'ouvrir).
      const lienVisio = lienVisioValide(str(a.lien_visio))
        ?? (modaliteAvecVisio(str(a.modalite)) ? genererLienVisio(String(a.titre)) : null);
      const { data, error } = await db.from("sessions_formation").insert({
        titre: String(a.titre), formation_id: str(a.formation_id), dossier_id: str(a.dossier_id),
        date_debut: String(a.date_debut), date_fin: str(a.date_fin), lieu: str(a.lieu),
        modalite: str(a.modalite), formateur: str(a.formateur), created_by: await moi(db),
        ...(lienVisio ? { lien_visio: lienVisio } : {}),
      }).select("id").single();
      return error ? echec(error) : { ok: true, entite: "sessions_formation", entite_id: data.id, ...(lienVisio ? { resultat: { lien_visio: lienVisio } } : {}) };
    }
    case "proposer_lien_visio_session": {
      const id = String(a.session_id);
      const { data: s, error: e1 } = await db.from("sessions_formation").select("titre").eq("id", id).single();
      if (e1) return echec(e1);
      const lien = lienVisioValide(str(a.lien_visio)) ?? genererLienVisio(String(s.titre));
      const { error } = await db.from("sessions_formation").update({ lien_visio: lien }).eq("id", id);
      return error ? echec(error) : { ok: true, entite: "sessions_formation", entite_id: id, resultat: { lien_visio: lien } };
    }
    case "proposer_inscription_session": {
      const sessionId = String(a.session_id), contactId = String(a.contact_id);
      const { data: c, error: e1 } = await db.from("contacts").select("nom, prenom, email").eq("id", contactId).single();
      if (e1) return echec(e1);
      const { data: inscrits } = await db.from("session_participants").select("id, contact_id, email").eq("session_id", sessionId);
      const email = c.email?.trim().toLowerCase() ?? null;
      const deja = (inscrits ?? []).find((p) => p.contact_id === contactId || (email && p.email?.toLowerCase() === email));
      if (deja) return { ok: true, entite: "session_participants", entite_id: deja.id, resultat: { deja_inscrit: true } };
      const { data, error } = await db.from("session_participants").insert({
        session_id: sessionId, contact_id: contactId, nom: c.nom, prenom: c.prenom,
        email, statut: "inscrit",
      }).select("id").single();
      return error ? echec(error) : { ok: true, entite: "session_participants", entite_id: data.id };
    }
    case "proposer_envoi_emargement": {
      if (!x.origin) return { ok: false, erreur: "Adresse du CRM inconnue : impossible de construire les liens." };
      const sessionId = String(a.session_id), date = String(a.date);
      const demis = (a.demi_journees as string[]).filter((d): d is keyof typeof DEMIS => d in DEMIS);
      const { data: s, error: e1 } = await db.from("sessions_formation").select("titre").eq("id", sessionId).single();
      if (e1) return echec(e1);
      const { error: eC } = await db.from("emargement_creneaux").upsert(
        demis.map((d) => ({ session_id: sessionId, date, demi_journee: d })),
        { onConflict: "session_id,date,demi_journee", ignoreDuplicates: true },
      );
      if (eC) return echec(eC);
      const [{ data: participants }, { data: acces }] = await Promise.all([
        db.from("session_participants").select("id, contact_id, nom, prenom, email").eq("session_id", sessionId).not("email", "is", null),
        db.from("emargement_acces").select("participant_id, token").eq("session_id", sessionId),
      ]);
      const tokens = new Map((acces ?? []).map((r) => [r.participant_id, r.token]));
      // Un lien expiré renvoyé tel quel serait refusé au stagiaire : on le rouvre pour 60 jours.
      const { error: eP } = await db.from("emargement_acces")
        .update({ expire_at: new Date(Date.now() + 60 * 86_400_000).toISOString() })
        .eq("session_id", sessionId).lt("expire_at", new Date().toISOString());
      if (eP) return echec(eP);
      const quand = `${new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} (${demis.map((d) => DEMIS[d].toLowerCase()).join(" et ")})`;
      const sujet = `Feuille d'émargement — ${s.titre}`;
      const envoyes: string[] = [], echecs: string[] = [];
      for (const p of participants ?? []) {
        let token = tokens.get(p.id);
        if (!token) {
          const { data: cree } = await db.from("emargement_acces").insert({ session_id: sessionId, participant_id: p.id }).select("token").single();
          token = cree?.token;
        }
        if (!token) { echecs.push(p.email!); continue; }
        const url = `${x.origin}/emargement/${token}`;
        const html = `
          <p>Bonjour ${escHtml(p.prenom ?? p.nom)},</p>
          <p>Voici votre feuille d'émargement pour la formation «&nbsp;<strong>${escHtml(s.titre)}</strong>&nbsp;» du ${escHtml(quand)}.</p>
          <p><a href="${url}" style="background:#ea6a1e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Signer ma feuille d'émargement</a></p>
          <p>Sur la page, cliquez sur « Recevoir mon code » : un code vous est envoyé par e-mail pour valider votre signature. Vous pouvez signer à partir du jour de la formation.</p>
          <p>Ou copiez ce lien : ${url}</p>
          <p>Merci,<br/>L'équipe Aissociate</p>`;
        const texte = [
          `Bonjour ${p.prenom ?? p.nom},`, "",
          `Voici votre feuille d'émargement pour la formation « ${s.titre} » du ${quand}.`, "",
          `Signer ma feuille d'émargement : ${url}`, "",
          "Sur la page, cliquez sur « Recevoir mon code » : un code vous est envoyé par e-mail pour valider votre signature. Vous pouvez signer à partir du jour de la formation.", "",
          "Merci,", "L'équipe Aissociate",
        ].join("\n");
        const err = await envoyerMail(x, p.email!, sujet, html, texte, { contact_id: p.contact_id });
        (err ? echecs : envoyes).push(p.email!);
      }
      if (!envoyes.length) return { ok: false, erreur: `Aucun envoi réussi (${echecs.join(", ") || "pas de destinataire"}).` };
      return { ok: true, entite: "sessions_formation", entite_id: sessionId, resultat: { envoyes, echecs } };
    }
    case "proposer_envoi_attestation": {
      // Un appel par stagiaire : attestation-formation refait le contrôle de
      // l'émargement, reproduit le PDF, envoie et range.
      const sessionId = String(a.session_id);
      const envoyes: string[] = [], echecs: string[] = [];
      for (const id of participantsVoulus(a)) {
        const r = await appelFonction(x, "attestation-formation", {
          session_id: sessionId, participant_id: id, objet: str(a.objet), message: str(a.message), origine: "ia_assistant",
        });
        if (r.ok) envoyes.push(String(r.data?.envoye_a ?? id)); else echecs.push(r.erreur!);
      }
      if (!envoyes.length) return { ok: false, erreur: echecs.join(" ; ") || "Aucun destinataire." };
      return { ok: true, entite: "sessions_formation", entite_id: sessionId, resultat: { envoyes, ...(echecs.length ? { echecs } : {}) } };
    }
    case "proposer_envoi_evaluation": {
      if (!x.origin) return { ok: false, erreur: "Adresse du CRM inconnue : impossible de construire le lien." };
      const type = a.type === "froid" ? "froid" : "chaud";
      const { data: c, error: e1 } = await db.from("contacts").select("nom, prenom, email").eq("id", String(a.contact_id)).single();
      if (e1) return echec(e1);
      let titre: string | null = null, fin: string | null = null;
      if (a.session_id) {
        const { data: s } = await db.from("sessions_formation").select("titre, date_debut, date_fin").eq("id", String(a.session_id)).maybeSingle();
        titre = s?.titre ?? null; fin = (s?.date_fin ?? s?.date_debut ?? null)?.slice(0, 10) ?? null;
      }
      const echeance = (() => { const d = new Date(`${fin ?? aujourdhui()}T12:00:00`); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10); })();
      const nom = fullName(c.prenom, c.nom);
      const { data: lien, error } = await db.from("evaluation_liens").insert({
        type, libelle: type === "chaud" ? "Évaluation de fin de formation" : "Votre formation, un mois après",
        contact_id: String(a.contact_id), destinataire_nom: nom, destinataire_email: c.email,
        dossier_id: str(a.dossier_id), session_id: str(a.session_id), formation_intitule: titre,
        date_fin_formation: fin, envoi_prevu_le: type === "froid" ? echeance : null, multi: false,
        created_by: await moi(db),
      }).select("id, token, libelle").single();
      if (error) return echec(error);
      if (type === "froid") return { ok: true, entite: "evaluation_liens", entite_id: lien.id, resultat: { envoi_prevu_le: echeance } };
      const url = `${x.origin}/evaluation/${lien.token}`;
      const intro = "Merci d'avoir participé à la formation. Pourriez-vous prendre 5 minutes pour nous dire ce que vous en avez pensé ? Vos réponses nous servent directement à améliorer nos formations.";
      const texte = [`Bonjour ${nom},`, "", intro, "", `Donner mon avis : ${url}`, "", "Merci,", "L'équipe Aissociate"].join("\n");
      const html = `<p>Bonjour ${escHtml(nom)},</p><p>${intro}</p>
        <p><a href="${url}" style="background:#ea6a1e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Donner mon avis</a></p>
        <p>Ou copiez ce lien : ${url}</p><p>Merci,<br/>L'équipe Aissociate</p>`;
      const err = await envoyerMail(x, c.email!, lien.libelle, html, texte, { contact_id: String(a.contact_id), dossier_id: str(a.dossier_id) });
      if (err) return { ok: false, erreur: `Lien créé mais e-mail non envoyé : ${err}` };
      await db.from("evaluation_liens").update({ statut: "envoye", sent_at: new Date().toISOString() }).eq("id", lien.id);
      return { ok: true, entite: "evaluation_liens", entite_id: lien.id };
    }
    case "proposer_conversion_lead": {
      const { data: l, error: e1 } = await db.from("contact_requests").select("*").eq("id", String(a.lead_id)).single();
      if (e1) return echec(e1);
      let contactId: string | null = l.contact_id;
      let cree = false;
      if (!contactId && l.email) {
        const { data: ex } = await db.from("contacts").select("id").ilike("email", l.email).limit(1).maybeSingle();
        contactId = ex?.id ?? null;
      }
      if (!contactId) {
        const { data: c, error } = await db.from("contacts").insert({
          type: "prospect", nom: l.last_name || l.email || "Sans nom", prenom: l.first_name,
          email: l.email, telephone: l.phone, besoin_resume: l.message,
          statut_prospect: "nouveau", owner_id: await moi(db),
        }).select("id").single();
        if (error) return echec(error);
        contactId = c.id;
        cree = true;
      }
      await db.from("contact_requests").update({ status: "converti", contact_id: contactId }).eq("id", l.id);
      return { ok: true, entite: "contacts", entite_id: contactId, resultat: { contact_cree: cree } };
    }
    default: return null;
  }
}
