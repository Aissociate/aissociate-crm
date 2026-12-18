import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronDown, MessageSquareHeart, Star, TrendingUp, Users } from 'lucide-react';
import { useCollection } from '@/hooks/useCollection';
import { PageHeader, Table, Spinner, EmptyState, Badge, Card, StatCard, type Tone } from '@/components/ui';
import { SECTIONS, TYPE_LABELS, appreciation, noter, type EvaluationType } from '@/lib/evaluation';
import {
  depouiller, indicateurs, reponsesDe, suiviApprenants, type Depouillement, type Suivi, type Volet,
} from '@/lib/syntheseEvaluations';
import { formatDate, cn } from '@/lib/utils';
import type { Evaluation, EvaluationLien } from '@/lib/database.types';

/**
 * Synthèse des évaluations à chaud et à froid (Qualiopi indicateurs 11 et 30) :
 * les indicateurs d'ensemble, le détail par apprenant (toutes ses réponses, à
 * chaud et à froid côte à côte) et le dépouillement question par question.
 * Lecture seule : les liens et les envois se gèrent dans « Évaluations ».
 */

type Onglet = 'apprenants' | EvaluationType;

const fr = (n: number) => n.toLocaleString('fr-FR');
const signe = (n: number) => `${n > 0 ? '+' : ''}${fr(n)}`;
const noteTone = (n: number): Tone => (n >= 4 ? 'success' : n >= 3 ? 'warning' : 'danger');
const anneeDe = (s: Suivi) =>
  (s.dateFin ?? s.chaud.evaluation?.completed_at ?? s.froid.evaluation?.completed_at ?? '').slice(0, 4);

export default function SyntheseEvaluations() {
  const evals = useCollection<Evaluation>('evaluations', { orderBy: { column: 'completed_at', ascending: false } });
  const liens = useCollection<EvaluationLien>('evaluation_liens', { orderBy: { column: 'created_at', ascending: false } });

  const [onglet, setOnglet] = useState<Onglet>('apprenants');
  const [formation, setFormation] = useState('');
  const [annee, setAnnee] = useState('');
  const [recherche, setRecherche] = useState('');
  const [ouvert, setOuvert] = useState<string | null>(null);

  const suivis = useMemo(() => suiviApprenants(evals.data, liens.data), [evals.data, liens.data]);
  const formations = useMemo(
    () => [...new Set(suivis.map((s) => s.formation).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')),
    [suivis],
  );
  const annees = useMemo(() => [...new Set(suivis.map(anneeDe).filter(Boolean))].sort().reverse(), [suivis]);

  // Les filtres portent sur toute la page : indicateurs, apprenants et questions.
  const visibles = useMemo(() => {
    const mot = recherche.trim().toLowerCase();
    return suivis.filter((s) =>
      (!formation || s.formation === formation)
      && (!annee || anneeDe(s) === annee)
      && (!mot || `${s.nom} ${s.email ?? ''}`.toLowerCase().includes(mot)));
  }, [suivis, formation, annee, recherche]);

  const { es, chaud, froid } = useMemo(() => {
    const volets = visibles.flatMap((s) => [s.chaud, s.froid]);
    const e = volets.map((v) => v.evaluation).filter((x): x is Evaluation => !!x);
    const l = volets.map((v) => v.lien).filter((x): x is EvaluationLien => !!x);
    return { es: e, chaud: indicateurs('chaud', e, l), froid: indicateurs('froid', e, l) };
  }, [visibles]);

  if (evals.loading || liens.loading) {
    return <div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>;
  }

  const erreur = evals.error ?? liens.error;
  const retour = (i: typeof chaud) =>
    `${i.reponses} réponse(s)${i.tauxReponse != null ? ` · ${i.tauxReponse} % des ${i.envoyes} envoyés` : ' · aucun envoi'}`;

  return (
    <div>
      <PageHeader
        title="Synthèse des évaluations"
        subtitle="Réponses à chaud et à froid de tous les apprenants — Qualiopi indicateurs 11 et 30"
        actions={<Link to="/evaluations" className="btn-secondary"><ArrowLeft className="h-4 w-4" /> Liens et envois</Link>}
      />

      {erreur && <div className="mb-4 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">Lecture incomplète : {erreur}</div>}

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <input className="input" type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)}
          placeholder="Rechercher un apprenant…" aria-label="Rechercher un apprenant" />
        <select className="input" value={formation} onChange={(e) => setFormation(e.target.value)} aria-label="Formation">
          <option value="">Toutes les formations</option>
          {formations.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <select className="input" value={annee} onChange={(e) => setAnnee(e.target.value)} aria-label="Année">
          <option value="">Toutes les années</option>
          {annees.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Satisfaction à chaud" icon={<Star className="h-5 w-5" />}
          value={chaud.note != null ? `${fr(chaud.note)} / 5` : '—'} hint={retour(chaud)} />
        <StatCard label="Retour à froid" icon={<MessageSquareHeart className="h-5 w-5" />}
          value={froid.note != null ? `${fr(froid.note)} / 5` : '—'} hint={retour(froid)} />
        <StatCard label="Recommandation (NPS)" icon={<Users className="h-5 w-5" />}
          value={chaud.nps != null ? signe(chaud.nps) : '—'}
          hint={`À chaud · à froid : ${froid.nps != null ? signe(froid.nps) : '—'}`} />
        <StatCard label="Progression ressentie" icon={<TrendingUp className="h-5 w-5" />}
          value={chaud.progression != null ? `${signe(chaud.progression)} pt` : '—'} hint="Niveau après − avant, sur 5" />
      </div>

      <div className="mb-5 flex flex-wrap gap-2 border-b border-line">
        {([
          ['apprenants', `Par apprenant (${visibles.length})`],
          ['chaud', `Questions à chaud (${chaud.reponses})`],
          ['froid', `Questions à froid (${froid.reponses})`],
        ] as [Onglet, string][]).map(([cle, label]) => (
          <button key={cle} onClick={() => setOnglet(cle)} aria-pressed={onglet === cle}
            className={cn('-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors',
              onglet === cle ? 'border-brand-500 text-brand-700 dark:text-brand-400' : 'border-transparent text-muted hover:text-fg')}>
            {label}
          </button>
        ))}
      </div>

      {onglet === 'apprenants' ? (
        visibles.length === 0 ? (
          <EmptyState title="Aucun apprenant" message="Aucun questionnaire ne correspond à ces filtres." />
        ) : (
          <Table
            head={
              <tr>
                <th className="px-4 py-3">Apprenant</th>
                <th className="px-4 py-3">Formation</th>
                <th className="px-4 py-3">À chaud</th>
                <th className="px-4 py-3">À froid</th>
                <th className="px-4 py-3" />
              </tr>
            }
          >
            {visibles.map((s) => {
              const detail = ouvert === s.cle;
              const aDetail = !!(s.chaud.evaluation || s.froid.evaluation);
              return (
                <Fragment key={s.cle}>
                  <tr className="align-top hover:bg-surface-2/50">
                    <td className="px-4 py-3">
                      {s.contactId
                        ? <Link to={`/contacts?id=${s.contactId}`} className="font-medium text-fg hover:underline">{s.nom || 'Sans nom'}</Link>
                        : <p className="font-medium text-fg">{s.nom || 'Sans nom'}</p>}
                      {s.email && <p className="text-xs text-muted">{s.email}</p>}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {s.formation || '—'}
                      {s.dateFin && <p className="text-xs">fin le {formatDate(s.dateFin)}</p>}
                    </td>
                    <td className="px-4 py-3"><EtatVolet volet={s.chaud} /></td>
                    <td className="px-4 py-3"><EtatVolet volet={s.froid} /></td>
                    <td className="px-4 py-3 text-right">
                      {aDetail && (
                        <button className="btn-secondary whitespace-nowrap" aria-expanded={detail}
                          onClick={() => setOuvert(detail ? null : s.cle)}>
                          Détail <ChevronDown className={cn('h-4 w-4 transition-transform', detail && 'rotate-180')} />
                        </button>
                      )}
                    </td>
                  </tr>
                  {detail && (
                    <tr>
                      <td colSpan={5} className="bg-surface-2/40 px-4 py-5">
                        <div className="grid gap-6 lg:grid-cols-2">
                          <DetailVolet type="chaud" volet={s.chaud} />
                          <DetailVolet type="froid" volet={s.froid} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </Table>
        )
      ) : (
        <ParQuestion type={onglet} evals={es} />
      )}
    </div>
  );
}

/** Où en est un questionnaire : sa note s'il est rempli, sinon son envoi. */
function EtatVolet({ volet: { evaluation: e, lien: l } }: { volet: Volet }) {
  if (e) {
    const note = e.note_globale != null ? Number(e.note_globale) : null;
    return (
      <div>
        <Badge tone={note != null ? noteTone(note) : 'neutral'}>{note != null ? `${fr(note)} / 5` : 'Répondu'}</Badge>
        <p className="mt-1 text-xs text-muted">
          {e.nps != null && `Reco. ${e.nps}/10 · `}{formatDate(e.completed_at)}
        </p>
      </div>
    );
  }
  if (!l) return <span className="text-xs text-muted">Non programmé</span>;
  if (l.sent_at || l.statut === 'envoye' || l.statut === 'relance') {
    return (
      <div>
        <Badge tone="info">Sans réponse</Badge>
        {l.sent_at && <p className="mt-1 text-xs text-muted">envoyé le {formatDate(l.sent_at)}</p>}
      </div>
    );
  }
  return (
    <div>
      <Badge tone="neutral">À envoyer</Badge>
      {l.envoi_prevu_le && <p className="mt-1 text-xs text-muted">prévu le {formatDate(l.envoi_prevu_le)}</p>}
    </div>
  );
}

/** Toutes les réponses d'un apprenant à un questionnaire. */
function DetailVolet({ type, volet }: { type: EvaluationType; volet: Volet }) {
  const e = volet.evaluation;
  const r = e ? reponsesDe(e) : null;
  const progression = r ? noter(type, r).progression : null;
  return (
    <section>
      <h3 className="mb-3 font-semibold text-fg">{TYPE_LABELS[type]}</h3>
      {!e || !r ? <EtatVolet volet={volet} /> : (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            {e.note_globale != null && `${fr(Number(e.note_globale))} / 5, ${appreciation(Number(e.note_globale)).toLowerCase()}`}
            {progression != null && ` · progression ${signe(progression)} pt`}
            {e.origine === 'formateur' && " · saisie par l'organisme"}
          </p>
          {SECTIONS[type].map((s) => (
            <div key={s.id}>
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{s.titre}</h4>
              <dl className="divide-y divide-line border-y border-line text-sm">
                {s.questions.map((q) => {
                  const v = r.valeurs[q.id];
                  const texte = Array.isArray(v) ? v.join(', ') : String(v ?? '').trim();
                  const court = q.type === 'scale' || q.type === 'nps';
                  return (
                    <div key={q.id} className={cn('py-2', court && 'flex items-baseline justify-between gap-4')}>
                      <dt className="text-muted">{q.q}</dt>
                      <dd className={cn('text-fg', court ? 'shrink-0 font-medium tabular-nums' : 'mt-0.5 whitespace-pre-wrap break-words')}>
                        {!texte ? '—' : q.type === 'scale' ? `${texte} / 5` : q.type === 'nps' ? `${texte} / 10` : texte}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Dépouillement de toutes les réponses reçues, question par question. */
function ParQuestion({ type, evals }: { type: EvaluationType; evals: Evaluation[] }) {
  const sections = useMemo(() => depouiller(type, evals), [type, evals]);
  if (!evals.some((e) => e.type === type)) {
    return (
      <EmptyState title={type === 'chaud' ? 'Aucune réponse à chaud' : 'Aucune réponse à froid'}
        message={type === 'froid'
          ? "Le questionnaire à froid part 30 jours après la fin de la formation. Les réponses s'afficheront ici."
          : "Les réponses s'afficheront ici dès la première évaluation remplie."} />
    );
  }
  return (
    <div className="space-y-5">
      {sections.map(({ section, questions }) => (
        <Card key={section.id}>
          <h2 className="mb-2 font-semibold text-fg">{section.titre}</h2>
          <div className="divide-y divide-line">
            {questions.map((d) => <LigneQuestion key={d.question.id} d={d} />)}
          </div>
        </Card>
      ))}
    </div>
  );
}

function LigneQuestion({ d }: { d: Depouillement }) {
  const { question: q, total } = d;
  const max = Math.max(1, ...d.repartition.map((r) => r.n));

  if (q.type === 'textarea') {
    return (
      <div className="py-4">
        <p className="text-sm font-medium text-fg">{q.q} <span className="font-normal text-muted">({total})</span></p>
        {total === 0 ? <p className="mt-1 text-sm text-muted">Aucune réponse.</p> : (
          <ul className="mt-2 space-y-2">
            {d.verbatims.map((v) => (
              <li key={v.evalId} className="bg-surface-2/60 px-3 py-2 text-sm">
                <p className="whitespace-pre-wrap break-words text-fg">{v.texte}</p>
                <p className="mt-1 text-xs text-muted">{v.nom}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const echelle = q.type === 'scale' || q.type === 'nps';
  return (
    <div className={cn('grid gap-3 py-4', echelle && 'lg:grid-cols-[minmax(0,1fr)_4.5rem_minmax(0,1fr)] lg:items-center xl:grid-cols-[minmax(0,1fr)_5rem_minmax(0,26rem)]')}>
      <div>
        <p className="text-sm font-medium text-fg">{q.q}</p>
        <p className="text-xs text-muted">
          {total} réponse(s){q.type === 'check' && ' · plusieurs choix possibles'}
          {q.type === 'scale' && q.low && ` · 1 = ${q.low.toLowerCase()}, 5 = ${q.high?.toLowerCase()}`}
        </p>
      </div>
      {echelle ? (
        <>
          <p className="font-semibold tabular-nums text-fg">
            {d.moyenne != null ? `${fr(d.moyenne)} / ${q.type === 'scale' ? 5 : 10}` : '—'}
          </p>
          {/* Nombre de réponses par note ; la teinte suit l'effectif. */}
          <ul className="flex gap-0.5">
            {d.repartition.map((r) => (
              <li key={r.label} className="relative min-w-0 flex-1 text-center" title={`Note ${r.label} : ${r.n} réponse(s)`}>
                <span className="relative block bg-surface-2 py-1.5 text-sm tabular-nums">
                  <span aria-hidden className="absolute inset-0 bg-brand-500" style={{ opacity: r.n ? 0.15 + 0.4 * (r.n / max) : 0 }} />
                  <span className={cn('relative', r.n ? 'font-medium text-fg' : 'text-muted')}>{r.n}</span>
                </span>
                <span className="text-xs text-muted"><span className="sr-only">réponse(s) pour la note </span>{r.label}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <ul className="space-y-2">
          {d.repartition.map((r) => (
            <li key={r.label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem] items-center gap-3 text-sm">
              <span className="text-fg">{r.label}</span>
              <span className="h-2.5 bg-surface-2" aria-hidden>
                <span className="block h-full bg-brand-600" style={{ width: `${total ? (r.n / total) * 100 : 0}%` }} />
              </span>
              <span className="tabular-nums text-muted">{r.n}{total > 0 && ` · ${Math.round((r.n / total) * 100)} %`}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
