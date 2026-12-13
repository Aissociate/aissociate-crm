// Première mission guidée : à la première ouverture de l'espace, une mission concrète, tirée des
// réponses du questionnaire d'inscription, à lancer en un clic depuis « Aujourd'hui ».
// Module PUR (testé) : `construireMe` (etats.ts) l'appelle tant que l'espace n'a aucune conversation.
//
// Chaque mission se fait SANS outil relié (ni messagerie, ni agenda) : elle doit réussir dès la
// première minute d'un stage. Le texte est celui que le dirigeant enverrait lui-même à l'agent.

import type { Reponses } from "./questionnaire.ts";

export type PremiereMission = {
  agent_id: string;
  /** Ce que le dirigeant reçoit : « Trois publications prêtes à poster ». */
  titre: string;
  /** Demande envoyée telle quelle à l'agent. */
  message: string;
};

const ORCHESTRATEUR = "lea";

const court = (v: unknown, max: number) => {
  const t = String((Array.isArray(v) ? v.join(", ") : v) ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
/** Phrase d'un texte libre : finit par un point, sans le doubler. */
const phrase = (t: string) => (/[.!?…]$/.test(t) ? t : `${t}.`);

type Contexte = { nom: string; activite: string; vend: string; taches: string };
type Modele = { titre: string; message: (c: Contexte) => string };

/** « Boulangerie Payet (boulangerie artisanale) ». */
const entreprise = (c: Contexte) => `${c.nom}${c.activite ? ` (${c.activite})` : ""}`;
const offre = (c: Contexte) => (c.vend ? ` Ce que nous vendons, et à qui : ${phrase(c.vend)}` : "");

const MODELES: Record<string, Modele> = {
  lea: {
    titre: "Un plan pour gagner du temps dès cette semaine",
    message: (c) => `Je dirige ${entreprise(c)}.${c.taches ? ` Voici ce qui me prend le plus de temps chaque semaine : ${phrase(c.taches)}` : offre(c)} Propose-moi un plan simple pour cette semaine : les trois tâches à confier en premier à l'équipe, et pour chacune ce que je recevrai.`,
  },
  hugo: {
    titre: "Trois publications prêtes à poster",
    message: (c) => `Rédige trois publications pour les réseaux sociaux de ${entreprise(c)} : une qui présente notre activité, une qui met en avant une offre, une qui donne un conseil utile à nos clients.${offre(c)} Pour chacune, donne le texte prêt à publier et une idée de visuel.`,
  },
  sam: {
    titre: "Un e-mail de prospection prêt à envoyer",
    message: (c) => `Rédige un e-mail de prospection pour ${entreprise(c)}.${offre(c)} Décris d'abord en une phrase le client idéal à qui l'envoyer, puis donne l'objet, le message, et une relance courte à envoyer cinq jours plus tard.`,
  },
  ines: {
    titre: "Cinq idées d'articles pour votre site",
    message: (c) => `Propose cinq idées d'articles pour le site de ${entreprise(c)}.${offre(c)} Pour chacune, donne le titre, la question que se pose le client et le plan en trois parties. Rédige ensuite l'introduction du premier article.`,
  },
  mael: {
    titre: "Deux relances pour vos devis sans réponse",
    message: (c) => `Rédige, au nom de ${entreprise(c)}, deux e-mails de relance pour un devis resté sans réponse : un message courtois à envoyer au bout d'une semaine, un message plus direct au bout de trois semaines. Laisse entre crochets le nom du client, l'objet du devis et son montant.`,
  },
  nora: {
    titre: "L'accueil d'une nouvelle recrue, jour par jour",
    message: (c) => `Prépare le parcours d'accueil d'une nouvelle personne chez ${entreprise(c)} : le programme de sa première semaine, jour par jour, et la liste de ce qu'il faut préparer avant son arrivée.`,
  },
  theo: {
    titre: "Trois relances pour une facture impayée",
    message: (c) => `Rédige, au nom de ${entreprise(c)}, les trois relances d'une facture impayée : un rappel aimable à l'échéance, une relance ferme quinze jours plus tard, une mise en demeure au bout de trente jours. Laisse entre crochets le numéro de la facture, son montant et sa date.`,
  },
};

/**
 * Mission proposée à la première ouverture ; null si l'espace n'a aucun agent ouvert.
 * `ouverts` : agents de l'espace, dans l'ordre d'affichage. `souhaites` : agents cochés au
 * questionnaire. Un spécialiste demandé passe avant Léa : c'est lui que le client est venu chercher.
 */
export function premiereMission(o: { ouverts: string[]; souhaites?: string[]; reponses?: Reponses; nomEspace: string }): PremiereMission | null {
  if (!o.ouverts.length) return null;
  const r = o.reponses ?? {};
  const c: Contexte = {
    nom: court(r.A1, 80) || court(o.nomEspace.replace(/^µ/, ""), 80) || "mon entreprise",
    activite: court(r.A2, 100), vend: court(r.B1, 300), taches: court(r.B7, 300),
  };
  const ouverts = new Set(o.ouverts);
  const demandes = (o.souhaites ?? []).filter((a) => ouverts.has(a) && MODELES[a]);
  const agent = demandes.find((a) => a !== ORCHESTRATEUR)
    ?? (ouverts.has(ORCHESTRATEUR) ? ORCHESTRATEUR : null)
    ?? o.ouverts.find((a) => MODELES[a])
    ?? o.ouverts[0];
  // Agent ajouté depuis le CRM, inconnu d'ici : la mission générale de Léa lui convient.
  const modele = MODELES[agent] ?? MODELES[ORCHESTRATEUR];
  return { agent_id: agent, titre: modele.titre, message: modele.message(c) };
}
