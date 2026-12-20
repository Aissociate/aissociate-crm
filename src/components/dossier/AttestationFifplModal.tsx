import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { FileCheck2, Loader as Loader2, Sparkles, RotateCcw, TriangleAlert } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { functionErrorMessage } from '@/lib/invokeError';
import { Button, Modal, Badge } from '@/components/ui';
import { cn } from '@/lib/utils';

/**
 * « Attestation de présence et de règlement » du FIF PL, en fin de parcours.
 *
 * La fenêtre montre tous les champs du formulaire officiel, pré-remplis depuis
 * le dossier (fonction serveur `generate-fifpl`, action `preparer`). L'IA peut
 * proposer les champs de fond en relisant le dossier (action `ia`) : ses
 * propositions arrivent dans les mêmes champs, repérées par une pastille, et
 * restent modifiables. Rien n'est imprimé avant « Générer le PDF » (action
 * `generer`), qui écrit les valeurs affichées sur le formulaire du FIF PL.
 */

type Champs = Record<string, string>;
/** Responsable enregistré dans les Paramètres, avec les champs qu'il renseigne. */
type Signataire = {
  signataire_id: string; signataire: string; fonction: string; signataire_nom: string;
  a_signature: boolean; a_cachet_signe: boolean;
};
type Modalite = 'presentiel' | 'elearning' | 'blended';

const MODALITES: { value: Modalite; label: string }[] = [
  { value: 'presentiel', label: 'Présentiel ou classe virtuelle en direct (partie 1)' },
  { value: 'elearning', label: 'E-learning (partie 2)' },
  { value: 'blended', label: 'Blended-learning (parties 1 et 2)' },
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

export default function AttestationFifplModal({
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
  const [signataires, setSignataires] = useState<Signataire[]>([]);
  const [repris, setRepris] = useState(false);
  const [avertissements, setAvertissements] = useState<string[]>([]);
  const [remarques, setRemarques] = useState<string[]>([]);
  const [parIA, setParIA] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<'charge' | 'ia' | 'genere' | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const invoquer = useCallback(async (body: Record<string, unknown>) => {
    const { data, error } = await supabase.functions.invoke('generate-fifpl', { body: { dossierId, planId, userId, ...body } });
    if (error) throw new Error(await functionErrorMessage(error));
    const err = (data as { error?: string } | null)?.error;
    if (err) throw new Error(err);
    return data as Record<string, unknown>;
  }, [dossierId, planId, userId]);

  useEffect(() => {
    if (!open) return;
    let annule = false;
    setBusy('charge'); setErreur(null); setRemarques([]); setParIA(new Set()); setChamps({});
    void (async () => {
      try {
        const res = await invoquer({ action: 'preparer' });
        if (annule) return;
        const frais = res.champs as Champs;
        const precedent = (res.precedent as Champs | null) ?? null;
        setCalcules(frais);
        setSignataires((res.signataires as Signataire[] | undefined) ?? []);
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
    // Un nom retouché à la main n'est plus celui du responsable choisi : sa signature n'est plus apposée.
    const detache = cle === 'signataire' || cle === 'signataire_nom';
    setChamps((c) => ({ ...c, [cle]: valeur, ...(detache ? { signataire_id: '' } : {}) }));
    setParIA((s) => { if (!s.has(cle)) return s; const n = new Set(s); n.delete(cle); return n; });
  };

  const choisirSignataire = (id: string) => {
    const s = signataires.find((x) => x.signataire_id === id);
    setChamps((c) => ({
      ...c, signataire_id: id,
      ...(s ? { signataire: s.signataire, fonction: s.fonction || c.fonction, signataire_nom: s.signataire_nom } : {}),
    }));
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
        ? 'Attestation FIF PL produite sur le formulaire officiel. Elle reste à signer et à tamponner avant envoi.'
        : 'Attestation FIF PL produite sur le formulaire officiel, avec le cachet' + (choisi?.a_signature || choisi?.a_cachet_signe ? ` et la signature de ${choisi.signataire}.` : '. Elle reste à signer avant envoi.'));
      onClose();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    } finally { setBusy(null); }
  };

  const choisi = signataires.find((s) => s.signataire_id === champs.signataire_id) ?? null;
  const modalite = (champs.modalite || 'presentiel') as Modalite;
  const nda = (champs.nda ?? '').replace(/\D/g, '');
  const occupe = busy !== null;

  /** Un champ du formulaire : libellé, saisie, pastille si la valeur vient de l'IA. */
  const champ = (cle: string, label: string, o: { large?: 2 | 3 | 6; type?: 'text' | 'date'; aide?: string; placeholder?: string; decimal?: boolean } = {}) => (
    <div className={cn(o.large === 6 ? 'sm:col-span-6' : o.large === 3 ? 'sm:col-span-3' : 'sm:col-span-2')}>
      <label className="label flex items-center gap-1.5" htmlFor={`fifpl-${cle}`}>
        {label}
        {parIA.has(cle) && <Badge tone="info">IA</Badge>}
      </label>
      <input
        id={`fifpl-${cle}`} className={cn('input', parIA.has(cle) && 'ring-1 ring-brand-500/50')}
        type={o.type ?? 'text'} inputMode={o.decimal ? 'decimal' : undefined}
        value={champs[cle] ?? ''} placeholder={o.placeholder} disabled={occupe}
        onChange={(e) => changer(cle, e.target.value)}
      />
      {o.aide && <p className="mt-1 text-xs text-muted">{o.aide}</p>}
    </div>
  );

  const annees = (p: 'p1' | 'p2') => (
    <div className="sm:col-span-6">
      <p className="mb-2 text-xs text-muted">
        Si la formation se déroule sur 2 années civiles, la durée de chaque année (sinon laisser vide) :
      </p>
      <div className="grid gap-3 sm:grid-cols-6">
        {champ(`${p}_annee1`, 'Année', { placeholder: 'ex. 2026' })}
        {champ(`${p}_jours1`, 'Nbre de jours', { decimal: true })}
        {champ(`${p}_heures1`, "Nbre d'heures", { decimal: true })}
        {champ(`${p}_annee2`, 'Année', { placeholder: 'ex. 2027' })}
        {champ(`${p}_jours2`, 'Nbre de jours', { decimal: true })}
        {champ(`${p}_heures2`, "Nbre d'heures", { decimal: true })}
      </div>
    </div>
  );

  return (
    <Modal
      open={open} onClose={onClose} wide title="Attestation de présence et de règlement — FIF PL"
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
            Les valeurs ci-dessous seront écrites telles quelles sur le formulaire officiel du FIF PL. Contrôlez-les et
            corrigez ce qui doit l'être avant de générer le PDF.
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

          {avertissements.length > 0 && (
            <div className="rounded-lg bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
              <p className="mb-1 flex items-center gap-2 font-medium"><TriangleAlert className="h-4 w-4" /> À vérifier dans le dossier</p>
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
            {signataires.length > 0 && (
              <div className="sm:col-span-6">
                <label className="label" htmlFor="fifpl-signataire_id">Responsable qui signe</label>
                <select id="fifpl-signataire_id" className="input" value={champs.signataire_id ?? ''} disabled={occupe}
                  onChange={(e) => choisirSignataire(e.target.value)}>
                  <option value="">Autre (nom saisi à la main, sans signature)</option>
                  {signataires.map((s) => (
                    <option key={s.signataire_id} value={s.signataire_id}>
                      {s.signataire}{s.a_signature || s.a_cachet_signe ? '' : ' (signature à ajouter)'}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-muted">Renseigne le nom, la fonction et la signature apposée sur le document.</p>
              </div>
            )}
            {champ('signataire', 'Je soussigné', { large: 3, aide: "Nom du responsable de l'organisme" })}
            {champ('fonction', 'Fonction', { large: 3, aide: 'Fonction exacte' })}
            {champ('organisme', "Dénomination de l'organisme", { large: 3 })}
            {champ('nda', "N° de déclaration d'activité", {
              large: 3, decimal: true,
              aide: nda.length === 11 ? '11 chiffres' : `11 chiffres attendus, ${nda.length} saisi(s)`,
            })}
          </Bloc>

          <Bloc titre="Stagiaire et formation">
            {champ('stagiaire', 'Nom et prénom du stagiaire', { large: 6 })}
            <div className="sm:col-span-6">
              <label className="label flex items-center gap-1.5" htmlFor="fifpl-intitule">
                Intitulé exact de la formation {parIA.has('intitule') && <Badge tone="info">IA</Badge>}
              </label>
              <textarea id="fifpl-intitule" rows={2} className={cn('input', parIA.has('intitule') && 'ring-1 ring-brand-500/50')}
                value={champs.intitule ?? ''} disabled={occupe} maxLength={300}
                onChange={(e) => changer('intitule', e.target.value)} />
            </div>
            {champ('date_debut', 'Date de début', { type: 'date' })}
            {champ('date_fin', 'Date de fin', { type: 'date' })}
            <div className="sm:col-span-6">
              <label className="label flex items-center gap-1.5" htmlFor="fifpl-modalite">
                Modalité {parIA.has('modalite') && <Badge tone="info">IA</Badge>}
              </label>
              <select id="fifpl-modalite" className="input" value={modalite} disabled={occupe}
                onChange={(e) => changer('modalite', e.target.value)}>
                {MODALITES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
              <p className="mt-1 text-xs text-muted">Seules les parties correspondant à la modalité sont imprimées.</p>
            </div>
          </Bloc>

          {modalite !== 'elearning' && (
            <Bloc titre="Partie 1 — présentiel" aide="Un jour entier compte 6 heures minimum, une demi-journée 3 heures minimum.">
              {champ('p1_jours', 'Nombre de jours entiers', { decimal: true })}
              {champ('p1_demi_journees', '+ Nombre de demi-journées', { decimal: true })}
              {champ('p1_heures', "Nombre total d'heures", { decimal: true })}
              {annees('p1')}
            </Bloc>
          )}

          {modalite !== 'presentiel' && (
            <Bloc titre="Partie 2 — e-learning">
              {champ('p2_heures', "Nombre total d'heures", { decimal: true })}
              {champ('p2_etapes', "Nombre d'étapes validées", { decimal: true })}
              {champ('p2_date_evaluation', "Date d'évaluation finale", { type: 'date' })}
              {annees('p2')}
            </Bloc>
          )}

          <Bloc titre="Règlement" aide="Coût pédagogique uniquement, réglé en totalité par le stagiaire.">
            {champ('montant_ht', 'Montant total HT (€)', { large: 3, decimal: true, placeholder: 'ex. 1 200,00' })}
            {champ('montant_ttc', 'Montant total TTC (€)', { large: 3, decimal: true, placeholder: 'ex. 1 302,00' })}
          </Bloc>

          <Bloc titre="Signature">
            {champ('fait_a', 'Fait à')}
            {champ('fait_le', 'Le', { type: 'date' })}
            {champ('signataire_nom', 'Nom et prénom du signataire')}
            <label className="flex items-start gap-2 text-sm text-fg sm:col-span-6">
              <input type="checkbox" className="mt-0.5" checked={champs.cachet !== 'non'} disabled={occupe}
                onChange={(e) => changer('cachet', e.target.checked ? 'oui' : 'non')} />
              <span>
                Apposer le cachet et la signature
                <span className="block text-xs text-muted">
                  {choisi?.a_signature
                    ? `Le cachet va dans le cadre « Cachet obligatoire », la signature de ${choisi.signataire} sous son nom.`
                    : choisi?.a_cachet_signe
                      ? `Le cachet signé par ${choisi.signataire} va dans le cadre « Cachet obligatoire ». Le cadre sous son nom reste vide, faute de signature seule.`
                      : `Seul le cachet est apposé : ${choisi ? `la signature de ${choisi.signataire} n'est pas enregistrée` : 'aucun responsable enregistré n\'est choisi'}. Les signatures se règlent dans Paramètres → Signataires.`}
                </span>
              </span>
            </label>
          </Bloc>
        </div>
      )}
    </Modal>
  );
}
