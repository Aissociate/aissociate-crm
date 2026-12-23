import { useState } from 'react';
import { ChevronDown, Loader2, Play, RefreshCw } from 'lucide-react';
import { Badge, Button, Field } from '@/components/ui';
import type { Tone } from '@/components/ui';
import { cn, formatDate } from '@/lib/utils';
import { appelAudit, messageDe, type Evaluation, type Suivi } from '@/lib/audit';
import type { QualiopiCritere } from '@/lib/database.types';
import { AVIS, type Avis } from '../../../supabase/functions/_shared/audit/regles';
import { gravitesPossibles, type LigneGrille } from '../../../supabase/functions/_shared/qualiopi_referentiel';

const TONS: Record<Avis, Tone> = { conforme: 'success', mineure: 'warning', majeure: 'danger', preuve_manquante: 'danger', non_applicable: 'neutral' };
const libelle = (a: string) => AVIS.find((x) => x.id === a)?.label ?? a;
type Agir = (action: string, corps?: Record<string, unknown>) => Promise<boolean>;
type Trace = { id: number; par_agent: boolean; avis: string; motif: string | null; created_at: string; profiles: { prenom: string; nom: string } | null };
const enTravail = (e?: Evaluation) => e?.etat === 'en_attente' || e?.etat === 'en_cours';

function Liste({ titre, elements }: { titre: string; elements: string[] }) {
  if (!elements.length) return null;
  return <div><h4 className="text-xs font-semibold text-fg">{titre}</h4><ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-muted">{elements.map((x) => <li key={x}>{x}</li>)}</ul></div>;
}

function Fiche({ auditId, ligne, e, fige, agir }: { auditId: string; ligne: LigneGrille; e: Evaluation; fige: boolean; agir: Agir }) {
  const n = ligne.indicateur.numero;
  const [avis, setAvis] = useState<string>(e.avis_final ?? e.avis_agent ?? '');
  const [motif, setMotif] = useState(e.motif_final ?? '');
  const [declaration, setDeclaration] = useState(e.declaration ?? '');
  const [envoi, setEnvoi] = useState(false);
  const [histo, setHisto] = useState<Trace[] | string | null>(null);
  const faire = async (a: string, c: Record<string, unknown> = {}) => { setEnvoi(true); await agir(a, c); setEnvoi(false); };
  const voirHistorique = async () => {
    try { setHisto((await appelAudit<{ historique: Trace[] }>('historique', { auditId, indicateur: n })).historique); } catch (x) { setHisto(messageDe(x)); }
  };
  const divergent = avis !== (e.etat === 'proposee' ? e.avis_agent : null);
  return (
    <div className="space-y-4 bg-surface-2 p-4">
      <p className="text-sm text-muted"><strong className="text-fg">Exigence : </strong>{ligne.indicateur.exigence}</p>
      {e.erreur && <p role="alert" className="text-sm text-red-600 dark:text-red-400">L'évaluation a échoué. {e.erreur}</p>}
      {e.avis_agent && (
        <div className="space-y-3">
          <p className="text-sm text-fg"><strong>Avis de l'agent : {libelle(e.avis_agent).toLowerCase()}. </strong>{e.motif_agent}</p>
          {e.citations.length > 0 && (
            <div><h4 className="text-xs font-semibold text-fg">Passages cités</h4>
              <ul className="mt-1 space-y-2">{e.citations.map((c) => <li key={c.preuve_id + c.extrait} className="border-l-2 border-line pl-3 text-sm"><span className="text-fg">« {c.extrait} »</span><span className="block break-all text-xs text-muted">{c.nom}{c.page && `, page ${c.page}`}</span></li>)}</ul>
            </div>
          )}
          <Liste titre="À vérifier vous-même" elements={e.alertes} />
          <Liste titre="À fournir" elements={e.manques} />
          <Liste titre="Questions qu'un auditeur poserait" elements={e.questions} />
        </div>
      )}
      {!fige && (
        <>
          <Field label="Réponse orale de l'organisme" hint="Déclaration, sans valeur de preuve. L'agent en tient compte à la prochaine évaluation.">
            <textarea className="input" rows={2} aria-label={`Réponse orale, indicateur ${n}`} value={declaration} onChange={(x) => setDeclaration(x.target.value)} />
          </Field>
          {declaration.trim() !== (e.declaration ?? '') && <Button variant="secondary" disabled={envoi} onClick={() => void faire('declarer', { indicateur: n, texte: declaration })}>Enregistrer la réponse</Button>}
          <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-[220px_1fr]">
            <Field label="Votre avis">
              <select className="input" aria-label={`Votre avis, indicateur ${n}`} value={avis} onChange={(x) => setAvis(x.target.value)}>
                <option value="" disabled>Choisir</option>
                {AVIS.filter((a) => a.id !== 'mineure' || gravitesPossibles(n).includes('mineure')).map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </Field>
            <Field label={divergent ? 'Motif' : 'Motif (facultatif)'} hint={divergent ? "Obligatoire quand votre avis diffère de celui de l'agent" : undefined}>
              <textarea className="input" rows={2} aria-label={`Motif, indicateur ${n}`} value={motif} onChange={(x) => setMotif(x.target.value)} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={envoi || !avis} onClick={() => void faire('valider', { indicateur: n, avis, motif })}>{e.avis_final && !e.a_revoir ? 'Modifier mon avis' : 'Valider cet avis'}</Button>
            <Button variant="secondary" disabled={envoi} onClick={() => { if (!e.avis_final || confirm("Réévaluer annule votre validation. L'ancien avis reste dans l'historique.")) void faire('evaluer', { indicateurs: [n] }); }}><RefreshCw className="h-4 w-4" /> Réévaluer</Button>
          </div>
        </>
      )}
      {histo === null ? <button type="button" className="text-xs text-muted underline hover:text-fg" onClick={() => void voirHistorique()}>Voir l'historique des avis</button>
        : typeof histo === 'string' ? <p className="text-sm text-red-600">{histo}</p>
        : <ul className="space-y-1 text-xs text-muted">{histo.map((h) => <li key={h.id}><strong className="text-fg">{h.par_agent ? 'Agent' : h.profiles ? `${h.profiles.prenom} ${h.profiles.nom}` : 'Responsable'}</strong>, le {formatDate(h.created_at)} : {libelle(h.avis).toLowerCase()}. {h.motif}</li>)}</ul>}
    </div>
  );
}

function Pastille({ e }: { e?: Evaluation }) {
  if (!e) return <Badge tone="neutral">Non évalué</Badge>;
  if (enTravail(e)) return <Badge tone="info"><Loader2 className="h-3 w-3 animate-spin" /> En cours</Badge>;
  if (e.avis_final) return <Badge tone={e.a_revoir ? 'warning' : TONS[e.avis_final]}>{e.a_revoir ? 'À revoir : ' : ''}{libelle(e.avis_final)}</Badge>;
  if (e.etat === 'erreur') return <Badge tone="danger">Échec</Badge>;
  return <Badge tone="neutral">À valider : {libelle(e.avis_agent ?? '').toLowerCase()}</Badge>;
}

export function EvaluationAudit({ auditId, suivi, grille, criteres, fige, agir }: {
  auditId: string; suivi: Suivi; grille: LigneGrille[]; criteres: QualiopiCritere[]; fige: boolean; agir: Agir;
}) {
  const [ouvert, setOuvert] = useState<number | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [plafond, setPlafond] = useState(String(suivi.audit.plafond_ia));
  const { bilan: b } = suivi;
  const lignes = grille.filter((l) => l.applicable);
  const evDe = (n: number) => suivi.evaluations.find((e) => e.indicateur === n);
  const enCours = lignes.filter((l) => enTravail(evDe(l.indicateur.numero))).length;
  // Les avis validés à revoir se réévaluent un par un : relancer annule la validation.
  const aEvaluer = lignes.filter((l) => { const e = evDe(l.indicateur.numero); return !e || e.etat === 'erreur' || (e.a_revoir && !e.avis_final); }).map((l) => l.indicateur.numero);
  const faire = async (a: string, c: Record<string, unknown> = {}) => { setEnvoi(true); await agir(a, c); setEnvoi(false); };
  const lancer = () => {
    if (!suivi.audit.evaluation_commencee_le && !confirm("Lancer l'évaluation ? Le client pourra encore ajouter des pièces, mais plus en retirer.")) return;
    void faire('evaluer', { indicateurs: aEvaluer });
  };
  return (
    <div className="space-y-6">
      <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <p className="text-lg font-semibold text-fg" aria-live="polite">{enCours ? `${enCours} indicateur${enCours > 1 ? 's' : ''} en cours d'évaluation` : `${b.valides} avis validé${b.valides > 1 ? 's' : ''} sur ${b.applicables}`}</p>
          <p className="text-sm text-muted">Conformes : {b.conformes}, majeures : {b.majeures}, mineures : {b.mineures}, preuves manquantes : {b.manquantes}</p>
          {b.pret !== null && <p className={cn('mt-1 text-sm font-semibold', b.pret ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>{b.pret ? (b.mineures ? 'Prêt sous réserve des mineures à lever' : "Prêt pour l'audit") : "Pas encore prêt pour l'audit"}</p>}
        </div>
        {!fige && (
          <div className="flex flex-wrap gap-2">
            {aEvaluer.length > 0 && <Button disabled={envoi || enCours > 0} onClick={lancer}><Play className="h-4 w-4" /> {suivi.evaluations.length ? `Évaluer le reste (${aEvaluer.length})` : "Lancer l'évaluation"}</Button>}
            {b.applicables > 0 && b.valides === b.applicables && <Button disabled={envoi} onClick={() => { if (confirm(`Clôturer l'audit ? Il ne pourra plus être modifié et le dépôt du client sera fermé.${suivi.organisme.interne ? '' : ' Les pièces du client seront supprimées dans 12 mois.'}`)) void faire('cloturer'); }}>Clôturer l'audit</Button>}
          </div>
        )}
        <div className="flex w-full flex-wrap items-center gap-2 border-t border-line pt-3 text-sm text-muted">
          <span>Dépense d'IA : {Number(suivi.audit.cout_ia).toFixed(2).replace('.', ',')} $ sur</span>
          {fige ? <span>{suivi.audit.plafond_ia} $</span> : (
            <>
              <span className="w-20"><input type="number" min={0} max={100} step={1} className="input" aria-label="Plafond de dépense d'IA en dollars" value={plafond} onChange={(e) => setPlafond(e.target.value)} /></span><span>$</span>
              {plafond !== '' && Number(plafond) !== Number(suivi.audit.plafond_ia) && <Button variant="secondary" disabled={envoi} onClick={() => void faire('plafond', { montant: Number(plafond) })}>Changer le plafond</Button>}
            </>
          )}
        </div>
      </section>
      {[1, 2, 3, 4, 5, 6, 7].map((c) => {
        const du = lignes.filter((l) => l.indicateur.critere === c);
        if (!du.length) return null;
        const valides = du.filter((l) => { const e = evDe(l.indicateur.numero); return e?.avis_final && !e.a_revoir; }).length;
        const nom = criteres.find((x) => x.numero === c)?.libelle;
        return (
          <section key={c} className="card">
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3"><h3 className="text-sm font-semibold text-fg">Critère {c}{nom && ` : ${nom}`}</h3><span className="shrink-0 text-xs text-muted">{valides} sur {du.length} validés</span></div>
            <ul className="divide-y divide-line">{du.map((l) => {
              const n = l.indicateur.numero, e = evDe(n), pieces = suivi.preuves.filter((p) => p.indicateurs.includes(n)).length, detail = e && !enTravail(e);
              return (
                <li key={n}>
                  <button type="button" disabled={!detail} aria-expanded={ouvert === n} onClick={() => setOuvert(ouvert === n ? null : n)} className="flex w-full items-center gap-3 px-5 py-3 text-left">
                    <span className="w-6 shrink-0 text-sm font-semibold text-brand-600 dark:text-brand-400">{n}</span>
                    <span className="min-w-0 flex-1 text-sm text-fg">{l.indicateur.intitule}<span className="block text-xs text-muted">{pieces ? `${pieces} pièce${pieces > 1 ? 's' : ''}` : 'Aucune pièce'}</span><span className="mt-1 block sm:hidden"><Pastille e={e} /></span></span>
                    <span className="hidden shrink-0 sm:block"><Pastille e={e} /></span>
                    {detail && <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted transition', ouvert === n && 'rotate-180')} />}
                  </button>
                  {ouvert === n && e && detail && <Fiche key={`${e.etat}-${e.valide_le}-${e.motif_agent}`} auditId={auditId} ligne={l} e={e} fige={fige} agir={agir} />}
                </li>
              );
            })}</ul>
          </section>
        );
      })}
    </div>
  );
}
