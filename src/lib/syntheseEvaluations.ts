/**
 * Synthèse des évaluations à chaud et à froid : regroupement par apprenant et
 * par formation, et dépouillement question par question. Fonctions pures,
 * partagées par la page Évaluations et sa page de synthèse.
 */
import { SECTIONS, noter, type EvaluationType, type Question, type Reponses } from './evaluation';
import type { Evaluation, EvaluationLien } from './database.types';

/** Score NPS : % promoteurs (9-10) − % détracteurs (0-6). */
export function scoreNps(valeurs: number[]): number | null {
  if (!valeurs.length) return null;
  const pro = valeurs.filter((v) => v >= 9).length;
  const det = valeurs.filter((v) => v <= 6).length;
  return Math.round(((pro - det) / valeurs.length) * 100);
}

export const moyenne = (xs: number[]): number | null =>
  xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null;

const nombre = (v: unknown): number | null => {
  if (v == null || v === '' || Array.isArray(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function reponsesDe(e: Evaluation): Reponses {
  const r = (e.reponses ?? {}) as unknown as Partial<Reponses>;
  return { version: 1, champs: r.champs ?? {}, valeurs: r.valeurs ?? {} };
}

// ── Indicateurs ──────────────────────────────────────────────────────────────

export type Indicateurs = {
  reponses: number;
  note: number | null;
  nps: number | null;
  /** Écart moyen d'auto-évaluation après − avant (à chaud uniquement). */
  progression: number | null;
  /** Questionnaires nominatifs partis, et part de ceux qui ont reçu une réponse. */
  envoyes: number;
  tauxReponse: number | null;
};

export function indicateurs(type: EvaluationType, evals: Evaluation[], liens: EvaluationLien[]): Indicateurs {
  const es = evals.filter((e) => e.type === type);
  const partis = liens.filter((l) => l.type === type && !l.multi
    && (l.statut === 'complete' || l.statut === 'envoye' || l.statut === 'relance' || !!l.sent_at));
  const repondus = partis.filter((l) => l.statut === 'complete').length;
  const nums = (xs: (number | null)[]) => xs.filter((n): n is number => n != null);
  return {
    reponses: es.length,
    note: moyenne(nums(es.map((e) => nombre(e.note_globale)))),
    nps: scoreNps(nums(es.map((e) => nombre(e.nps)))),
    progression: moyenne(nums(es.map((e) => noter(type, reponsesDe(e)).progression))),
    envoyes: partis.length,
    tauxReponse: partis.length ? Math.round((repondus / partis.length) * 100) : null,
  };
}

// ── Dépouillement par question ───────────────────────────────────────────────

export type Depouillement = {
  question: Question;
  /** Nombre de personnes ayant répondu à cette question. */
  total: number;
  /** Échelles et recommandation. */
  moyenne: number | null;
  /** Répartition des réponses, dans l'ordre des choix proposés. */
  repartition: { label: string; n: number }[];
  /** Réponses libres, avec leur auteur. */
  verbatims: { evalId: string; nom: string; texte: string }[];
};

export function depouillerQuestion(question: Question, evals: Evaluation[]): Depouillement {
  const lues = evals
    .map((e) => ({ e, v: reponsesDe(e).valeurs[question.id] }))
    .filter(({ v }) => (Array.isArray(v) ? v.length > 0 : v != null && String(v).trim() !== ''));
  const vide = { question, total: lues.length, moyenne: null, repartition: [], verbatims: [] };

  if (question.type === 'textarea') {
    return { ...vide, verbatims: lues.map(({ e, v }) => ({ evalId: e.id, nom: e.nom, texte: String(v).trim() })) };
  }
  if (question.type === 'scale' || question.type === 'nps') {
    const ns = lues.map(({ v }) => nombre(v)).filter((n): n is number => n != null);
    const choix = question.type === 'scale' ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    return {
      ...vide, total: ns.length, moyenne: moyenne(ns),
      repartition: choix.map((c) => ({ label: String(c), n: ns.filter((n) => n === c).length })),
    };
  }
  const choisis = lues.map(({ v }) => (Array.isArray(v) ? v : [String(v)]));
  // Une option retirée du questionnaire depuis la réponse reste comptée.
  const anciennes = [...new Set(choisis.flat())].filter((o) => !question.options.includes(o));
  return {
    ...vide,
    repartition: [...question.options, ...anciennes]
      .map((o) => ({ label: o, n: choisis.filter((c) => c.includes(o)).length })),
  };
}

export const depouiller = (type: EvaluationType, evals: Evaluation[]) => {
  const es = evals.filter((e) => e.type === type);
  return SECTIONS[type].map((section) => ({
    section, questions: section.questions.map((q) => depouillerQuestion(q, es)),
  }));
};

// ── Regroupement par apprenant et par formation ──────────────────────────────

export type Volet = { evaluation: Evaluation | null; lien: EvaluationLien | null };
export type Suivi = {
  cle: string; contactId: string | null; nom: string; email: string | null;
  formation: string; dateFin: string | null; chaud: Volet; froid: Volet;
};

const norme = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/**
 * Une ligne par apprenant et par formation, avec son volet à chaud et son volet
 * à froid, répondus ou non. Une personne se reconnaît à sa fiche contact, sinon
 * à son e-mail, sinon à son nom ; une formation à sa session, sinon à son
 * intitulé. Le lien d'envoi prime sur l'intitulé retapé par l'apprenant.
 */
export function suiviApprenants(evals: Evaluation[], liens: EvaluationLien[]): Suivi[] {
  const lienParId = new Map(liens.map((l) => [l.id, l]));
  const evalParId = new Map(evals.map((e) => [e.id, e]));
  const contactParEmail = new Map<string, string>();
  for (const l of liens) if (!l.multi && l.contact_id && l.destinataire_email) contactParEmail.set(norme(l.destinataire_email), l.contact_id);
  for (const e of evals) if (e.contact_id && e.email) contactParEmail.set(norme(e.email), e.contact_id);

  const personne = (contactId: string | null, email: string | null, nom: string | null, secours: string) => {
    const id = contactId ?? contactParEmail.get(norme(email)) ?? null;
    return { id, cle: id ?? (norme(email) || norme(nom) || secours) };
  };
  const formationDe = (session: string | null | undefined, intitule: string | null | undefined) =>
    session ? `s:${session}` : `f:${norme(intitule)}`;

  const suivis = new Map<string, Suivi>();
  const ligne = (
    p: { id: string | null; cle: string }, cleFormation: string,
    infos: { nom: string | null; email: string | null; formation: string | null; dateFin: string | null },
  ) => {
    const cle = `${p.cle}|${cleFormation}`;
    let s = suivis.get(cle);
    if (!s) {
      s = {
        cle, contactId: p.id, nom: '', email: null, formation: '', dateFin: null,
        chaud: { evaluation: null, lien: null }, froid: { evaluation: null, lien: null },
      };
      suivis.set(cle, s);
    }
    s.nom ||= infos.nom ?? '';
    s.email ??= infos.email;
    s.formation ||= infos.formation ?? '';
    s.dateFin ??= infos.dateFin;
    return s;
  };

  const ligneEval = (e: Evaluation) => {
    const l = e.lien_id ? lienParId.get(e.lien_id) : undefined;
    return ligne(
      personne(e.contact_id ?? (l && !l.multi ? l.contact_id : null), e.email, e.nom, e.id),
      formationDe(e.session_id ?? l?.session_id, l?.formation_intitule ?? e.formation_intitule),
      { nom: e.nom, email: e.email, formation: l?.formation_intitule ?? e.formation_intitule, dateFin: l?.date_fin_formation ?? null },
    );
  };

  const parDate = [...evals].sort((a, b) => b.completed_at.localeCompare(a.completed_at));
  // Deux réponses du même type pour une même formation : chacune garde sa ligne.
  for (const e of parDate) {
    const s = ligneEval(e);
    if (!s[e.type].evaluation) s[e.type].evaluation = e;
    else {
      suivis.set(`${s.cle}|${e.id}`, {
        ...s, cle: `${s.cle}|${e.id}`,
        chaud: { evaluation: null, lien: null }, froid: { evaluation: null, lien: null },
        [e.type]: { evaluation: e, lien: e.lien_id ? lienParId.get(e.lien_id) ?? null : null },
      });
    }
  }

  for (const l of liens) {
    // Un lien de groupe ne désigne personne ; un lien clos n'attend plus rien.
    if (l.multi || (!l.actif && l.statut !== 'complete')) continue;
    const source = l.source_evaluation_id ? evalParId.get(l.source_evaluation_id) : undefined;
    const s = source ? ligneEval(source) : ligne(
      personne(l.contact_id, l.destinataire_email, l.destinataire_nom, l.id),
      formationDe(l.session_id, l.formation_intitule),
      { nom: l.destinataire_nom, email: l.destinataire_email, formation: l.formation_intitule, dateFin: l.date_fin_formation },
    );
    s.dateFin ??= l.date_fin_formation;
    const volet = s[l.type];
    // Le lien de la réponse reçue l'emporte ; sinon le plus avancé (déjà parti).
    if (volet.evaluation?.lien_id === l.id || !volet.lien || (!volet.evaluation && !volet.lien.sent_at && l.sent_at)) volet.lien = l;
  }

  return [...suivis.values()].sort((a, b) =>
    (b.dateFin ?? '').localeCompare(a.dateFin ?? '') || a.nom.localeCompare(b.nom, 'fr'));
}
