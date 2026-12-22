import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Plus } from 'lucide-react';
import { useCollection } from '@/hooks/useCollection';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { formatDate } from '@/lib/utils';
import { Badge, Button, Card, EmptyState, Field, Modal, PageHeader, SearchSelect, Spinner, Table } from '@/components/ui';
import type { Tone } from '@/components/ui';
import { CadrageAudit } from '@/components/audit/CadrageAudit';
import { GrilleIndicateurs } from '@/components/audit/GrilleIndicateurs';
import type { AuditBlanc as Audit, AuditOrganisme, Entreprise, QualiopiCritere } from '@/lib/database.types';
import {
  CADRAGE_VIDE, CATEGORIES, TYPES_AUDIT, VERSION_REFERENTIEL, construireGrille, lireCadrage,
} from '../../supabase/functions/_shared/qualiopi_referentiel';

const ETATS: Record<Audit['etat'], { label: string; tone: Tone }> = {
  cadrage: { label: 'Cadrage', tone: 'warning' },
  en_cours: { label: 'En cours', tone: 'info' },
  valide: { label: 'Validé', tone: 'success' },
};

export default function AuditBlanc() {
  const [params, setParams] = useSearchParams();
  const audits = useCollection<Audit>('audits_blancs', { orderBy: { column: 'created_at', ascending: false } });
  const organismes = useCollection<AuditOrganisme>('audit_organismes', { orderBy: { column: 'nom' } });
  const [creation, setCreation] = useState(false);

  const ouvrir = (id: string | null) => setParams(id ? { audit: id } : {});
  const nomDe = (id: string) => organismes.data.find((o) => o.id === id)?.nom ?? 'Organisme';
  const auditId = params.get('audit');
  const courant = audits.data.find((a) => a.id === auditId);
  const erreur = audits.error ?? organismes.error;

  if ((audits.loading && !audits.data.length) || (organismes.loading && !organismes.data.length)) {
    return <div className="flex justify-center py-16"><Spinner /></div>;
  }
  if (courant) {
    return <Detail key={courant.id} audit={courant} organisme={nomDe(courant.organisme_id)} onRetour={() => ouvrir(null)} onEnregistre={audits.refresh} />;
  }

  return (
    <div>
      <PageHeader
        title="Audit blanc"
        subtitle="Préparer un audit Qualiopi, pour Aissociate ou un organisme client"
        actions={<Button onClick={() => setCreation(true)}><Plus className="h-4 w-4" /> Nouvel audit</Button>}
      />
      {erreur && <p role="alert" className="mb-4 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">Les audits n'ont pas pu être chargés. {erreur}</p>}
      {auditId && !erreur && <p className="mb-4 text-sm text-muted">Cet audit n'existe plus.</p>}
      {!erreur && audits.data.length === 0 ? (
        <EmptyState title="Aucun audit blanc" message="Créez-en un pour connaître les indicateurs applicables." />
      ) : audits.data.length > 0 && (
        <Table head={<tr><th className="px-4 py-3">Audit</th><th className="px-4 py-3">Organisme</th><th className="px-4 py-3">Périmètre</th><th className="px-4 py-3">Date prévue</th><th className="px-4 py-3">État</th></tr>}>
          {audits.data.map((a) => {
            const c = lireCadrage(a.cadrage);
            return (
              <tr key={a.id} className="hover:bg-surface-2">
                <td className="px-4 py-3"><button className="text-left font-medium text-fg hover:underline" onClick={() => ouvrir(a.id)}>{a.titre}</button></td>
                <td className="px-4 py-3 text-muted">{nomDe(a.organisme_id)}</td>
                <td className="px-4 py-3 text-muted">{CATEGORIES.filter((x) => c.categories.includes(x.id)).map((x) => x.label).join(', ') || 'À définir'}</td>
                <td className="px-4 py-3 text-muted">{a.date_audit ? formatDate(a.date_audit) : 'Non fixée'}</td>
                <td className="px-4 py-3"><Badge tone={ETATS[a.etat].tone}>{ETATS[a.etat].label}</Badge></td>
              </tr>
            );
          })}
        </Table>
      )}
      {creation && (
        <NouvelAudit
          organismes={organismes.data} onClose={() => setCreation(false)}
          onCree={async (id) => { await Promise.all([organismes.refresh(), audits.refresh()]); setCreation(false); ouvrir(id); }}
        />
      )}
    </div>
  );
}

const NOUVEAU = 'nouveau';

function NouvelAudit({ organismes, onClose, onCree }: {
  organismes: AuditOrganisme[]; onClose: () => void; onCree: (id: string) => Promise<void>;
}) {
  const { session } = useAuth();
  const entreprises = useCollection<Entreprise>('entreprises', { select: 'id, raison_sociale, ville', orderBy: { column: 'raison_sociale' } });
  const [organismeId, setOrganismeId] = useState(organismes.find((o) => o.interne)?.id ?? organismes[0]?.id ?? NOUVEAU);
  const [entrepriseId, setEntrepriseId] = useState('');
  const [nom, setNom] = useState('');
  const [site, setSite] = useState('');
  const [date, setDate] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const dejaSuivies = new Set(organismes.map((o) => o.entreprise_id));

  const creer = async () => {
    setErreur(null);
    const siteNet = site.trim() && !/^https?:\/\//i.test(site.trim()) ? `https://${site.trim()}` : site.trim();
    if (organismeId === NOUVEAU && !nom.trim()) { setErreur("Indiquez le nom de l'organisme."); return; }
    if (siteNet && !URL.canParse(siteNet)) { setErreur("L'adresse du site n'est pas valide."); return; }
    setEnvoi(true);
    let cible = organismeId;
    let cree: string | null = null;
    if (organismeId === NOUVEAU) {
      const { data, error } = await supabase.from('audit_organismes')
        .insert({ nom: nom.trim(), entreprise_id: entrepriseId || null, site_web: siteNet || null }).select('id').single();
      if (error || !data) { setErreur(error?.message ?? 'Création impossible.'); setEnvoi(false); return; }
      cible = data.id; cree = data.id;
    }
    const { data, error } = await supabase.from('audits_blancs').insert({
      organisme_id: cible, titre: `Audit blanc ${new Date().getFullYear()}`, referentiel_version: VERSION_REFERENTIEL,
      cadrage: { ...CADRAGE_VIDE }, responsable_id: session?.user.id ?? null, date_audit: date || null,
    }).select('id').single();
    if (error || !data) {
      // Pas d'organisme orphelin : un nouvel essai le recréerait en double.
      if (cree) await supabase.from('audit_organismes').delete().eq('id', cree);
      setErreur(error?.message ?? 'Création impossible.'); setEnvoi(false); return;
    }
    await onCree(data.id);
  };

  return (
    <Modal
      open onClose={onClose} title="Nouvel audit blanc"
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button onClick={() => void creer()} disabled={envoi}>{envoi && <Loader2 className="h-4 w-4 animate-spin" />} Créer l'audit</Button></>}
    >
      <div className="space-y-4">
        <Field label="Organisme audité">
          <select className="input" aria-label="Organisme audité" value={organismeId} onChange={(e) => setOrganismeId(e.target.value)}>
            {organismes.map((o) => <option key={o.id} value={o.id}>{o.nom}</option>)}
            <option value={NOUVEAU}>Nouvel organisme client</option>
          </select>
        </Field>
        {organismeId === NOUVEAU && (
          <>
            <Field label="Entreprise du CRM" hint="Facultatif">
              <SearchSelect
                value={entrepriseId} emptyLabel="Aucune" placeholder="Rechercher une entreprise"
                options={entreprises.data.filter((e) => !dejaSuivies.has(e.id)).map((e) => ({ value: e.id, label: e.raison_sociale, sub: e.ville ?? undefined }))}
                onChange={(id) => { setEntrepriseId(id); const e = entreprises.data.find((x) => x.id === id); if (e) setNom(e.raison_sociale); }}
              />
            </Field>
            <Field label="Nom de l'organisme" required><input className="input" aria-label="Nom de l'organisme" value={nom} onChange={(e) => setNom(e.target.value)} /></Field>
            <Field label="Site internet"><input className="input" aria-label="Site internet" value={site} onChange={(e) => setSite(e.target.value)} placeholder="www.exemple.fr" /></Field>
          </>
        )}
        <Field label="Date prévue de l'audit officiel" hint="Facultatif"><input type="date" className="input" aria-label="Date prévue de l'audit officiel" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        {erreur && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{erreur}</p>}
      </div>
    </Modal>
  );
}

function Detail({ audit, organisme, onRetour, onEnregistre }: {
  audit: Audit; organisme: string; onRetour: () => void; onEnregistre: () => Promise<void>;
}) {
  const criteres = useCollection<QualiopiCritere>('qualiopi_criteres', { orderBy: { column: 'numero' } });
  const [cadrage, setCadrage] = useState(() => lireCadrage(audit.cadrage));
  const [enregistre, setEnregistre] = useState(() => JSON.stringify(lireCadrage(audit.cadrage)));
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const grille = useMemo(() => construireGrille(cadrage), [cadrage]);
  const applicables = grille.filter((l) => l.applicable).length;
  const modifie = JSON.stringify(cadrage) !== enregistre;
  const type = TYPES_AUDIT.find((t) => t.id === cadrage.type_audit)?.label;

  const enregistrer = async () => {
    setEnvoi(true); setErreur(null);
    // select() : une mise à jour refusée par les droits ne renvoie aucune ligne, sans erreur.
    const { data, error } = await supabase.from('audits_blancs').update({ cadrage: { ...cadrage } }).eq('id', audit.id).select('id');
    setEnvoi(false);
    if (error || !data?.length) { setErreur(error?.message ?? "Le cadrage n'a pas été enregistré."); return; }
    setEnregistre(JSON.stringify(cadrage));
    await onEnregistre();
  };
  const retour = () => { if (!modifie || confirm('Quitter sans enregistrer le cadrage ?')) onRetour(); };

  return (
    <div>
      <button onClick={retour} className="mb-3 flex items-center gap-1.5 text-sm text-muted hover:text-fg"><ArrowLeft className="h-4 w-4" /> Tous les audits</button>
      <PageHeader
        title={`${audit.titre} : ${organisme}`}
        subtitle={`${type}, référentiel ${audit.referentiel_version}`}
        actions={<Button onClick={() => void enregistrer()} disabled={envoi || !modifie}>{envoi && <Loader2 className="h-4 w-4 animate-spin" />}{modifie || envoi ? 'Enregistrer le cadrage' : 'Cadrage enregistré'}</Button>}
      />
      {erreur && <p role="alert" className="mb-4 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">{erreur}</p>}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(300px,380px)_1fr]">
        <Card><CadrageAudit cadrage={cadrage} onChange={setCadrage} /></Card>
        <div>
          <p className="mb-4 text-lg font-semibold text-fg" aria-live="polite">
            {cadrage.categories.length ? `${applicables} indicateurs applicables sur ${grille.length}` : 'Choisissez au moins une catégorie pour obtenir la grille'}
          </p>
          {cadrage.categories.length > 0 && <GrilleIndicateurs grille={grille} criteres={criteres.data} />}
        </div>
      </div>
    </div>
  );
}
