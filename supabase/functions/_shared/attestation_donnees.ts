// Chargement des données de l'attestation de formation (règles : attestation.ts).
// Le client passé fixe le périmètre : RLS de l'utilisateur, ou service.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import {
  etatAttestation, jourLocal, type CreneauAttestation, type EtatAttestation, type SessionAttestation, type SignatureAttestation,
} from "./attestation.ts";

export type ParticipantAttestation = { id: string; contact_id: string | null; nom: string | null; prenom: string | null; email: string | null };
export type DossierAttestation = {
  session: SessionAttestation & { id: string; titre: string };
  participants: (ParticipantAttestation & { etat: EtatAttestation })[];
};

/**
 * Session, stagiaires et état de l'attestation de chacun ; null si la session
 * est introuvable ou hors périmètre. Une lecture en échec lève une erreur :
 * un émargement illisible ne doit pas passer pour un émargement vide ou complet.
 */
export async function chargerAttestations(db: SupabaseClient, sessionId: string): Promise<DossierAttestation | null> {
  const [s, p, c] = await Promise.all([
    db.from("sessions_formation").select("*").eq("id", sessionId).maybeSingle(),
    db.from("session_participants").select("id, contact_id, nom, prenom, email").eq("session_id", sessionId).order("nom"),
    db.from("emargement_creneaux").select("id, date, demi_journee, heures").eq("session_id", sessionId),
  ]);
  const erreur = s.error ?? p.error ?? c.error;
  if (erreur) throw new Error(erreur.message);
  if (!s.data) return null;
  const creneaux = (c.data ?? []) as CreneauAttestation[];
  let signatures: SignatureAttestation[] = [];
  if (creneaux.length) {
    const r = await db.from("emargement_signatures").select("creneau_id, participant_id, statut").in("creneau_id", creneaux.map((x) => x.id));
    if (r.error) throw new Error(r.error.message);
    signatures = (r.data ?? []) as SignatureAttestation[];
  }
  const session = s.data as DossierAttestation["session"];
  const aujourdhui = jourLocal(new Date().toISOString());
  return {
    session,
    participants: ((p.data ?? []) as ParticipantAttestation[])
      .map((x) => ({ ...x, etat: etatAttestation(session, creneaux, signatures, x.id, aujourdhui) })),
  };
}
