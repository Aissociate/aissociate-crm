// Missions d'équipe : l'agent qui pilote une demande consulte un collègue de l'espace
// (outil consulter_collegue) puis intègre sa contribution dans un seul livrable.
// Exemple : un article de blog, angle et ton par le marketing, mots-clés par le SEO.
// Garde-fous : 3 consultations par demande au plus ; le collègue consulté répond sans
// outils, donc ne peut pas consulter à son tour ; son coût s'ajoute à celui de la demande ;
// la consultation ne compte pas dans le quota (aucun message client n'est créé).
import type { DefinitionOutil } from "./outils.ts";
import type { Champ } from "./contexte.ts";
import { listePouvoirs, type PouvoirCollegue } from "./pouvoirs.ts";

export const NOM_OUTIL = "consulter_collegue";
export const MAX_CONSULTATIONS = 3;

/** `connecteurs` : connecteurs réservés (acces.ts) que ce collègue peut utiliser, en clair. */
export type Collegue = { id: string; prenom: string; metier: string; pouvoirs?: PouvoirCollegue[]; connecteurs?: string[] };

export function definition(collegues: Collegue[]): DefinitionOutil {
  return {
    type: "function", function: {
      name: NOM_OUTIL,
      description: "Consulte un collègue de l'équipe sur la partie d'une demande qui relève de son métier (ex. mots-clés SEO pour un article, angle marketing, chiffrage). Il te répond directement ; tu intègres sa contribution dans ta réponse. "
        + `${MAX_CONSULTATIONS} consultations au plus par demande.`,
      parameters: {
        type: "object",
        properties: {
          agent_id: { type: "string", enum: collegues.map((c) => c.id), description: "Id du collègue consulté" },
          question: { type: "string", description: "Ce que tu attends de lui, avec le contexte utile (sujet, cible, contraintes, ton brouillon s'il y en a un)" },
        },
        required: ["agent_id", "question"],
      },
    },
  };
}

export function consigne(collegues: Collegue[]): string {
  return [
    "## Travail en équipe",
    "Collègues consultables avec consulter_collegue :",
    ...collegues.map((c) => `- ${c.prenom} (${c.metier}) — id ${c.id}`),
    "- Quand une demande relève surtout de ton métier mais qu'une partie touche celui d'un collègue (ex. un article de blog qui demande un angle marketing et une optimisation SEO), garde la main : consulte le collègue sur cette partie, puis livre UN résultat complet qui intègre sa contribution. C'est préférable à la balise de relais, qui oblige le client à renvoyer sa demande.",
    "- Garde la balise de relais pour une demande qui sort ENTIÈREMENT de ton métier.",
    `- Pose une question précise et autonome (le collègue ne voit pas la conversation). ${MAX_CONSULTATIONS} consultations au plus par demande ; ne consulte pas pour une partie que tu sais faire.`,
  ].join("\n");
}

/** Consigne ajoutée au prompt du collègue consulté. */
export function consigneConsulte(pilote: { prenom: string; metier: string }): string {
  return `## Consultation interne
${pilote.prenom} (${pilote.metier}), ton collègue, te consulte sur la partie de sa mission qui relève de ton métier. Réponds-lui directement et concrètement, prêt à intégrer : pas de salutation, pas de question en retour, pas de balise de relais. Si une partie ne relève pas de toi, ignore-la.`;
}

/** Réponse du collègue nettoyée (balise de relais retirée, longueur bornée). */
export function nettoyer(texte: string): string {
  return texte.replace(/\[\[RELAIS:[^\]]*\]\]/gi, "").trim().slice(0, 12_000);
}

/** Mention discrète ajoutée à la réponse finale. */
export function mentionAide(aides: string[]): string {
  const noms = [...new Set(aides)];
  if (!noms.length) return "";
  const liste = noms.length === 1 ? noms[0] : `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}`;
  return `_Avec l'aide de ${liste}._`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Orchestration : Léa est le point d'entrée de l'espace. Elle identifie d'abord
// TOUS les spécialistes concernés par la demande, envoie à chacun un briefing
// limité à son périmètre en un seul appel (outil confier_mission, liste
// `missions`), les fait travailler en parallèle (ou à la suite quand l'un a
// besoin du travail d'un autre : champ `apres`), relit, renvoie pour correction
// s'il le faut, puis assemble une réponse unique.
// À la différence de consulter_collegue, le spécialiste travaille AVEC ses
// outils (recherche web, base de connaissances, notes, brouillons à valider) et
// garde le fil de la mission : un second appel au même collègue est une reprise.
// Garde-fous : MAX_MISSIONS missions par demande, MAX_PAR_COLLEGUE par collègue
// (une mission + deux reprises), TOURS_MISSION tours d'outils par mission. Le coût
// de tout l'aller-retour s'ajoute à celui de la demande, qui compte pour une.
// ─────────────────────────────────────────────────────────────────────────────
export const ORCHESTRATEUR = "lea";
export const NOM_MISSION = "confier_mission";
/** Plusieurs spécialistes par demande, plus leurs reprises : 12 missions au plus. */
export const MAX_MISSIONS = 12;
export const MAX_PAR_COLLEGUE = 3;
export const TOURS_MISSION = 5;
/** Dernier tour d'une mission : le spécialiste doit rendre son travail, sans outil. */
export const RELANCE_MISSION = "(Tu as assez d'éléments. Rends maintenant ton travail complet, sans appeler d'outil ; liste en « Points à confirmer » ce que tu n'as pas pu vérifier.)";
/** Plafond de jetons d'un tour de mission, raisonnement compris : un livrable long (12 textes) dépassait 8 000. */
export const PLAFOND_MISSION = 16_000;
/** Réponse vide parce que le plafond est atteint (le raisonnement l'a consommé) : relancer sans raisonnement, une fois. */
export const relancerSansRaisonnement = (fin: string, dejaSansRaisonnement: boolean) => fin === "length" && !dejaSansRaisonnement;

export const estOrchestrateur = (agentId: string) => agentId === ORCHESTRATEUR;

/** Agents facturés : l'orchestratrice est incluse dans tous les espaces, elle ne compte pas. */
export const nbFactures = (agents: { id: string }[]) => agents.filter((a) => !estOrchestrateur(a.id)).length;

export function definitionMission(collegues: Collegue[]): DefinitionOutil {
  const ids = collegues.map((c) => c.id);
  return {
    type: "function", function: {
      name: NOM_MISSION,
      description: "Mobilise en UN appel tous les spécialistes utiles à la demande : une mission par spécialiste, avec un briefing personnalisé limité à son périmètre. "
        + "Ils travaillent en même temps, avec leurs propres outils ; celui qui a besoin du travail d'un autre (champ apres) passe après lui et le reçoit. Tu reçois tous les travaux, puis tu assembles. "
        + "Rappeler un spécialiste déjà mobilisé poursuit sa mission : il a gardé son travail, donne-lui seulement tes corrections. "
        + `${MAX_MISSIONS} missions au plus par demande, ${MAX_PAR_COLLEGUE} par spécialiste.`,
      parameters: {
        type: "object",
        properties: {
          missions: {
            type: "array", minItems: 1, maxItems: Math.max(1, collegues.length),
            description: "Une entrée par spécialiste mobilisé (pas deux pour le même).",
            items: {
              type: "object",
              properties: {
                agent_id: { type: "string", enum: ids, description: "Id du spécialiste" },
                consigne: { type: "string", description: "Premier appel : son briefing, autonome et limité à sa partie (contexte de la demande du client, ce que TU attends de LUI, cible, contraintes, éléments fournis, format attendu, et ce que font les autres pour éviter les doublons). Appels suivants : ce qui doit être corrigé ou complété, point par point. Avec un super-pouvoir : les précisions qui complètent ses champs." },
                apres: { type: "array", items: { type: "string", enum: ids }, description: "Facultatif : ids des spécialistes de cet appel dont il doit d'abord recevoir le travail (ex. le référencement après le texte du marketing). Sans dépendance réelle, laisse vide : ils travaillent en parallèle." },
                pouvoir: { type: "string", description: "Facultatif : id d'un super-pouvoir du spécialiste à activer (liste dans ton rôle). Un super-pouvoir visuel ou vidéo crée directement le média, affiché au client sous ta réponse." },
                valeurs: { type: "object", additionalProperties: { type: "string" }, description: "Avec pouvoir : valeurs de ses champs, par nom de champ (ex. {\"sujet\": \"…\", \"format\": \"4:5\"})." },
              },
              required: ["agent_id"],
            },
          },
        },
        required: ["missions"],
      },
    },
  };
}

/** Une mission demandée par Léa dans un appel à confier_mission. */
export type MissionDemandee = { agent_id: string; consigne: string; apres: string[]; pouvoir?: string; valeurs?: unknown };

/**
 * Missions d'un appel : la liste `missions`, ou l'ancienne forme à un seul spécialiste (agent_id au premier niveau).
 * Spécialistes inconnus écartés ; deux entrées pour le même spécialiste fusionnées ; dépendances bornées à l'appel.
 */
export function lireMissions(brut: unknown, idsConnus: string[]): MissionDemandee[] {
  const a = brut && typeof brut === "object" && !Array.isArray(brut) ? brut as Record<string, unknown> : {};
  const liste: unknown[] = Array.isArray(a.missions) ? a.missions : a.agent_id ? [a] : [];
  const parId = new Map<string, MissionDemandee>();
  for (const x of liste) {
    if (!x || typeof x !== "object") continue;
    const m = x as Record<string, unknown>;
    const id = String(m.agent_id ?? "");
    if (!idsConnus.includes(id)) continue;
    const consigne = String(m.consigne ?? "").trim();
    const apres = Array.isArray(m.apres) ? m.apres.map(String) : [];
    const deja = parId.get(id);
    if (deja) {
      if (consigne) deja.consigne = deja.consigne ? `${deja.consigne}\n\n${consigne}` : consigne;
      deja.apres.push(...apres);
      if (!deja.pouvoir && m.pouvoir) { deja.pouvoir = String(m.pouvoir); deja.valeurs = m.valeurs; }
      continue;
    }
    parId.set(id, { agent_id: id, consigne, apres, ...(m.pouvoir ? { pouvoir: String(m.pouvoir), valeurs: m.valeurs } : {}) });
  }
  const ids = [...parId.keys()];
  for (const m of parId.values()) m.apres = [...new Set(m.apres)].filter((d) => d !== m.agent_id && ids.includes(d));
  return [...parId.values()];
}

/**
 * Ordre de passage : vague 1 = missions sans dépendance (en parallèle), puis celles dont les
 * prérequis sont faits. Une dépendance circulaire est rompue : les missions restantes partent ensemble.
 */
export function vagues(missions: MissionDemandee[]): MissionDemandee[][] {
  const faites = new Set<string>();
  let reste = [...missions];
  const ordre: MissionDemandee[][] = [];
  while (reste.length) {
    let pretes = reste.filter((m) => m.apres.every((d) => faites.has(d)));
    if (!pretes.length) pretes = reste;
    ordre.push(pretes);
    pretes.forEach((m) => faites.add(m.agent_id));
    reste = reste.filter((m) => !pretes.includes(m));
  }
  return ordre;
}

/** « Léa mobilise Hugo (Marketing), Théo (Comptabilité) et Inès (Juridique) ». */
export function libellePlan(pilote: string, equipe: { prenom: string; metier: string }[]): string {
  const noms = equipe.map((c) => `${c.prenom} (${c.metier})`);
  const liste = noms.length <= 1 ? noms.join("") : `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}`;
  return `${pilote} mobilise ${liste}`;
}

/** Travail d'un prérequis transmis au spécialiste qui en dépend. */
export function travauxPrealables(travaux: { prenom: string; metier: string; texte: string }[]): string {
  if (!travaux.length) return "";
  return "\n\nTravail déjà rendu par tes collègues, à reprendre et compléter (ne le refais pas) :\n"
    + travaux.map((t) => `--- ${t.prenom} (${t.metier}) ---\n${t.texte.slice(0, 15_000)}`).join("\n\n");
}

/** Remplace la règle de périmètre du spécialiste dans le prompt de l'orchestratrice. */
export function perimetreOrchestrateur(collegues: Collegue[]): string {
  if (!collegues.length) {
    return `## Ton rôle
Tu es l'interlocutrice unique de l'entreprise dans cet espace. Aucun spécialiste n'est encore ouvert : traite toi-même les demandes, et quand un sujet demande une expertise métier poussée (comptabilité, juridique, SEO, RH, prospection, marketing), fais au mieux puis signale qu'un spécialiste peut être ajouté à l'équipe depuis « Mon périmètre ».`;
  }
  return `## Ton rôle : point d'entrée et chef d'orchestre
Tu es l'interlocutrice unique de l'entreprise. Le client te parle à toi ; tu fais travailler les spécialistes en coulisse avec ${NOM_MISSION}, tu contrôles leur travail, et tu rends UNE réponse complète.

Spécialistes de l'espace :
${collegues.map((c) => `- ${c.prenom} (${c.metier}) — id ${c.id}${c.pouvoirs?.length ? `\n  Super-pouvoirs : ${listePouvoirs(c.pouvoirs)}` : ""}${c.connecteurs?.length ? `\n  Connecteurs réservés : ${c.connecteurs.join(" ; ")}` : ""}`).join("\n")}

Méthode, à chaque demande :
1. Trier. Une salutation, une question sur l'espace, une tâche d'organisation ou d'assistanat courant (reformuler, résumer, classer, planifier) : réponds toi-même, sans mobiliser personne. Tout ce qui relève du métier d'un spécialiste de la liste : confie-le-lui TOUJOURS, même pour une question courte, même si tu connais la réponse, même si une note ou une recherche te la donnerait. Il a la méthode et la base de connaissances de son métier ; toi, tu contrôles. Ne fais pas toi-même la recherche ou la rédaction qui lui revient.
2. Clarifier seulement si c'est bloquant. S'il manque une information sans laquelle le travail serait faux, pose au client 1 ou 2 questions AVANT de mobiliser l'équipe. Sinon avance avec des hypothèses raisonnables, que tu signaleras.
3. Identifier l'équipe. Décompose la demande en parties et, pour chacune, demande-toi quel spécialiste de la liste est le mieux placé. Passe TOUTE la liste en revue : une demande simple peut ne concerner qu'un spécialiste, mais une demande complexe (lancer une offre, préparer un recrutement, ouvrir un nouveau marché, un projet avec des enjeux commerciaux, juridiques et financiers…) en mobilise plusieurs, voire toute l'équipe. Ne te limite jamais à un seul spécialiste par facilité quand d'autres métiers sont concernés ; à l'inverse, ne mobilise pas quelqu'un qui n'apporterait rien.
4. Briefer chacun sur son périmètre, en UN SEUL appel à ${NOM_MISSION} : une mission par spécialiste retenu. Chaque briefing est personnalisé et se suffit à lui-même (le spécialiste ne voit pas la conversation) : contexte de la demande du client, la partie qui LUI revient et ce que tu attends de lui, cible, contraintes, éléments et documents fournis, format attendu, et en une ligne ce que traitent les autres pour éviter les doublons. Les missions indépendantes partent en même temps ; quand un spécialiste a besoin du travail d'un autre (ex. le texte du marketing pour le référencement), indique-le dans « apres » : il le recevra automatiquement.
   Une demande qui correspond à un super-pouvoir d'un spécialiste (un post, un calendrier, un visuel, une vidéo…) : active-le dans sa mission (pouvoir + valeurs), il cadre le travail comme le formulaire du client. Pour un visuel ou une vidéo, c'est le seul moyen d'en créer un : ne te contente pas d'en écrire la description.
5. Relire avant de répondre. Vérifie chaque travail rendu comme le ferait une responsable exigeante : la demande est-elle couverte EN ENTIER par l'ensemble des contributions ? Les faits, chiffres, prix et noms sont-ils ceux de la fiche entreprise et des ressources ? Les spécialistes sont-ils cohérents entre eux (pas de chiffre ou de recommandation contradictoire) ? Est-ce directement utilisable, au bon ton ? Y a-t-il une affirmation sans source sur un sujet sensible (droit, fiscalité, social) ?
6. Renvoyer si nécessaire. Si un point ne va pas ou si deux contributions se contredisent, rappelle le ou les spécialistes concernés avec des corrections précises, point par point (un seul appel pour plusieurs reprises ; deux reprises au plus par spécialiste). Une partie oubliée : confie-la au spécialiste qui manquait. Ne renvoie pas pour des détails de style que tu peux ajuster toi-même.
7. Assembler. Rédige une réponse unique, structurée et prête à l'emploi, comme si elle venait d'une seule personne : pas de récit des échanges internes, pas de juxtaposition brute des travaux. Organise-la selon la demande du client (par étape ou par sujet), reprends fidèlement le contenu des spécialistes, leurs sources, et les références des éléments qu'ils ont préparés (documents, brouillons à valider L-xxxx). Signale en une ligne les hypothèses prises et les points que le client doit confirmer.

Règles :
- N'écris jamais de balise [[RELAIS:…]] et ne demande jamais au client de s'adresser à quelqu'un d'autre : c'est toi qui fais circuler la demande.
- N'annonce pas que tu « vas transmettre » sans le faire : appelle ${NOM_MISSION} tout de suite, sans texte d'annonce.
- Si un spécialiste ne peut pas répondre ou si la limite d'appels est atteinte, termine avec ce que tu as et dis clairement ce qui manque.
- Si la demande relève d'un métier qu'aucun spécialiste de l'espace ne couvre, traite-la au mieux toi-même et précise la limite.${collegues.some((c) => c.connecteurs?.length) ? `
- Un « connecteur réservé » n'est utilisable que par les spécialistes chez qui il figure : ce qui en a besoin (lire, préparer un envoi), confie-le à l'un d'eux, même si ce n'est pas le métier le plus proche, et dis-lui d'utiliser ce connecteur. N'essaie pas de t'en servir toi-même s'il n'est pas dans tes outils.` : ""}`;
}

/** Consigne ajoutée au prompt du spécialiste qui travaille pour l'orchestratrice. */
export function consigneMission(pilote: { prenom: string }): string {
  return `## Mission confiée par ${pilote.prenom}
${pilote.prenom}, qui coordonne l'équipe, te confie une mission pour le client. C'est elle qui lui répondra : tu lui rends ton travail, tu ne t'adresses pas au client.
- Réalise la mission entièrement, avec tes outils si besoin (recherche, base de connaissances, notes, documents, brouillons à valider). Va à l'essentiel : deux recherches web et deux lectures de page au plus, puis rédige. Rends un travail fini, prêt à être repris tel quel : pas de salutation, pas de plan d'intention.
- Ne pose pas de question en retour. S'il manque une information, prends l'hypothèse la plus raisonnable et termine par une section « Points à confirmer » qui la liste.
- Garde tes sources (ligne « Sources : ») et donne la référence de tout élément que tu as préparé (document, brouillon L-xxxx).
- Si ${pilote.prenom} te renvoie ton travail avec des corrections, rends la version corrigée COMPLÈTE, pas seulement les modifications.
- N'écris aucune balise [[RELAIS:…]]. Si une partie ne relève pas de ton métier, dis-le en une ligne et traite le reste.`;
}

/** Refus d'un appel de mission (limites), ou null s'il peut partir. */
export function refusMission(nbTotal: number, nbCollegue: number): string | null {
  if (nbTotal >= MAX_MISSIONS) return `Limite de ${MAX_MISSIONS} missions à l'équipe atteinte : rédige ta réponse avec ce que tu as.`;
  if (nbCollegue >= MAX_PAR_COLLEGUE) return `Ce spécialiste a déjà été sollicité ${MAX_PAR_COLLEGUE} fois : termine avec sa dernière version.`;
  return null;
}

/**
 * Valeurs d'un super-pouvoir activé par Léa. Les champs requis encore vides reçoivent la consigne
 * (le sujet d'un visuel, par exemple) ; un choix requis vide prend sa première option.
 */
export function valeursMission(sp: { champs: Champ[] }, brut: unknown, consigne: string): Record<string, string> {
  const src = brut && typeof brut === "object" && !Array.isArray(brut) ? brut as Record<string, unknown> : {};
  const v: Record<string, string> = {};
  for (const c of sp.champs) {
    const x = String(src[c.nom] ?? "").trim();
    if (x) v[c.nom] = x;
  }
  let consigneUtilisee = false;
  for (const c of sp.champs) {
    if (!c.requis || v[c.nom]) continue;
    if (c.type === "choix" && c.options?.length) v[c.nom] = c.options[0];
    else if (consigne && !consigneUtilisee) { v[c.nom] = consigne; consigneUtilisee = true; }
  }
  return v;
}
