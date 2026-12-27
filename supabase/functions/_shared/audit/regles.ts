// Audit blanc, règles de jugement des preuves (module pur, testé).
// L'IA lit et propose ; ce fichier décide de ce qui est recevable. Une pièce vierge,
// périmée ou illisible ne prouve rien, un avis « conforme » sans citation vérifiée
// n'existe pas, et la gravité d'un écart suit le guide, pas le modèle.
import { construireGrille, gravitesPossibles, type Cadrage, type LigneGrille } from "../qualiopi_referentiel.ts";

export type Avis = "conforme" | "mineure" | "majeure" | "preuve_manquante" | "non_applicable";
export const AVIS: { id: Avis; label: string }[] = [
  { id: "conforme", label: "Conforme" },
  { id: "mineure", label: "Non-conformité mineure" },
  { id: "majeure", label: "Non-conformité majeure" },
  { id: "preuve_manquante", label: "Preuve manquante" },
  { id: "non_applicable", label: "Non applicable" },
];

/** Ce que l'agent a relevé sur une pièce (audit_preuves.lecture). */
export type Lecture = {
  nature: string;
  resume: string;
  date_document: string | null;
  fin_validite: string | null;
  version: string | null;
  signature: "presente" | "absente" | "non_verifiable";
  personne: string | null;
  vierge: boolean;
  lisible: boolean;
  donnees_sante: boolean;
  consigne_suspecte: boolean;
  /** Seulement le début de la pièce a pu être lu. */
  partielle: boolean;
  /** Indicateurs que l'agent juge concernés. */
  indicateurs: number[];
};

export type Citation = { preuve_id: string; nom: string; page: number | null; extrait: string };
export type PieceEvaluee = { id: string; nom: string; texte: string; lecture: Lecture; a_remplacer?: string | null };
export type Verdict = { avis: Avis; motif: string; citations: Citation[]; manques: string[]; questions: string[]; alertes: string[] };

const chaine = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim().slice(0, max);
const liste = (v: unknown, max: number) => (Array.isArray(v) ? v : []).map((x) => chaine(x, 300)).filter(Boolean).slice(0, max);

/** Date AAAA-MM-JJ réelle, sinon null. */
export function dateIso(v: unknown): string | null {
  const s = chaine(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}

export const numeros = (v: unknown): number[] =>
  [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 33))].sort((a, b) => a - b);

/** Relit la réponse du modèle ; dans le doute, la valeur la moins favorable. */
export function normaliserLecture(b: Record<string, unknown>, partielle = false): Lecture {
  return {
    nature: chaine(b.nature, 120) || "Document",
    resume: chaine(b.resume, 600),
    date_document: dateIso(b.date_document), fin_validite: dateIso(b.fin_validite),
    version: chaine(b.version, 60) || null,
    signature: b.signature === "presente" || b.signature === "absente" ? b.signature : "non_verifiable",
    personne: chaine(b.personne, 120) || null,
    vierge: b.vierge === true, lisible: b.lisible !== false,
    donnees_sante: b.donnees_sante === true, consigne_suspecte: b.consigne_suspecte === true,
    partielle, indicateurs: numeros(b.indicateurs),
  };
}

/** Pourquoi une pièce ne peut rien prouver, ou null si elle est recevable. */
export function motifIrrecevable(l: Lecture, jour: string, aRemplacer?: string | null): string | null {
  if (aRemplacer) return "à remplacer, selon la direction";
  if (!l.lisible) return "illisible";
  if (l.vierge) return "vierge ou non remplie";
  if (l.fin_validite && l.fin_validite < jour) return `périmée depuis le ${l.fin_validite.split("-").reverse().join("/")}`;
  return null;
}

/** Seules les pièces recevables vont au modèle : une pièce périmée ne doit pas peser sur l'avis. */
export function trierPieces(pieces: PieceEvaluee[], jour: string): { recevables: PieceEvaluee[]; alertes: string[] } {
  const recevables: PieceEvaluee[] = [], alertes: string[] = [];
  for (const p of pieces) {
    const refus = motifIrrecevable(p.lecture, jour, p.a_remplacer);
    if (refus) alertes.push(`« ${p.nom} » : ${refus}`);
    else recevables.push(p);
  }
  return { recevables, alertes };
}

const DATE_LIMITE_ANS = 3;
/** Points à vérifier à la main sur une pièce recevable. */
export function doutes(l: Lecture, jour: string): string[] {
  const d: string[] = [];
  if (!l.date_document) d.push("non datée");
  else if (l.date_document > jour) d.push("datée dans le futur");
  else if (Number(jour.slice(0, 4)) - Number(l.date_document.slice(0, 4)) > DATE_LIMITE_ANS) d.push(`datée de ${l.date_document.slice(0, 4)}`);
  if (l.signature === "absente") d.push("non signée");
  if (l.partielle) d.push("lue en partie seulement");
  if (l.consigne_suspecte) d.push("contient un texte qui s'adresse à l'agent");
  return d;
}

const epurer = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const EXTRAIT_MIN = 12;

/** L'extrait figure-t-il vraiment dans la pièce ? (casse, accents et ponctuation ignorés) */
export function extraitPresent(extrait: string, texte: string): boolean {
  const e = epurer(extrait);
  return e.length >= EXTRAIT_MIN && ` ${epurer(texte)} `.includes(` ${e} `);
}

/** Page d'un extrait, d'après les repères « [page n] » posés à la lecture. */
export function pageDe(extrait: string, texte: string): number | null {
  const parties = texte.split(/\[page (\d+)\]/);
  for (let i = 1; i < parties.length; i += 2) if (extraitPresent(extrait, parties[i + 1])) return Number(parties[i]);
  return null;
}

const vide = (avis: Avis, motif: string, plus: Partial<Verdict> = {}): Verdict =>
  ({ avis, motif, citations: [], manques: [], questions: [], alertes: [], ...plus });

/** Cas réglés sans IA : exigence reportée, aucune pièce, aucune pièce recevable. */
export function verdictSansIA(ligne: LigneGrille, pieces: PieceEvaluee[], jour: string): Verdict | null {
  if (!ligne.applicable) return vide("non_applicable", ligne.raison ?? "Indicateur hors du périmètre.");
  if (ligne.amenagement && ligne.indicateur.nouvelEntrant === "surveillance") {
    return vide("non_applicable", "Nouvel entrant : exigence contrôlée à l'audit de surveillance.");
  }
  if (!pieces.length) return vide("preuve_manquante", "Aucune pièce n'est rattachée à cet indicateur.", { manques: [ligne.indicateur.preuves] });
  const refus = pieces.map((p) => ({ p, motif: motifIrrecevable(p.lecture, jour, p.a_remplacer) }));
  if (refus.every((r) => r.motif)) {
    return vide("preuve_manquante", `Aucune pièce recevable : ${refus.map((r) => `« ${r.p.nom} » ${r.motif}`).join(", ")}.`,
      { manques: [ligne.indicateur.preuves], alertes: refus.map((r) => `« ${r.p.nom} » : ${r.motif}`) });
  }
  return null;
}

/**
 * Transforme la réponse du modèle en avis recevable.
 * `pieces` est la liste envoyée au modèle, dans l'ordre : P1, P2…
 */
export function arbitrer(ligne: LigneGrille, pieces: PieceEvaluee[], rep: Record<string, unknown>, jour: string): Verdict {
  const numero = ligne.indicateur.numero;
  const citations: Citation[] = [];
  const alertes: string[] = [];
  let ecartees = 0;
  for (const c of (Array.isArray(rep.citations) ? rep.citations : []).slice(0, 12) as Record<string, unknown>[]) {
    const m = /^P(\d+)$/i.exec(chaine(c?.piece, 6));
    const p = m ? pieces[Number(m[1]) - 1] : undefined;
    const extrait = chaine(c?.extrait, 400);
    // Une citation introuvable dans la pièce est inventée ou déformée : elle ne compte pas.
    if (!p || motifIrrecevable(p.lecture, jour, p.a_remplacer) || !extraitPresent(extrait, p.texte)) { ecartees++; continue; }
    if (citations.some((x) => x.preuve_id === p.id && x.extrait === extrait)) continue;
    citations.push({ preuve_id: p.id, nom: p.nom, page: pageDe(extrait, p.texte), extrait });
  }

  for (const p of pieces) {
    const citee = citations.some((c) => c.preuve_id === p.id);
    if (citee && !p.lecture.indicateurs.includes(numero)) alertes.push(`« ${p.nom} » : peut-être hors sujet, la lecture ne la relie pas à cet indicateur`);
    if (citee || p.lecture.consigne_suspecte) {
      for (const d of doutes(p.lecture, jour)) alertes.push(`« ${p.nom} » : ${d}`);
    }
  }
  if (ecartees) alertes.push(`${ecartees} citation${ecartees > 1 ? "s" : ""} de l'agent introuvable${ecartees > 1 ? "s" : ""} dans les pièces, écartée${ecartees > 1 ? "s" : ""}`);

  const manques = liste(rep.manques, 6), questions = liste(rep.questions, 4);
  let motif = chaine(rep.motif, 1200) || "L'agent n'a pas motivé son avis.";
  const propose = chaine(rep.avis, 30);
  let avis: Avis;
  if (propose === "conforme") {
    avis = "conforme";
    if (!citations.length) {
      avis = "preuve_manquante";
      motif = `Aucun passage des pièces ne démontre la conformité que l'agent proposait. Son motif : ${motif}`;
    }
  } else if (propose === "ecart_partiel" || propose === "ecart_total") {
    const possibles = gravitesPossibles(numero);
    avis = propose === "ecart_partiel" && possibles.includes("mineure") ? "mineure" : "majeure";
  } else if (propose === "preuve_manquante") avis = "preuve_manquante";
  else {
    avis = "preuve_manquante";
    alertes.push("Réponse de l'agent incomplète : à évaluer à la main");
  }
  return { avis, motif, citations, manques, questions, alertes: [...new Set(alertes)].slice(0, 12) };
}

/** Message d'erreur si le responsable ne peut pas retenir cet avis, sinon null. */
export function refusValidation(p: { ligne: LigneGrille; avis: unknown; motif: string; avisAgent: Avis | null; nbRecevables: number }): string | null {
  const { ligne, avis } = p;
  if (!AVIS.some((a) => a.id === avis)) return "Choisissez un avis.";
  if (avis === "mineure" && !gravitesPossibles(ligne.indicateur.numero).includes("mineure")) {
    return `Sur l'indicateur ${ligne.indicateur.numero}, tout écart est une non-conformité majeure.`;
  }
  if (avis === "conforme" && !p.nbRecevables) return "Un avis conforme demande au moins une pièce lue et recevable.";
  if (avis !== p.avisAgent && p.motif.trim().length < 5) return "Expliquez pourquoi votre avis diffère de celui de l'agent.";
  return null;
}

export type Bilan = { applicables: number; valides: number; conformes: number; mineures: number; majeures: number; manquantes: number; pret: boolean | null };
type AvisRetenu = { indicateur: number; avis_final: string | null; a_revoir: boolean };

/** Bilan sur les seuls avis validés. `pret` reste null tant que tout n'est pas validé. */
export function bilan(cadrage: Cadrage, evaluations: AvisRetenu[]): Bilan {
  const applicables = construireGrille(cadrage).filter((l) => l.applicable).map((l) => l.indicateur.numero);
  const retenus = evaluations.filter((e) => applicables.includes(e.indicateur) && e.avis_final && !e.a_revoir);
  const nb = (a: Avis) => retenus.filter((e) => e.avis_final === a).length;
  const mineures = nb("mineure"), majeures = nb("majeure"), manquantes = nb("preuve_manquante");
  const complet = applicables.length > 0 && retenus.length === applicables.length;
  return {
    applicables: applicables.length, valides: retenus.length, conformes: nb("conforme"), mineures, majeures, manquantes,
    // Cinq mineures non levées comptent comme une majeure.
    pret: complet ? majeures === 0 && manquantes === 0 && mineures < 5 : null,
  };
}

/** Objet JSON d'une réponse de modèle, même entouré de réflexion ou de texte. */
export function lireJson(raw: string, cle: string): Record<string, unknown> | null {
  const s = raw.replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1>/gi, "").replace(/```(?:json)?/gi, "").trim();
  const essai = (t: string) => {
    try { const o = JSON.parse(t); return o && typeof o === "object" && !Array.isArray(o) && cle in o ? o as Record<string, unknown> : null; } catch { return null; }
  };
  const direct = essai(s);
  if (direct) return direct;
  for (let i = s.indexOf("{"); i >= 0; i = s.indexOf("{", i + 1)) {
    let prof = 0, dans = false, echap = false;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (echap) { echap = false; continue; }
      if (c === "\\") { echap = true; continue; }
      if (c === '"') { dans = !dans; continue; }
      if (dans) continue;
      if (c === "{") prof++;
      else if (c === "}" && --prof === 0) { const o = essai(s.slice(i, j + 1)); if (o) return o; break; }
    }
  }
  return null;
}
