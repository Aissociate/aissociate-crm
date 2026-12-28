// Faits du CRM remis au contrôleur : la référence contre laquelle un message
// sortant est relu. Une lecture en échec est écrite « lecture impossible » : le
// contrôleur ne doit pas prendre un trou pour une preuve.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { connaissanceSite, PAGES_SITE, SITE } from "../site_aissociate.ts";
import type { PagesSite } from "./liens.ts";

const AUTRES_PAGES = ["/mentions-legales", "/confidentialite", "/accessibilite", "/reclamations", "/agents-ia"];
/** Page de formation écrite dans le code du site, absente de la table. */
const FORMATION_STATIQUE = "closer-ia-cpf";

export const pageFormation = (slug: string | null | undefined): string | null => (slug ? `${SITE}/formations/${slug}` : null);

export async function chargerPages(db: SupabaseClient): Promise<PagesSite> {
  const [f, b] = await Promise.all([
    db.from("formations").select("slug").eq("actif", true).limit(500),
    db.from("blog_articles").select("slug").eq("published", true).limit(5000),
  ]);
  const slugs = (r: { data: unknown; error: unknown }) => (r.error || !r.data ? null : (r.data as { slug: string | null }[]).map((x) => x.slug).filter((s): s is string => !!s));
  const formations = slugs(f);
  return {
    fixes: [...PAGES_SITE.map((p) => new URL(p.url).pathname.replace(/\/+$/, "") || "/"), ...AUTRES_PAGES],
    formations: formations && [...formations, FORMATION_STATIQUE],
    articles: slugs(b),
  };
}

type Lecture = { data: unknown; error: { message: string } | null };
const bloc = (titre: string, r: Lecture): string => {
  if (r.error) return `## ${titre}\n(lecture impossible)`;
  const l = Array.isArray(r.data) ? r.data : r.data ? [r.data] : [];
  return `## ${titre}\n${l.length ? l.map((x) => `- ${JSON.stringify(x)}`).join("\n") : "(aucun)"}`;
};

const adresse = (d: string) => (/<([^>]+)>/.exec(d)?.[1] ?? d).trim().toLowerCase();

export async function chargerFaits(db: SupabaseClient, cible: { destinataires: string[]; contactId?: string | null }): Promise<string> {
  const jour = new Date().toISOString().slice(0, 10);
  const colonnes = "id, civilite, prenom, nom, email, telephone, ville, entreprise_id, besoin_resume, formation_envisagee, financement_envisage, date_formation, notes, lien_visio";
  // Au-delà de quelques destinataires, c'est une diffusion : pas de dossier individuel à relire.
  const mails = [...new Set(cible.destinataires.map(adresse).filter(Boolean))].slice(0, 5);
  const lireContacts = async (): Promise<Lecture> => {
    if (cible.contactId) return await db.from("contacts").select(colonnes).eq("id", cible.contactId).limit(1);
    const lus = await Promise.all(mails.map((m) => db.from("contacts").select(colonnes).ilike("email", m.replace(/[\\%_]/g, "\\$&")).limit(1)));
    return { data: lus.flatMap((r) => r.data ?? []), error: lus.find((r) => r.error)?.error ?? null };
  };
  const [organisme, formations, sessions, contacts] = await Promise.all([
    db.from("parametres").select("valeur").eq("cle", "organisme").maybeSingle(),
    db.from("formations").select("intitule, reference, duree_heures, modalite, prix, prix_intra, certifiante, code_certification, public_vise, prerequis, slug").eq("actif", true).limit(100),
    db.from("sessions_formation").select("titre, date_debut, date_fin, lieu, modalite, formateur, lien_visio").gte("date_debut", jour).order("date_debut", { ascending: true }).limit(40),
    lireContacts(),
  ]);
  const o = (organisme.data?.valeur ?? {}) as Record<string, unknown>;
  const org = Object.fromEntries(["nom", "email", "telephone", "adresse", "code_postal", "ville", "siret", "nda", "qualiopi", "tva_intra", "forme_juridique"].map((k) => [k, o[k]]).filter(([, v]) => v));
  const catalogue = ((formations.data ?? []) as Record<string, unknown>[]).map(({ slug, ...f }) => ({ ...f, page: pageFormation(slug as string | null) }));

  const parties = [
    `Date du jour : ${jour}.`,
    bloc("Notre organisme", { data: org, error: organisme.error }),
    bloc("Catalogue des formations (prix en euros)", { data: catalogue, error: formations.error }),
    bloc("Sessions à venir", sessions),
    connaissanceSite("tout"),
    bloc("Destinataire", contacts),
  ];
  const ids = ((contacts.data ?? []) as { id: string }[]).map((c) => c.id);
  if (ids.length) {
    const [devis, factures, inscriptions, actions, recus] = await Promise.all([
      db.from("devis").select("numero, statut, date_emission, date_validite, objet, total_ht, total_ttc, tva_exoneree, devis_lignes(designation, description, quantite, unite, prix_unitaire_ht)").in("contact_id", ids).order("date_emission", { ascending: false }).limit(10),
      db.from("factures").select("numero, statut, date_emission, date_echeance, objet, total_ht, total_ttc, date_reglement").in("contact_id", ids).order("date_emission", { ascending: false }).limit(10),
      db.from("session_participants").select("statut, sessions_formation(titre, date_debut, date_fin, lieu, modalite, formateur, lien_visio)").in("contact_id", ids).limit(10),
      db.from("contact_actions").select("date_action, heure_action, type, description, faite").in("contact_id", ids).order("date_action", { ascending: false }).limit(15),
      // Reçus seulement : nos anciens envois ont pu contenir l'erreur recherchée.
      db.from("emails").select("sent_at, sujet, corps").in("contact_id", ids).eq("direction", "entrant").order("sent_at", { ascending: false }).limit(5),
    ]);
    const messages = { ...recus, data: ((recus.data ?? []) as { sent_at: string; sujet: string; corps: string | null }[]).map((m) => ({ ...m, corps: String(m.corps ?? "").slice(0, 1200) })) };
    parties.push(
      bloc("Devis du destinataire", devis), bloc("Factures du destinataire", factures), bloc("Inscriptions du destinataire", inscriptions),
      bloc("Suivi du destinataire", actions), bloc("Derniers messages REÇUS du destinataire (ses propos, pas des faits établis)", messages),
    );
  }
  return parties.join("\n\n");
}
