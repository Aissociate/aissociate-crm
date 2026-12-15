import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Pencil, Trash2, Info } from 'lucide-react';
import { useCollection } from '@/hooks/useCollection';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { PageHeader, Button, Modal, Field, Spinner, EmptyState, Badge, StatCard, Table, SearchSelect } from '@/components/ui';
import { formatDate, fullName, ymdLocal } from '@/lib/utils';
import {
  controlerFacture, derniereFacture, estEmise, joursDepuis, numeroSuivant, typeFinancement,
  FINANCEMENT_LABELS, FINANCEMENT_TYPES,
} from '@/lib/facturesEmises';
import type { Contact, Dossier, Entreprise, Facture, Financeur, FinancementType, Formation } from '@/lib/database.types';

/**
 * Factures émises — reprise des factures émises hors du CRM (numéros
 * AA-MM-rang). Elles alimentent le bilan pédagogique et financier (cadre C).
 * Ce n'est pas un module de facturation : aucun PDF, aucune ligne de
 * prestation, aucun envoi. Réservé aux responsables.
 */

const euros = (n: number | null | undefined) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(Number(n) || 0);

type Saisie = {
  id?: string;
  numero: string; date_emission: string; client: string; montant_ht: string; tva: string;
  /** « f:<id> » = financeur du CRM, « t:<type> » = type de financement seul. */
  financeur: string;
  regle: boolean; date_reglement: string; objet: string;
  /** « e:<id> » = entreprise, « c:<id> » = contact. */
  fiche: string;
  dossier_id: string; formation_id: string;
};

type ContactLeger = Pick<Contact, 'id' | 'nom' | 'prenom' | 'entreprise_id'>;

export default function FacturesEmises() {
  const { profile } = useAuth();
  const factures = useCollection<Facture>('factures', { orderBy: { column: 'date_emission', ascending: false } });
  const financeurs = useCollection<Financeur>('financeurs', { orderBy: { column: 'nom' } });
  const entreprises = useCollection<Entreprise>('entreprises', { select: 'id, raison_sociale', orderBy: { column: 'raison_sociale' } });
  const contacts = useCollection<ContactLeger>('contacts', { select: 'id, nom, prenom, entreprise_id', orderBy: { column: 'nom' } });
  const dossiers = useCollection<Dossier>('dossiers', { orderBy: { column: 'created_at', ascending: false } });
  const formations = useCollection<Formation>('formations', { select: 'id, intitule', orderBy: { column: 'intitule' } });

  const anneeCourante = new Date().getFullYear();
  const [annee, setAnnee] = useState<number | 'toutes'>(anneeCourante);
  const [form, setForm] = useState<Saisie | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const set = <K extends keyof Saisie>(k: K, v: Saisie[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  const finById = useMemo(() => new Map(financeurs.data.map((f) => [f.id, f])), [financeurs.data]);
  const entById = useMemo(() => new Map(entreprises.data.map((e) => [e.id, e])), [entreprises.data]);
  const conById = useMemo(() => new Map(contacts.data.map((c) => [c.id, c])), [contacts.data]);
  const dosById = useMemo(() => new Map(dossiers.data.map((d) => [d.id, d])), [dossiers.data]);
  const forById = useMemo(() => new Map(formations.data.map((f) => [f.id, f])), [formations.data]);

  const emises = useMemo(() => factures.data.filter(estEmise), [factures.data]);
  const annees = useMemo(() => {
    const s = new Set<number>([anneeCourante]);
    for (const f of emises) s.add(Number(f.date_emission.slice(0, 4)));
    return [...s].sort((a, b) => b - a);
  }, [emises, anneeCourante]);
  const visibles = useMemo(
    () => (annee === 'toutes' ? emises : emises.filter((f) => f.date_emission.startsWith(String(annee)))),
    [emises, annee],
  );
  const derniere = useMemo(() => derniereFacture(factures.data), [factures.data]);
  const totalHt = visibles.reduce((s, f) => s + (Number(f.total_ht) || 0), 0);
  const aRegler = visibles.filter((f) => f.statut !== 'payee');

  const nomClient = (f: Facture) =>
    f.client_nom
    || (f.entreprise_id ? entById.get(f.entreprise_id)?.raison_sociale : undefined)
    || (f.contact_id ? fullName(conById.get(f.contact_id)?.prenom, conById.get(f.contact_id)?.nom) : undefined)
    || '—';

  const optionsFiche = useMemo(() => [
    ...entreprises.data.map((e) => ({ value: `e:${e.id}`, label: e.raison_sociale, sub: 'Entreprise' })),
    ...contacts.data.map((c) => ({
      value: `c:${c.id}`, label: fullName(c.prenom, c.nom),
      sub: c.entreprise_id ? entById.get(c.entreprise_id)?.raison_sociale ?? 'Contact' : 'Contact',
    })),
  ], [entreprises.data, contacts.data, entById]);
  const optionsDossier = useMemo(() => dossiers.data.map((d) => ({
    value: d.id, label: `${d.reference} — ${d.intitule}`,
    sub: d.contact_id ? fullName(conById.get(d.contact_id)?.prenom, conById.get(d.contact_id)?.nom) : undefined,
  })), [dossiers.data, conById]);

  const vide = (date = ymdLocal(new Date())): Saisie => ({
    numero: numeroSuivant(factures.data.map((f) => f.numero), date),
    date_emission: date, client: '', montant_ht: '', tva: '0', financeur: '',
    regle: false, date_reglement: '', objet: '', fiche: '', dossier_id: '', formation_id: '',
  });

  const ouvrir = (f?: Facture) => {
    setMessage(null);
    if (!f) { setForm(vide()); return; }
    setForm({
      id: f.id, numero: f.numero, date_emission: f.date_emission, client: nomClient(f) === '—' ? '' : nomClient(f),
      montant_ht: String(f.total_ht ?? ''), tva: String(f.tva_taux ?? 0),
      financeur: f.financeur_id ? `f:${f.financeur_id}` : f.financement_type ? `t:${f.financement_type}` : '',
      regle: f.statut === 'payee', date_reglement: f.date_reglement ?? '', objet: f.objet ?? '',
      fiche: f.entreprise_id ? `e:${f.entreprise_id}` : f.contact_id ? `c:${f.contact_id}` : '',
      dossier_id: f.dossier_id ?? '', formation_id: f.formation_id ?? '',
    });
  };

  // Choisir un dossier pré-remplit ce qui en découle (sans écraser une saisie).
  const choisirDossier = (id: string) => {
    const d = dosById.get(id);
    setForm((f) => {
      if (!f) return f;
      if (!d) return { ...f, dossier_id: '' };
      const fiche = f.fiche || (d.entreprise_id ? `e:${d.entreprise_id}` : d.contact_id ? `c:${d.contact_id}` : '');
      const client = f.client
        || (d.entreprise_id ? entById.get(d.entreprise_id)?.raison_sociale : undefined)
        || (d.contact_id ? fullName(conById.get(d.contact_id)?.prenom, conById.get(d.contact_id)?.nom) : '')
        || '';
      return {
        ...f, dossier_id: id, fiche, client,
        financeur: f.financeur || (d.financeur_id ? `f:${d.financeur_id}` : ''),
        formation_id: f.formation_id || d.formation_id || '',
      };
    });
  };
  const choisirFiche = (v: string) => {
    const label = optionsFiche.find((o) => o.value === v)?.label ?? '';
    setForm((f) => (f ? { ...f, fiche: v, client: v && !f.client ? label : f.client } : f));
  };

  const controle = useMemo(() => {
    if (!form) return null;
    const pris = new Set(factures.data.filter((f) => f.id !== form.id).map((f) => f.numero));
    const type = form.financeur.startsWith('t:') ? form.financeur.slice(2) : '';
    return controlerFacture({
      numero: form.numero, date_emission: form.date_emission, client: form.client,
      montant_ht: form.montant_ht, tva: form.tva, financement: type,
      regle: form.regle ? 'oui' : 'non', date_reglement: form.regle ? form.date_reglement : '', objet: form.objet,
    }, { numerosPris: pris, financementConnu: form.financeur.startsWith('f:') });
  }, [form, factures.data]);
  // Le formulaire n'a pas de « financeur » en texte libre : le message parle du champ.
  const erreurs = (controle?.erreurs ?? []).map((e) => (e === 'Financeur manquant' ? 'Financeur à choisir' : e));

  const enregistrer = async (suivante: boolean) => {
    if (!form || !controle?.facture) return;
    setSaving(true);
    const f = controle.facture;
    const payload = {
      ...f,
      financeur_id: form.financeur.startsWith('f:') ? form.financeur.slice(2) : null,
      financement_type: form.financeur.startsWith('f:')
        ? finById.get(form.financeur.slice(2))?.type ?? null
        : f.financement_type,
      entreprise_id: form.fiche.startsWith('e:') ? form.fiche.slice(2) : null,
      contact_id: form.fiche.startsWith('c:') ? form.fiche.slice(2) : null,
      dossier_id: form.dossier_id || null,
      formation_id: form.formation_id || null,
    };
    const { error } = form.id
      ? await supabase.from('factures').update(payload).eq('id', form.id)
      : await supabase.from('factures').insert({ ...payload, owner_id: profile?.id ?? null });
    setSaving(false);
    if (error) { alert(`Enregistrement impossible : ${error.message}`); return; }
    await factures.refresh();
    if (suivante) {
      const numeros = [...factures.data.map((x) => x.numero), f.numero];
      setForm({ ...vide(f.date_emission), numero: numeroSuivant(numeros, f.date_emission), tva: form.tva });
      setMessage(`Facture ${f.numero} enregistrée.`);
    } else {
      setForm(null);
    }
  };

  const supprimer = async (f: Facture) => {
    if (!confirm(`Supprimer la facture ${f.numero} de la liste ? Elle ne comptera plus dans le bilan.`)) return;
    const { error } = await supabase.from('factures').delete().eq('id', f.id);
    if (error) { alert(error.message); return; }
    void factures.refresh();
  };

  const loading = factures.loading || financeurs.loading;
  const joursDerniere = derniere ? joursDepuis(derniere.date_emission) : null;

  return (
    <div>
      <PageHeader
        title="Factures émises"
        subtitle="Reprise des factures émises hors du CRM, pour le bilan pédagogique et financier"
        actions={
          <>
            <select className="input" value={annee} onChange={(e) => setAnnee(e.target.value === 'toutes' ? 'toutes' : Number(e.target.value))}>
              {annees.map((a) => <option key={a} value={a}>{a}</option>)}
              <option value="toutes">Toutes les années</option>
            </select>
            <Button onClick={() => ouvrir()}><Plus className="h-4 w-4" /> Saisir une facture</Button>
          </>
        }
      />

      {loading ? (
        <div className="flex justify-center py-16"><Spinner className="h-7 w-7" /></div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Dernière facture connue"
              value={derniere ? derniere.numero : '—'}
              hint={derniere ? `du ${formatDate(derniere.date_emission)}, il y a ${joursDerniere} jour${joursDerniere! > 1 ? 's' : ''}` : 'Aucune facture enregistrée'}
            />
            <StatCard label={`Facturé HT ${annee === 'toutes' ? '(toutes années)' : `en ${annee}`}`} value={euros(totalHt)} hint={`${visibles.length} facture${visibles.length > 1 ? 's' : ''}`} />
            <StatCard label="Reste à encaisser (TTC)" value={euros(aRegler.reduce((s, f) => s + (Number(f.total_ttc) || 0), 0))} hint={`${aRegler.length} facture${aRegler.length > 1 ? 's' : ''} non réglée${aRegler.length > 1 ? 's' : ''}`} />
          </div>

          {visibles.length === 0 ? (
            <EmptyState title="Aucune facture sur cette période" message="Saisissez les factures émises pour que le bilan pédagogique et financier soit juste." />
          ) : (
            <Table head={
              <tr>
                <th className="px-4 py-3">Numéro</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Client</th>
                <th className="px-4 py-3">Dossier / formation</th><th className="px-4 py-3">Financeur</th>
                <th className="px-4 py-3 text-right">HT</th><th className="px-4 py-3 text-right">TVA</th>
                <th className="px-4 py-3">Règlement</th><th className="px-4 py-3" />
              </tr>
            }>
              {visibles.map((f) => {
                const type = typeFinancement(f, finById);
                const dossier = f.dossier_id ? dosById.get(f.dossier_id) : undefined;
                const formation = f.formation_id ? forById.get(f.formation_id) : undefined;
                const horsCrm = f.origine === 'hors_crm';
                return (
                  <tr key={f.id}>
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-fg">
                      {f.numero}
                      {!horsCrm && <Badge tone="neutral" className="ml-2">Générée par le CRM</Badge>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted">{formatDate(f.date_emission)}</td>
                    <td className="px-4 py-3 text-fg">{nomClient(f)}</td>
                    <td className="px-4 py-3 text-muted">
                      {dossier ? <Link to={`/dossiers/${dossier.id}`} className="text-brand-600 hover:underline">{dossier.reference}</Link> : null}
                      {dossier && formation ? ' · ' : null}
                      {formation?.intitule ?? (dossier ? null : '—')}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {(f.financeur_id && finById.get(f.financeur_id)?.nom) || (type ? FINANCEMENT_LABELS[type] : <span className="text-amber-600">À préciser</span>)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-fg">{euros(f.total_ht)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-muted">{Number(f.total_tva) ? euros(f.total_tva) : 'Exonérée'}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {f.statut === 'payee'
                        ? <Badge tone="success">Réglée{f.date_reglement ? ` le ${formatDate(f.date_reglement)}` : ''}</Badge>
                        : <Badge tone="warning">Non réglée</Badge>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button onClick={() => ouvrir(f)} title="Modifier" className="rounded p-1.5 text-muted hover:text-brand-600"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => supprimer(f)} title="Supprimer" className="rounded p-1.5 text-muted hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                    </td>
                  </tr>
                );
              })}
            </Table>
          )}

          <p className="flex items-start gap-2 bg-surface-2 p-3 text-xs text-muted">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Les factures restent émises dans votre outil habituel : cette page ne produit aucun document et n'envoie rien.
              Elle sert à tenir la liste à jour pour le <Link to="/bpf" className="underline">bilan pédagogique et financier</Link>,
              qui range chaque montant hors taxes selon le financeur indiqué ici.
            </span>
          </p>
        </div>
      )}

      <Modal
        open={!!form} onClose={() => setForm(null)} wide
        title={form?.id ? `Modifier la facture ${form.numero}` : 'Saisir une facture émise'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setForm(null)}>Fermer</Button>
            {!form?.id && (
              <Button variant="secondary" onClick={() => enregistrer(true)} disabled={saving || !controle?.facture}>
                Enregistrer et saisir la suivante
              </Button>
            )}
            <Button onClick={() => enregistrer(false)} disabled={saving || !controle?.facture}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Button>
          </>
        }
      >
        {form && (
          <div className="grid grid-cols-2 gap-4">
            {message && <p className="col-span-2 bg-emerald-500/10 p-2 text-sm text-fg">{message}</p>}
            <Field label="Numéro" required hint="Année, mois, rang : 26-08-6">
              <input className="input" value={form.numero} onChange={(e) => set('numero', e.target.value)} />
            </Field>
            <Field label="Date de la facture" required>
              <input className="input" type="date" value={form.date_emission} onChange={(e) => set('date_emission', e.target.value)} />
            </Field>
            <Field label="Client" required hint="Nom tel qu'il figure sur la facture">
              <input className="input" autoFocus value={form.client} onChange={(e) => set('client', e.target.value)} />
            </Field>
            <Field label="Fiche du CRM" hint="Facultatif : entreprise ou contact">
              <SearchSelect value={form.fiche} onChange={choisirFiche} options={optionsFiche} emptyLabel="Aucune fiche" placeholder="Rechercher une fiche…" />
            </Field>
            <Field label="Dossier" hint="Facultatif : reprend le client, le financeur et la formation du dossier">
              <SearchSelect value={form.dossier_id} onChange={choisirDossier} options={optionsDossier} emptyLabel="Aucun dossier" placeholder="Rechercher un dossier…" />
            </Field>
            <Field label="Formation" hint="Facultatif">
              <select className="input" value={form.formation_id} onChange={(e) => set('formation_id', e.target.value)}>
                <option value="">Aucune</option>
                {formations.data.map((f) => <option key={f.id} value={f.id}>{f.intitule}</option>)}
              </select>
            </Field>
            <Field label="Montant HT (€)" required>
              <input className="input" inputMode="decimal" placeholder="1 200,00" value={form.montant_ht} onChange={(e) => set('montant_ht', e.target.value)} />
            </Field>
            <Field label="TVA (%)" hint={controle?.facture ? `TVA ${euros(controle.facture.total_tva)} · TTC ${euros(controle.facture.total_ttc)}` : '0 = exonérée'}>
              <input className="input" inputMode="decimal" value={form.tva} onChange={(e) => set('tva', e.target.value)} />
            </Field>
            <div className="col-span-2">
              <Field label="Financeur" required hint="Détermine la rubrique du bilan où le montant est compté">
                <select className="input" value={form.financeur} onChange={(e) => set('financeur', e.target.value)}>
                  <option value="">Choisir…</option>
                  <optgroup label="Type de financement">
                    {FINANCEMENT_TYPES.map((t) => <option key={t} value={`t:${t}`}>{FINANCEMENT_LABELS[t]}</option>)}
                  </optgroup>
                  <optgroup label="Financeurs du CRM">
                    {financeurs.data.map((f) => <option key={f.id} value={`f:${f.id}`}>{f.nom} ({FINANCEMENT_LABELS[f.type as FinancementType] ?? f.type})</option>)}
                  </optgroup>
                </select>
              </Field>
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-sm text-fg">
              <input type="checkbox" checked={form.regle} onChange={(e) => set('regle', e.target.checked)} /> Facture réglée
            </label>
            <Field label="Date de règlement">
              <input className="input" type="date" disabled={!form.regle} value={form.regle ? form.date_reglement : ''} onChange={(e) => set('date_reglement', e.target.value)} />
            </Field>
            <div className="col-span-2">
              <Field label="Objet" hint="Facultatif">
                <input className="input" value={form.objet} onChange={(e) => set('objet', e.target.value)} />
              </Field>
            </div>
            {(erreurs.length > 0 || (controle?.alertes.length ?? 0) > 0) && (form.client || form.montant_ht) && (
              <ul className="col-span-2 space-y-1 text-sm">
                {erreurs.map((e) => <li key={e} className="text-red-600">{e}</li>)}
                {controle?.alertes.map((a) => <li key={a} className="text-amber-600">À vérifier : {a}</li>)}
              </ul>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
