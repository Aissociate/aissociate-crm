// Signataires de l'organisme (Paramètres → Signataires, clé `signataires`) :
// chacun apporte son nom, sa fonction et SA signature. Module pur, testé.

export type Signataire = {
  id: string; prenom: string; nom: string; qualite: string;
  /** Signature seule (PNG/JPG), posée dans le cadre du responsable. */
  signature_url: string;
  /** Image « cachet + signature » déjà composée : remplace le cachet de l'organisme. */
  cachet_url: string;
};

/** Liste propre depuis la valeur enregistrée ; une entrée sans nom est ignorée. */
export function lireSignataires(valeur: unknown): Signataire[] {
  const items = (valeur as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  const t = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  return items
    .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
    .map((i) => ({
      id: t(i.id), prenom: t(i.prenom), nom: t(i.nom), qualite: t(i.qualite),
      signature_url: t(i.signature_url), cachet_url: t(i.cachet_url),
    }))
    .filter((s) => s.id && s.nom);
}

/** Champs du formulaire renseignés par le choix d'un signataire. */
export function champsSignataire(s: Signataire) {
  return {
    signataire_id: s.id,
    signataire: [s.prenom, s.nom].filter(Boolean).join(" "),
    fonction: s.qualite,
    signataire_nom: [s.nom.toUpperCase(), s.prenom].filter(Boolean).join(" "),
  };
}
