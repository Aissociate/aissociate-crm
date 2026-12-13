import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { FileCheck2, Loader as Loader2, Sparkles, RotateCcw, TriangleAlert, CalendarDays } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { functionErrorMessage } from '@/lib/invokeError';
import { Button, Modal, Badge } from '@/components/ui';
import { cn, formatDate } from '@/lib/utils';

/**
 * « Attestation d'assiduité de formation et de règlement » de l'AGEFICE, en fin
 * de parcours.
 *
 * La fenêtre montre tous les champs du modèle officiel, pré-remplis depuis les
 * sessions du dossier, l'émargement du stagiaire et la facture (fonction
 * serveur `generate-agefice-attestation`, action `preparer`). Chaque valeur
 * reste modifiable : c'est la version manuelle. L'IA peut relire le dossier et
 * proposer les champs de fond (action `ia`), repérés par une pastille. Rien
 * n'est produit avant « Générer le PDF » (action `generer`), qui écrit les
 * valeurs affichées sur le modèle de l'AGEFICE.
 */

type Champs = Record<string, string>;
type SessionResume = {
  titre: string; date_debut: string; date_fin: string | null; modalite: string | null;
  formateur: string | null; nb_participants: number; demi_journees: number; presents: number;
};

const LIGNES: { cle: string; label: string; aide: string }[] = [
  { cle: 'pres_ind', label: 'Présentiel individuel', aide: 'Formateur et un seul stagiaire dans un même lieu' },
  { cle: 'pres_col', label: 'Présentiel collectif', aide: "Plus d'un stagiaire" },
  { cle: 'sync', label: 'Distanciel synchrone', aide: 'Classe virtuelle, visioconférence en direct' },
  { cle: 'async', label: 'Distanciel asynchrone', aide: 'E-learning avec suivi des connexions' },
];

function Bloc({ titre, aide, children }: { titre: string; aide?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line p-4">
      <h3 className="text-sm font-semibold text-fg">{titre}</h3>
      {aide && <p className="mt-0.5 text-xs text-muted">{aide}</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-6">{children}</div>
    </section>
  );
}

export default function AttestationAgeficeModal({
  open, onClose, dossierId, planId, userId, onDone,
}: {
  open: boolean;
  onClose: () => void;
  dossierId: string;
  /** Plan auquel rattacher le PDF produit (liste des documents du parcours). */
  planId: string | null;
  userId: string | null;
  /** Appelé après la production du PDF. */
  onDone: (message: string) => void;
}) {
  const [champs, setChamps] = useState<Champs>({});
  const [calcules, setCalcules] = useState<Champs | null>(null);
  const [repris, setRepris] = useState(false);
  const [sessions, setSessions] = useState<SessionResume[]>([]);
  const [avertissements, setAvertissements] = useState<string[]>([]);
  const [remarques, setRemarques] = useState<string[]>([]);
  const [parIA, setParIA] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<'charge' | 'ia' | 'genere' | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const invoquer = useCallback(async (body: Record<string, unknown>) => {
    const { data, error } = await supabase.functions.invoke('generate-agefice-attestation', { body: { dossierId, planId, userId, ...body } });
    if (error) throw new Error(await functionErrorMessage(error));
    const err = (data as { error?: string } | null)?.error;
    if (err) throw new Error(err);
    return data as Record<string, unknown>;
  }, [dossierId, planId, userId]);

  useEffect(() => {
    if (!open) return;
    let annule = false;
    setBusy('charge'); setErreur(null); setRemarques([]); setParIA(new Set()); setChamps({}); setCalcules(null);
    void (async () => {
      try {
        const res = await invoquer({ action: 'preparer' });
        if (annule) return;
        const frais = res.champs as Champs;
        const precedent = (res.precedent as Champs | null) ?? null;
        setCalcules(frais);
        setSessions((res.sessions as SessionResume[]) ?? []);
        setAvertissements((res.avertissements as string[]) ?? []);
        // Une attestation déjà validée pour ce dossier : on rouvre sa saisie.
        setChamps(precedent ?? frais);
        setRepris(!!precedent);
      } catch (e) {
        if (!annule) setErreur(e instanceof Error ? e.message : String(e));
      } finally {
        if (!annule) setBusy(null);
      }
    })();
    return () => { annule = true; };
  }, [open, invoquer]);

  const changer = (cle: string, valeur: string) => {
    setChamps((c) => ({ ...c, [cle]: valeur }));
    setParIA((s) => { if (!s.has(cle)) return s; const n = new Set(s); n.delete(cle); return n; });
  };

  const recalculer = () => {
    if (!calcules) return;
    setChamps(calcules); setRepris(false); setParIA(new Set()); setRemarques([]);
  };

  const remplirParIA = async () => {
    setBusy('ia'); setErreur(null);
    try {
      const res = await invoquer({ action: 'ia', champs });
      setChamps(res.champs as Champs);
      setParIA(new Set((res.modifies as string[]) ?? []));
      const rq = (res.remarques as string[]) ?? [];
      setRemarques(rq.length || (res.modifies as string[])?.length ? rq : ["L'IA n'a rien trouvé à changer : les champs correspondent déjà au dossier."]);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    } finally { setBusy(null); }
  };

  const generer = async () => {
    setBusy('genere'); setErreur(null);
    try {
      await invoquer({ action: 'generer', champs });
      onDone(champs.cachet === 'non'
        ? "Attestation AGEFICE produite sur le modèle officiel. Elle reste à signer et à tamponner, puis à faire signer au stagiaire."
        : "Attestation AGEFICE produite sur le modèle officiel, avec votre cachet et votre signature. Il reste à la faire signer au stagiaire.");
      onClose();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    } finally { setBusy(null); }
  };

  const occupe = busy !== null;
  const atteste = champs.reglement === 'oui';

  /** Un champ du modèle : libellé, saisie, pastille si la valeur vient de l'IA. */
  const champ = (cle: string, label: string, o: { large?: 2 | 3 | 6; type?: 'text' | 'date'; aide?: string; placeholder?: string; decimal?: boolean; disabled?: boolean } = {}) => (
    <div className={cn(o.large === 6 ? 'sm:col-span-6' : o.large === 3 ? 'sm:col-span-3' : 'sm:col-span-2')}>
      <label className="label flex items-center gap-1.5" htmlFor={`agefice-${cle}`}>
        {label}
        {parIA.has(cle) && <Badge tone="info">IA</Badge>}
      </label>
      <input
        id={`agefice-${cle}`} className={cn('input', parIA.has(cle) && 'ring-1 ring-brand-500/50')}
        type={o.type ?? 'text'} inputMode={o.decimal ? 'decimal' : undefined}
        value={champs[cle] ?? ''} placeholder={o.placeholder} disabled={occupe || o.disabled}
        onChange={(e) => changer(cle, e.target.value)}
      />
      {o.aide && <p className="mt-1 text-xs text-muted">{o.aide}</p>}
    </div>
  );

  /** Une case « heures » du tableau des durées. */
  const heures = (cle: string, label: string) => (
    <td className="px-2 py-1.5">
      <div className="flex items-center gap-1.5">
        <input
          aria-label={label} className={cn('input h-9 w-24', parIA.has(cle) && 'ring-1 ring-brand-500/50')}
          inputMode="decimal" value={champs[cle] ?? ''} disabled={occupe} placeholder="—"
          onChange={(e) => changer(cle, e.target.value)}
        />
        <span className="text-xs text-muted">h</span>
        {parIA.has(cle) && <Badge tone="info">IA</Badge>}
      </div>
    </td>
  );

  return (
    <Modal
      open={open} onClose={onClose} wide title="Attestation d'assiduité et de règlement — AGEFICE"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy === 'genere'}>Annuler</Button>
          <Button variant="secondary" onClick={() => void remplirParIA()} disabled={occupe || !calcules}
            title="L'IA relit le plan, les sessions, l'émargement, les devis et les factures du dossier, puis propose les champs. Vous gardez la main sur chaque valeur.">
            {busy === 'ia' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Remplir par l'IA
          </Button>
          <Button onClick={() => void generer()} disabled={occupe || !calcules}>
            {busy === 'genere' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />} Générer le PDF
          </Button>
        </>
      )}
    >
      {busy === 'charge' ? (
        <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin" /> Lecture du dossier…</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Les valeurs ci-dessous seront écrites telles quelles sur le modèle officiel de l'AGEFICE (2025/2026). Contrôlez-les,
            corrigez ce qui doit l'être, puis générez le PDF. Le document produit reste modifiable dans un lecteur PDF.
          </p>

          {erreur && <div className="rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">{erreur}</div>}

          {repris && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand-500/10 px-4 py-3 text-sm text-fg">
              <span>Saisie de la dernière attestation produite pour ce dossier.</span>
              <Button variant="ghost" className="h-8 py-0 text-xs" onClick={recalculer} disabled={occupe}>
                <RotateCcw className="h-3.5 w-3.5" /> Recalculer depuis le dossier
              </Button>
            </div>
          )}

          {calcules && (
            <div className="rounded-lg border border-line px-4 py-3 text-sm">
              <p className="mb-1 flex items-center gap-2 font-medium text-fg"><CalendarDays className="h-4 w-4" /> Sessions prises en compte</p>
              {sessions.length === 0 ? (
                <p className="text-muted">Aucune session rattachée à ce dossier. Rattachez-la à l'étape « Formation », ou saisissez les champs à la main.</p>
              ) : (
                <ul className="space-y-0.5 text-muted">
                  {sessions.map((s) => (
                    <li key={`${s.titre}-${s.date_debut}`}>
                      <span className="text-fg">{s.titre}</span> · {formatDate(s.date_debut)}
                      {s.date_fin && s.date_fin.slice(0, 10) !== s.date_debut.slice(0, 10) ? ` au ${formatDate(s.date_fin)}` : ''}
                      {s.modalite ? ` · ${s.modalite}` : ''} · {s.nb_participants} participant{s.nb_participants > 1 ? 's' : ''}
                      {' · '}{s.demi_journees === 0 ? 'aucune demi-journée planifiée' : `${s.presents} demi-journée${s.presents > 1 ? 's' : ''} présent sur ${s.demi_journees}`}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {avertissements.length > 0 && (
            <div className="rounded-lg bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
              <p className="mb-1 flex items-center gap-2 font-medium"><TriangleAlert className="h-4 w-4" /> À vérifier avant de signer</p>
              <ul className="list-disc space-y-0.5 pl-5">{avertissements.map((a) => <li key={a}>{a}</li>)}</ul>
            </div>
          )}

          {remarques.length > 0 && (
            <div className="rounded-lg bg-brand-500/10 px-4 py-3 text-sm text-fg">
              <p className="mb-1 flex items-center gap-2 font-medium">
                <Sparkles className="h-4 w-4" /> Remarques de l'IA
                {parIA.size > 0 && <span className="font-normal text-muted">· {parIA.size} champ(s) proposé(s), repérés « IA »</span>}
              </p>
              <ul className="list-disc space-y-0.5 pl-5">{remarques.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          )}

          <Bloc titre="Organisme de formation">
            {champ('responsable', 'Je soussigné(e)', { large: 3, aide: "Nom et prénom du responsable de l'organisme" })}
            {champ('qualite', 'Agissant en qualité de', { large: 3 })}
            {champ('organisme', "Raison sociale de l'organisme")}
            {champ('nda', "N° de déclaration d'activité")}
            {champ('region', 'DREETS / DEETS de', { aide: 'Région' })}
          </Bloc>

          <Bloc titre="Stagiaire">
            {champ('stagiaire', 'Madame ou Monsieur', { large: 3, aide: 'Nom et prénom du stagiaire' })}
            {champ('entreprise', 'De', { large: 3, aide: "Raison sociale de l'entreprise" })}
          </Bloc>

          <Bloc titre="Formation concernée">
            <div className="sm:col-span-6">
              <label className="label flex items-center gap-1.5" htmlFor="agefice-intitule">
                Intitulé de formation {parIA.has('intitule') && <Badge tone="info">IA</Badge>}
              </label>
              <textarea id="agefice-intitule" rows={2} className={cn('input', parIA.has('intitule') && 'ring-1 ring-brand-500/50')}
                value={champs.intitule ?? ''} disabled={occupe} maxLength={200}
                onChange={(e) => changer('intitule', e.target.value)} />
            </div>
            {champ('date_debut', 'Date de démarrage', { type: 'date' })}
            {champ('date_fin', 'Date de fin', { type: 'date' })}
            {champ('nb_participants', 'Nombre de participants', { decimal: true })}
            {champ('formateur', 'Nom et qualité du formateur', { large: 6 })}
          </Bloc>

          <section className="rounded-lg border border-line p-4">
            <h3 className="text-sm font-semibold text-fg">Durée en heures</h3>
            <p className="mt-0.5 text-xs text-muted">
              Prévue : d'après les demi-journées planifiées. Réalisée : seules les demi-journées émargées « présent » comptent.
              Laissez vide une modalité qui ne concerne pas la formation.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="px-2 py-1 font-medium">Modalité</th>
                    <th className="px-2 py-1 font-medium">Prévue</th>
                    <th className="px-2 py-1 font-medium">Réalisée</th>
                  </tr>
                </thead>
                <tbody>
                  {LIGNES.map((l) => (
                    <tr key={l.cle} className="border-t border-line">
                      <td className="px-2 py-1.5">
                        <span className="text-fg">{l.label}</span>
                        <span className="block text-xs text-muted">{l.aide}</span>
                      </td>
                      {heures(`prevue_${l.cle}`, `${l.label} — prévue`)}
                      {heures(`realisee_${l.cle}`, `${l.label} — réalisée`)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-lg border border-line p-4">
            <h3 className="text-sm font-semibold text-fg">Règlement</h3>
            <p className="mt-0.5 text-xs text-muted">
              Partie « Si la facture acquittée n'est pas transmise ». Décochée, ces lignes restent vides sur le document.
            </p>
            <label className="mt-3 flex items-start gap-2 text-sm text-fg">
              <input type="checkbox" className="mt-0.5" checked={atteste} disabled={occupe}
                onChange={(e) => changer('reglement', e.target.checked ? 'oui' : 'non')} />
              <span>Attester que le stagiaire a réglé la totalité du coût pédagogique H.T.</span>
            </label>
            <div className="mt-3 grid gap-3 sm:grid-cols-6">
              {champ('montant', 'Montant H.T. (€)', { large: 3, decimal: true, placeholder: 'ex. 1 200,00', disabled: !atteste })}
              {champ('mode_reglement', 'Payés par', { large: 3, placeholder: 'virement, chèque…', disabled: !atteste })}
              {champ('montant_lettres', 'Montant en lettres', { large: 3, aide: 'À ajuster si vous changez le montant. Le mot « euros » est déjà imprimé sur le modèle.', disabled: !atteste })}
              {champ('date_reglement', 'En date(s) du', { large: 3, placeholder: 'JJ/MM/AAAA', disabled: !atteste })}
            </div>
          </section>

          <section className="rounded-lg border border-line p-4">
            <h3 className="text-sm font-semibold text-fg">Signature</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-6">
              {champ('fait_a', 'Fait à')}
              {champ('fait_le', 'Le', { type: 'date' })}
              <div className="hidden sm:col-span-2 sm:block" />
              {champ('signataire_of', "L'organisme de formation", { large: 3, aide: 'Nom, prénom et qualité du signataire' })}
              {champ('signataire_stagiaire', 'Le stagiaire', { large: 3, aide: 'Nom et prénom (et qualité)' })}
            </div>
            <label className="mt-3 flex items-start gap-2 text-sm text-fg">
              <input type="checkbox" className="mt-0.5" checked={champs.cachet !== 'non'} disabled={occupe}
                onChange={(e) => changer('cachet', e.target.checked ? 'oui' : 'non')} />
              <span>
                Apposer le cachet et la signature de l'organisme
                <span className="block text-xs text-muted">Images réglées dans Paramètres → Organisme. Sans image, la zone reste vide pour une signature à la main.</span>
              </span>
            </label>
          </section>
        </div>
      )}
    </Modal>
  );
}
