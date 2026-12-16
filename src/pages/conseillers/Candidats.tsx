import { useMemo, useState } from 'react';
import {
  ClipboardCheck, BadgeCheck, XCircle, Save, Phone, Mail, MapPin, Clock, AlertTriangle, Copy, ExternalLink, Search,
} from 'lucide-react';
import { useCollection } from '@/hooks/useCollection';
import { supabase } from '@/lib/supabase';
import { Card, Spinner, Badge, Button, Field, EmptyState, type Tone } from '@/components/ui';
import { CANDIDAT_STATUT_LABELS } from '@/lib/constants';
import { fullName, initials, formatDate } from '@/lib/utils';
import type { Candidat, CandidatStatut, OffreRecrutement } from '@/lib/database.types';
import { estValide } from './statutCandidat';

/**
 * Section « Candidats » de la page Conseillers : les personnes qui postulent, à part
 * des conseillers commerciaux en poste. Le résultat du test « Commercial indépendant –
 * Agents IA » (/recrutement/ et /affiliation/test) arrive dans metadata.test_commercial (fonction recrutement-test).
 * Un candidat est « validé » quand son statut est Retenu ou Onboarding.
 */

type Rapport = {
  global: number; verdict: string; cls: 'good' | 'warn' | 'bad'; ko: string[];
  parts: { sjt: number; calc: number; prof: number };
  competences: { libelle: string; pct: number }[];
  a_creuser: { libelle: string; question: string }[];
  situations: { competence: string; question: string; reponse: string; attendu: string; points: number }[];
  calculs: { question: string; reponse: string; attendu: string; ok: boolean }[];
  profil_declare: { question: string; reponse: string; points: number }[];
  ecrites: { question: string; reponse: string }[];
  duree_ms: number; passe_le: string; code: string; linkedin?: string | null;
};

const rapportDe = (c: Candidat): Rapport | null => {
  const r = (c.metadata as unknown as Record<string, unknown> | null)?.test_commercial;
  return r && typeof r === 'object' ? (r as Rapport) : null;
};


const statutTone = (s: CandidatStatut): Tone =>
  s === 'refuse' ? 'danger' : estValide(s) ? 'success' : s === 'entretien' ? 'info' : s === 'preselection' ? 'brand' : 'neutral';
const verdictTone = (cls: Rapport['cls']): Tone => (cls === 'good' ? 'success' : cls === 'warn' ? 'warning' : 'danger');

const duree = (ms: number) => {
  if (!ms) return 'inconnue';
  const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60;
  return `${m} min ${String(s).padStart(2, '0')} s`;
};

type Filtre = 'tous' | 'a_traiter' | 'valides' | 'refuses';
const FILTRES: { cle: Filtre; label: string; garde: (c: Candidat) => boolean }[] = [
  { cle: 'tous', label: 'Tous', garde: () => true },
  { cle: 'a_traiter', label: 'À traiter', garde: (c) => !estValide(c.statut) && c.statut !== 'refuse' },
  { cle: 'valides', label: 'Validés', garde: (c) => estValide(c.statut) },
  { cle: 'refuses', label: 'Refusés', garde: (c) => c.statut === 'refuse' },
];

export default function Candidats({ initialId }: { initialId?: string | null }) {
  const candidats = useCollection<Candidat>('candidats', { orderBy: { column: 'created_at', ascending: false } });
  const offres = useCollection<OffreRecrutement>('offres_recrutement');
  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [offreChoisie, setOffre] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState<string | null>(initialId ?? null);

  // Par défaut : l'offre du test commercial, si des candidats l'ont passé.
  const offre = offreChoisie ?? candidats.data.find((c) => rapportDe(c) && c.offre_id)?.offre_id ?? '';

  const liste = useMemo(() => {
    const garde = FILTRES.find((f) => f.cle === filtre)!.garde;
    const t = q.trim().toLowerCase();
    return candidats.data
      .filter((c) => (!offre || c.offre_id === offre) && garde(c))
      .filter((c) => !t || `${c.prenom ?? ''} ${c.nom} ${c.email ?? ''} ${c.ville ?? ''}`.toLowerCase().includes(t))
      .sort((a, b) => (rapportDe(b)?.global ?? -1) - (rapportDe(a)?.global ?? -1) || b.created_at.localeCompare(a.created_at));
  }, [candidats.data, filtre, offre, q]);

  const selected = candidats.data.find((c) => c.id === selId) ?? liste[0] ?? null;

  if (candidats.loading) return <div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>;

  const offresUtilisees = offres.data.filter((o) => candidats.data.some((c) => c.offre_id === o.id));

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
          <input className="input !w-56 !pl-9" placeholder="Rechercher un candidat" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input !w-auto" value={offre} onChange={(e) => setOffre(e.target.value)} aria-label="Offre">
          <option value="">Toutes les offres</option>
          {offresUtilisees.map((o) => <option key={o.id} value={o.id}>{o.titre}</option>)}
        </select>
        <div className="flex gap-1">
          {FILTRES.map((f) => {
            const n = candidats.data.filter((c) => (!offre || c.offre_id === offre) && f.garde(c)).length;
            return (
              <button key={f.cle} type="button" onClick={() => setFiltre(f.cle)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${filtre === f.cle ? 'bg-brand-500/10 text-brand-600 dark:text-brand-400' : 'text-muted hover:bg-surface-2 hover:text-fg'}`}>
                {f.label} <span className="text-xs opacity-70">{n}</span>
              </button>
            );
          })}
        </div>
        <a href="/recrutement/" target="_blank" rel="noopener" className="btn-secondary ml-auto inline-flex items-center gap-2">
          <ExternalLink className="h-4 w-4" /> Page du test
        </a>
      </div>

      {liste.length === 0 ? (
        <EmptyState title="Aucun candidat" message="Les candidats qui passent le test sur aissociate.re/recrutement ou aissociate.re/affiliation/test apparaissent ici automatiquement." />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[300px_1fr]">
          <div className="space-y-2">
            {liste.map((c) => {
              const r = rapportDe(c);
              const active = selected?.id === c.id;
              return (
                <button key={c.id} onClick={() => setSelId(c.id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${active ? 'border-brand-500 bg-brand-500/5' : 'border-line bg-surface hover:bg-surface-2'}`}>
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-500/15 text-xs font-semibold text-brand-600 dark:text-brand-400">{initials(c.nom, c.prenom)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-fg">{fullName(c.prenom, c.nom)}</p>
                      <p className="truncate text-xs text-muted">{r ? `${r.global}/100 · ${r.verdict}` : 'Pas de test passé'}</p>
                    </div>
                    <Badge tone={statutTone(c.statut)}>{estValide(c.statut) ? 'Validé' : CANDIDAT_STATUT_LABELS[c.statut]}</Badge>
                  </div>
                </button>
              );
            })}
          </div>
          {selected && <FicheCandidat key={selected.id} c={selected} onSaved={() => void candidats.refresh()} />}
        </div>
      )}
    </div>
  );
}

function FicheCandidat({ c, onSaved }: { c: Candidat; onSaved: () => void }) {
  const r = rapportDe(c);
  const [statut, setStatut] = useState<CandidatStatut>(c.statut);
  const [avis, setAvis] = useState(c.avis ?? '');
  const [saving, setSaving] = useState(false);
  const [copie, setCopie] = useState(false);

  const enregistrer = async (s: CandidatStatut = statut) => {
    setSaving(true);
    const { error } = await supabase.from('candidats').update({ statut: s, avis: avis.trim() || null }).eq('id', c.id);
    setSaving(false);
    if (error) { alert(error.message); return; }
    setStatut(s);
    onSaved();
  };

  const copier = async () => {
    if (!r?.code) return;
    try { await navigator.clipboard.writeText(r.code); setCopie(true); setTimeout(() => setCopie(false), 2000); } catch { /* presse-papiers refusé */ }
  };

  const valide = estValide(c.statut);

  return (
    <div className="space-y-6">
      {/* En-tête : identité, validation et statut */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-500/15 text-sm font-semibold text-brand-600 dark:text-brand-400">{initials(c.nom, c.prenom)}</span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-fg">{fullName(c.prenom, c.nom)}</h2>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {c.email && <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 hover:text-fg"><Mail className="h-3.5 w-3.5" />{c.email}</a>}
            {c.telephone && <a href={`tel:${c.telephone}`} className="inline-flex items-center gap-1 hover:text-fg"><Phone className="h-3.5 w-3.5" />{c.telephone}</a>}
            {c.ville && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{c.ville}</span>}
            {r?.linkedin && <span className="truncate">LinkedIn : {r.linkedin}</span>}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {valide
            ? <Badge tone="success"><BadgeCheck className="mr-1 inline h-3.5 w-3.5" />Candidat validé</Badge>
            : c.statut === 'refuse'
              ? <Badge tone="danger">Candidat refusé</Badge>
              : <Badge tone="warning">Pas encore validé</Badge>}
          <Badge tone={statutTone(c.statut)}>{CANDIDAT_STATUT_LABELS[c.statut]}</Badge>
        </div>
      </div>

      <Card>
        <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-fg"><ClipboardCheck className="h-4 w-4 text-brand-500" /> Décision</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[220px_1fr]">
          <Field label="Statut">
            <select className="input" value={statut} onChange={(e) => setStatut(e.target.value as CandidatStatut)}>
              {(Object.keys(CANDIDAT_STATUT_LABELS) as CandidatStatut[]).map((s) => <option key={s} value={s}>{CANDIDAT_STATUT_LABELS[s]}</option>)}
            </select>
          </Field>
          <Field label="Avis" hint="Impressions d'entretien, points de vigilance (visible par la direction)">
            <textarea className="input" rows={2} value={avis} onChange={(e) => setAvis(e.target.value)} />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => enregistrer()} disabled={saving}><Save className="h-4 w-4" /> {saving ? 'Enregistrement…' : 'Enregistrer'}</Button>
          {!valide && <Button variant="secondary" onClick={() => enregistrer('retenu')} disabled={saving}><BadgeCheck className="h-4 w-4" /> Valider le candidat</Button>}
          {c.statut !== 'refuse' && <Button variant="ghost" onClick={() => enregistrer('refuse')} disabled={saving}><XCircle className="h-4 w-4" /> Refuser</Button>}
        </div>
        <p className="mt-2 text-xs text-muted">Candidature reçue le {formatDate(c.created_at)}. « Valider » passe le statut à Retenu ; Onboarding compte aussi comme validé.</p>
      </Card>

      {!r ? (
        <Card><p className="py-6 text-center text-sm text-muted">Ce candidat n'a pas passé le test commercial.{c.notes ? ' Ses informations de candidature figurent ci-dessous.' : ''}</p>
          {c.notes && <p className="whitespace-pre-wrap text-sm text-fg">{c.notes}</p>}
        </Card>
      ) : (
        <ResultatsTest r={r} copie={copie} onCopier={copier} />
      )}
    </div>
  );
}

function ResultatsTest({ r, copie, onCopier }: { r: Rapport; copie: boolean; onCopier: () => void }) {
  const rapide = r.duree_ms > 0 && r.duree_ms < 8 * 60000;
  return (
    <div className="space-y-6">
      <Card>
        <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-fg"><ClipboardCheck className="h-4 w-4 text-brand-500" /> Résultats du test commercial</p>
        <div className="flex flex-wrap items-center gap-6">
          <p className="text-5xl font-bold text-fg">{r.global}<span className="text-lg font-medium text-muted"> / 100</span></p>
          <div className="space-y-1.5">
            <Badge tone={verdictTone(r.cls)}>{r.verdict}</Badge>
            <p className="text-sm text-muted">Situations {r.parts.sjt}/55 · Calculs {r.parts.calc}/15 · Profil {r.parts.prof}/30</p>
            <p className="flex items-center gap-1 text-xs text-muted">
              <Clock className="h-3.5 w-3.5" /> Passé le {formatDate(r.passe_le)} en {duree(r.duree_ms)}
              {rapide && <Badge tone="warning" className="ml-1">très rapide</Badge>}
            </p>
          </div>
        </div>
        {r.ko.length > 0 && (
          <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm">
            <p className="flex items-center gap-1.5 font-medium text-red-600 dark:text-red-400"><AlertTriangle className="h-4 w-4" /> Critères bloquants</p>
            <ul className="mt-1 list-disc pl-5 text-fg">{r.ko.map((k) => <li key={k}>{k}</li>)}</ul>
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <p className="mb-3 text-sm font-semibold text-fg">Compétences</p>
          <div className="space-y-2">
            {r.competences.map((k) => (
              <div key={k.libelle} className="grid grid-cols-[minmax(0,1.5fr)_minmax(60px,1fr)_40px] items-center gap-3 text-sm">
                <span className="text-fg">{k.libelle}</span>
                <span className="h-2 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${k.pct} %`}>
                  <span className={`block h-full ${k.pct >= 70 ? 'bg-emerald-500' : k.pct >= 50 ? 'bg-amber-500' : 'bg-red-500'}`} style={{ width: `${k.pct}%` }} />
                </span>
                <span className="text-right tabular-nums text-muted">{k.pct}%</span>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <p className="mb-3 text-sm font-semibold text-fg">À creuser en entretien</p>
          <ul className="space-y-2 text-sm">
            {r.a_creuser.map((a) => <li key={a.libelle}><b className="text-fg">{a.libelle}</b> <span className="text-muted">: {a.question}</span></li>)}
          </ul>
        </Card>
      </div>

      <Card>
        <p className="mb-3 text-sm font-semibold text-fg">Réponses écrites</p>
        <div className="space-y-4">
          {r.ecrites.map((e) => (
            <div key={e.question}>
              <p className="text-sm font-medium text-fg">{e.question}</p>
              <p className="mt-1 whitespace-pre-wrap rounded-lg bg-surface-2 p-3 text-sm text-fg">{e.reponse || '—'}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <p className="mb-3 text-sm font-semibold text-fg">Mises en situation</p>
        <div className="divide-y divide-line">
          {r.situations.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_48px] gap-3 py-2.5 text-sm">
              <div>
                <p className="text-xs uppercase tracking-wide text-muted">{s.competence}</p>
                <p className="text-fg">{s.question}</p>
                <p className="mt-1 text-muted">Réponse : <span className="text-fg">{s.reponse || '—'}</span></p>
                {s.points < 3 && <p className="text-xs text-muted">Attendu : {s.attendu}</p>}
              </div>
              <span className={`text-right font-semibold tabular-nums ${s.points === 3 ? 'text-emerald-600' : s.points === 0 ? 'text-red-600' : 'text-amber-600'}`}>{s.points}/3</span>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <p className="mb-3 text-sm font-semibold text-fg">Calculs</p>
          <div className="divide-y divide-line text-sm">
            {r.calculs.map((x, i) => (
              <div key={i} className="py-2">
                <p className="text-fg">{x.question}</p>
                <p className="text-muted">Réponse : <span className={x.ok ? 'text-emerald-600' : 'text-red-600'}>{x.reponse || '—'} {x.ok ? '✓' : '✗'}</span> · attendu {x.attendu}</p>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <p className="mb-3 text-sm font-semibold text-fg">Profil déclaré</p>
          <div className="divide-y divide-line text-sm">
            {r.profil_declare.map((p, i) => (
              <div key={i} className="flex justify-between gap-3 py-2">
                <div><p className="text-muted">{p.question}</p><p className="text-fg">{p.reponse || '—'}</p></div>
                <span className="shrink-0 tabular-nums text-muted">{p.points} pt</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Le test de /affiliation/test n'a pas de code dossier. */}
      {r.code && <Card>
        <p className="mb-2 text-sm font-semibold text-fg">Code dossier</p>
        <p className="mb-3 text-xs text-muted">Le score est calculé par la page du test. Pour le revérifier, collez ce code dans l'espace recruteur.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={onCopier}><Copy className="h-4 w-4" /> {copie ? 'Code copié' : 'Copier le code'}</Button>
          <a href="/recrutement/#recruteur" target="_blank" rel="noopener" className="btn-secondary inline-flex items-center gap-2"><ExternalLink className="h-4 w-4" /> Espace recruteur</a>
        </div>
      </Card>}
    </div>
  );
}
