import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, FolderInput, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { Badge, Button, EmptyState, Field, Modal } from '@/components/ui';
import { formatDate } from '@/lib/utils';
import { appelAudit, envoyerFichiers, messageDe, taille, type PieceCrm, type Preuve, type Suivi } from '@/lib/audit';
import { doutes, motifIrrecevable, type Lecture } from '../../../supabase/functions/_shared/audit/regles';
import type { LigneGrille } from '../../../supabase/functions/_shared/qualiopi_referentiel';
import { ZoneDepot } from './ZoneDepot';

const aujourdhui = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Indian/Reunion' });
type Agir = (action: string, corps?: Record<string, unknown>) => Promise<boolean>;

function ChoixIndicateur({ grille, valeur, onChange, vide, label, exclus = [] }: {
  grille: LigneGrille[]; valeur: string; onChange: (v: string) => void; vide: string; label: string; exclus?: number[];
}) {
  return (
    <select className="input" aria-label={label} value={valeur} onChange={(e) => onChange(e.target.value)}>
      <option value="">{vide}</option>
      {grille.filter((l) => l.applicable && !exclus.includes(l.indicateur.numero)).map((l) => <option key={l.indicateur.numero} value={l.indicateur.numero}>{l.indicateur.numero}. {l.indicateur.intitule}</option>)}
    </select>
  );
}

function EtatPiece({ p }: { p: Preuve }) {
  if (p.lecture_etat === 'en_attente' || p.lecture_etat === 'en_cours') return <Badge tone="info"><Loader2 className="h-3 w-3 animate-spin" /> Lecture en cours</Badge>;
  if (p.lecture_etat === 'erreur') return <Badge tone="danger">Non lue</Badge>;
  const l = p.lecture as Lecture, refus = motifIrrecevable(l, aujourdhui(), p.a_remplacer), points = doutes(l, aujourdhui());
  if (refus) return <Badge tone="danger">Non recevable : {refus}</Badge>;
  return points.length ? <Badge tone="warning">À vérifier : {points.join(', ')}</Badge> : <Badge tone="success">Lue</Badge>;
}

function Piece({ p, grille, qui, fige, agir, ouvrir }: { p: Preuve; grille: LigneGrille[]; qui: string; fige: boolean; agir: Agir; ouvrir: (id: string) => void }) {
  const [motif, setMotif] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const faire: Agir = async (a, c) => { setEnvoi(true); const ok = await agir(a, { preuveId: p.id, ...c }); setEnvoi(false); return ok; };
  const applicables = grille.filter((l) => l.applicable).map((l) => l.indicateur.numero);
  const suggestions = (p.lecture.indicateurs ?? []).filter((n) => applicables.includes(n) && !p.indicateurs.includes(n));
  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" onClick={() => ouvrir(p.id)} className="flex items-start gap-1.5 text-left text-sm font-medium text-fg hover:underline"><span className="break-all">{p.nom}</span> <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" /></button>
          <p className="text-xs text-muted">{[p.lecture.nature, p.lecture.date_document && `daté du ${formatDate(p.lecture.date_document)}`, taille(p.taille), `${qui}, le ${formatDate(p.created_at)}`].filter(Boolean).join(' · ')}</p>
        </div>
        <EtatPiece p={p} />
      </div>
      {p.lecture.resume && <p className="text-sm text-muted">{p.lecture.resume}</p>}
      {p.lecture_erreur && <p className="text-sm text-red-600 dark:text-red-400">{p.lecture_erreur}</p>}
      {p.lecture.donnees_sante && <p className="text-sm text-amber-600 dark:text-amber-400">Cette pièce semble contenir des données de santé. Remplacez-la par une version masquée si elles ne sont pas utiles.</p>}
      {p.a_remplacer && <p className="text-sm text-amber-600 dark:text-amber-400">À remplacer : {p.a_remplacer}</p>}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {p.indicateurs.map((n) => (
          <Badge key={n} tone={applicables.includes(n) ? 'brand' : 'neutral'}>Indicateur {n}
            {!fige && <button type="button" disabled={envoi} aria-label={`Retirer l'indicateur ${n}`} onClick={() => void faire('modifier_preuve', { indicateurs: p.indicateurs.filter((x) => x !== n) })} className="ml-0.5 font-bold">×</button>}
          </Badge>
        ))}
        {!p.indicateurs.length && p.lecture_etat === 'lue' && <span className="text-amber-600 dark:text-amber-400">Aucun indicateur : cette pièce ne sera pas évaluée</span>}
        {!fige && suggestions.map((n) => (
          <button key={n} type="button" disabled={envoi} onClick={() => void faire('modifier_preuve', { indicateurs: [...p.indicateurs, n] })} className="border border-dashed border-line px-2 py-0.5 text-muted hover:text-fg">Ajouter l'indicateur {n}</button>
        ))}
      </div>
      {!fige && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-72"><ChoixIndicateur grille={grille} valeur="" vide="Rattacher à un indicateur" label={`Rattacher ${p.nom} à un indicateur`} exclus={p.indicateurs} onChange={(v) => v && void faire('modifier_preuve', { indicateurs: [...p.indicateurs, Number(v)] })} /></div>
          {p.lecture_etat === 'erreur' && <Button variant="secondary" disabled={envoi} onClick={() => void faire('relire_preuve')}><RefreshCw className="h-4 w-4" /> Relire</Button>}
          {p.origine === 'client' && (p.a_remplacer
            ? <Button variant="ghost" disabled={envoi} onClick={() => void faire('modifier_preuve', { a_remplacer: '' })}>Ne plus demander de remplacement</Button>
            : <Button variant="ghost" disabled={envoi} onClick={() => setMotif('')}>Demander un remplacement</Button>)}
          <Button variant="ghost" disabled={envoi} aria-label={`Supprimer ${p.nom}`} onClick={() => { if (confirm(`Supprimer définitivement « ${p.nom} » de cet audit ?`)) void faire('supprimer_preuve'); }}><Trash2 className="h-4 w-4" /> Supprimer</Button>
        </div>
      )}
      {motif !== null && (
        <Modal open onClose={() => setMotif(null)} title="Demander un remplacement" footer={<><Button variant="secondary" onClick={() => setMotif(null)}>Annuler</Button><Button disabled={envoi || !motif.trim()} onClick={() => void faire('modifier_preuve', { a_remplacer: motif }).then((ok) => ok && setMotif(null))}>Enregistrer</Button></>}>
          <Field label="Ce que le client doit corriger" hint="Il verra ce texte dans son dépôt. Aucun e-mail n'est envoyé."><textarea className="input min-h-[80px]" aria-label="Ce que le client doit corriger" value={motif} onChange={(e) => setMotif(e.target.value)} /></Field>
        </Modal>
      )}
    </li>
  );
}

function PiecesCrm({ auditId, dejaLa, onClose, onAjoute }: { auditId: string; dejaLa: (string | null)[]; onClose: () => void; onAjoute: () => Promise<void> }) {
  const [liste, setListe] = useState<PieceCrm[] | null>(null);
  const [choix, setChoix] = useState<string[]>([]);
  const [filtre, setFiltre] = useState('');
  const [erreurs, setErreurs] = useState<string[]>([]);
  const [avance, setAvance] = useState<string | null>(null);
  useEffect(() => {
    appelAudit<{ pieces: PieceCrm[] }>('pieces_crm', { auditId }).then((r) => setListe(r.pieces), (e) => { setErreurs([messageDe(e)]); setListe([]); });
  }, [auditId]);
  const ajouter = async () => {
    const refus: string[] = [], restants: string[] = [];
    for (const [i, cle] of choix.entries()) {
      setAvance(`Ajout ${i + 1} sur ${choix.length}`);
      try { await appelAudit('rattacher', { auditId, cle }); } catch (e) { refus.push(messageDe(e)); restants.push(cle); }
    }
    setAvance(null); setErreurs(refus); setChoix(restants);
    await onAjoute();
    if (!refus.length) onClose();
  };
  const visibles = (liste ?? []).filter((p) => !dejaLa.includes(p.cle) && `${p.nom} ${p.origine}`.toLowerCase().includes(filtre.trim().toLowerCase()));
  return (
    <Modal open wide onClose={onClose} title="Pièces déjà dans le CRM" footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={!choix.length || avance !== null} onClick={() => void ajouter()}>{avance ?? `Ajouter à l'audit${choix.length ? ` (${choix.length})` : ''}`}</Button></>}>
      <input className="input mb-3" aria-label="Rechercher une pièce" placeholder="Rechercher une pièce" value={filtre} onChange={(e) => setFiltre(e.target.value)} />
      {erreurs.map((e) => <p key={e} role="alert" className="mb-2 text-sm text-red-600 dark:text-red-400">{e}</p>)}
      {!liste ? <p className="text-sm text-muted">Chargement…</p> : !visibles.length ? <p className="text-sm text-muted">Aucune pièce à ajouter.</p> : (
        <ul className="divide-y divide-line">{visibles.map((p) => (
          <li key={p.cle}><label className="flex cursor-pointer items-start gap-3 py-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-500" checked={choix.includes(p.cle)} onChange={(e) => setChoix((c) => (e.target.checked ? [...c, p.cle] : c.filter((x) => x !== p.cle)))} />
            <span className="min-w-0"><span className="block break-words text-fg">{p.nom}</span><span className="block text-xs text-muted">{p.origine}{p.indicateurs.length > 0 && ` · indicateur ${p.indicateurs.join(', ')}`}</span></span>
          </label></li>
        ))}</ul>
      )}
    </Modal>
  );
}

export function PreuvesAudit({ auditId, suivi, grille, fige, agir, rafraichir, onErreur }: {
  auditId: string; suivi: Suivi; grille: LigneGrille[]; fige: boolean; agir: Agir; rafraichir: () => Promise<void>; onErreur: (m: string | null) => void;
}) {
  const [indicateur, setIndicateur] = useState('');
  const [avance, setAvance] = useState<string | null>(null);
  const [crm, setCrm] = useState(false);
  const accordManquant = !suivi.organisme.interne && !suivi.organisme.accord_donnees_le;

  const deposer = useCallback(async (f: File[]) => {
    onErreur(null); setAvance('Préparation');
    try {
      const refus = await envoyerFichiers(f, { fonction: 'audit-blanc', champs: { auditId, indicateurs: indicateur } }, setAvance);
      if (refus.length) onErreur(refus.join(' '));
    } catch (e) { onErreur(messageDe(e)); }
    setAvance(null);
    await rafraichir();
  }, [auditId, indicateur, onErreur, rafraichir]);

  // Fenêtre ouverte avant l'appel : après une attente, le navigateur la bloquerait.
  const ouvrir = async (preuveId: string) => {
    const w = window.open('', '_blank');
    try {
      const { url } = await appelAudit<{ url: string }>('ouvrir', { auditId, preuveId });
      if (w) { w.opener = null; w.location.href = url; } else window.location.href = url;
    } catch (e) { w?.close(); onErreur(messageDe(e)); }
  };
  const nomDepot = (p: Preuve) => (p.origine === 'crm' ? 'Repris du CRM' : p.origine === 'client' ? `Déposé par ${suivi.depots.find((d) => d.id === p.depot_id)?.nom ?? 'le client'}` : 'Ajouté par la direction');

  return (
    <div className="space-y-6">
      {!fige && (accordManquant ? (
        <p className="bg-amber-500/10 px-4 py-3 text-sm text-fg">Aucune pièce ne peut entrer avant l'accord de sous-traitance des données. Enregistrez sa date dans l'onglet « Dépôt du client ».</p>
      ) : (
        <section className="card space-y-4 p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="w-full sm:max-w-md"><Field label="Indicateur concerné"><ChoixIndicateur grille={grille} valeur={indicateur} onChange={setIndicateur} vide="Laisser l'agent le reconnaître" label="Indicateur concerné" /></Field></div>
            {suivi.organisme.interne && <Button variant="secondary" onClick={() => setCrm(true)}><FolderInput className="h-4 w-4" /> Reprendre du CRM</Button>}
          </div>
          <ZoneDepot avance={avance} onFichiers={(f) => void deposer(f)} />
          <p className="text-xs text-muted">Masquez les données inutiles des stagiaires, surtout celles de santé. Les pièces sont lues par un service d'IA externe (OpenRouter).</p>
        </section>
      ))}
      {suivi.audit.purge_faite_le ? <EmptyState title="Pièces supprimées" message={`Leur durée de conservation s'est terminée le ${formatDate(suivi.audit.purge_faite_le)}.`} />
        : !suivi.preuves.length ? <EmptyState title="Aucune pièce" message="Déposez une première pièce pour commencer." />
        : <ul className="card divide-y divide-line">{suivi.preuves.map((p) => <Piece key={p.id} p={p} grille={grille} qui={nomDepot(p)} fige={fige} agir={agir} ouvrir={(id) => void ouvrir(id)} />)}</ul>}
      {crm && <PiecesCrm auditId={auditId} dejaLa={suivi.preuves.map((p) => p.source)} onClose={() => setCrm(false)} onAjoute={rafraichir} />}
    </div>
  );
}
