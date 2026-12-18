// Accord donné dans la conversation : « c'est ok, envoie » écrit par le propriétaire vaut un clic
// sur « Valider » pour la proposition en attente de cette conversation (règles : autonomie_regles.ts).
// La décision passe par gouvernance.deciderLivrable, comme le clic et le « VALIDÉ » par e-mail.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { deciderLivrable } from "./gouvernance.ts";
import { refLivrable } from "./liaison.ts";
import { chargerReglage } from "./autonomie.ts";
import { choisirPourAccord, type EnAttente } from "./autonomie_regles.ts";

const NOTE = "Note du Studio, qui ne vient pas du client";
const citer = (l: EnAttente) => `${refLivrable(l.id)} « ${l.titre} »`;

/**
 * Si le message est un accord, valide la proposition visée et rend la note à joindre à la demande
 * pour que l'agent confirme (ou demande laquelle valider s'il y en a plusieurs). Sinon null.
 */
export async function accordDansLaConversation(
  sb: SupabaseClient, wsId: string, conversationId: string, message: string, acteur: string, prenomsAgents: string[],
): Promise<string | null> {
  // Lecture bon marché d'abord : la plupart des messages ne sont pas des accords.
  if (choisirPourAccord(message, [{ id: "x", titre: "" }], prenomsAgents) === null) return null;
  const { reglage } = await chargerReglage(sb, wsId);
  if (!reglage.accord_chat) return null;
  const { data } = await sb.from("studio_livrables").select("id, titre, action")
    .eq("workspace_id", wsId).eq("conversation_id", conversationId).eq("statut", "a_valider")
    .order("created_at", { ascending: true }).limit(20);
  const enAttente = (data ?? []).filter((l) => l.action).map((l) => ({ id: String(l.id), titre: String(l.titre) }));
  const choix = choisirPourAccord(message, enAttente, prenomsAgents);
  if (!choix) return null;
  if ("demander" in choix) {
    return `[${NOTE} : le propriétaire donne son accord, mais ${choix.demander.length} propositions attendent dans cette conversation : ${choix.demander.map(citer).join(" ; ")}. Rien n'a été validé. Demande-lui laquelle il valide, en citant les références ; il peut répondre « valide L-xxxxxxxx ».]`;
  }
  const r = await deciderLivrable(sb, wsId, { acteur, proprietaire: true }, {
    id: choix.valider.id, statut: "valide", commentaire: `Accord donné dans la conversation : « ${message.slice(0, 200)} »`,
  });
  if ("erreur" in r) {
    return r.statut === 422
      ? `[${NOTE} : le propriétaire donne son accord pour ${citer(choix.valider)}, mais rien n'a été validé ni envoyé : ${r.erreur} Explique-le simplement et propose de corriger.]`
      : null;
  }
  if (r.erreur_action) {
    return `[${NOTE} : par ce message, le propriétaire a validé ${citer(choix.valider)}, mais l'exécution a échoué : ${r.erreur_action}. Explique-le simplement ; il peut la relancer depuis « Tous les livrables ». Ne refais pas la proposition.]`;
  }
  return `[${NOTE} : par ce message, le propriétaire a validé ${citer(choix.valider)}. L'action vient d'être exécutée${r.lien ? ` (lien : ${r.lien})` : ""}. Confirme-le en une phrase ; ne redemande pas de validation et ne refais pas la proposition.]`;
}
