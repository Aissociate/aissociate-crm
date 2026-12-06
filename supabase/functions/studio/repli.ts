// Ce que le client lit quand l'agent n'a rédigé aucune réponse (modèle resté muet après ses
// outils, ou étapes épuisées sur une demande trop large). Plutôt qu'un « reformulez » sans
// explication : ce qui a été fait, et comment obtenir la suite. Module pur.

/** Message de repli. `faits` : libellés des étapes déjà menées (recherches, lectures), dans l'ordre. */
export function repliSansReponse(faits: string[]): string {
  const vus = [...new Set(faits.map((f) => f.trim()).filter(Boolean))];
  if (!vus.length) return "Je n'ai pas pu produire de réponse. Pouvez-vous reformuler votre demande ?";
  const montres = vus.slice(-8);
  const reste = vus.length - montres.length;
  return [
    "Je n'ai pas réussi à rédiger ma réponse : la demande m'a pris plus d'étapes que prévu. Voici ce que j'ai fait :",
    "",
    ...(reste > 0 ? [`- ${reste} autre${reste > 1 ? "s" : ""} étape${reste > 1 ? "s" : ""} avant celles-ci`] : []),
    ...montres.map((f) => `- ${f}`),
    "",
    "Répondez « continue » pour que je rédige la synthèse avec ce que j'ai déjà lu, ou réduisez la demande (une période plus courte, un seul expéditeur).",
  ].join("\n");
}
