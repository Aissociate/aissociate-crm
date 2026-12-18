import { Save, PenLine, Plus, Trash2 } from 'lucide-react';
import { Card, Button, Field } from '@/components/ui';
import { FileUpload, FileLink } from '@/components/FileUpload';
import type { SignataireCfg, Sauvegarde } from './types';

/** Responsables pouvant signer les attestations, chacun avec sa propre signature. */
export function CarteSignataires({
  signataires, setSignataires, persist, saving, savedMsg,
}: {
  signataires: SignataireCfg[];
  setSignataires: (v: SignataireCfg[]) => void;
} & Sauvegarde) {
  const changer = (id: string, v: Partial<SignataireCfg>) =>
    setSignataires(signataires.map((s) => (s.id === id ? { ...s, ...v } : s)));
  const incomplet = signataires.some((s) => !s.nom?.trim());

  return (
    <Card>
      <div className="mb-4 flex items-center gap-2">
        <PenLine className="h-5 w-5 text-brand-600" />
        <h2 className="font-semibold text-fg">Signataires</h2>
      </div>
      <p className="mb-4 text-sm text-muted">
        Responsables proposés au moment de produire une attestation FIF PL : le choix renseigne le nom, la fonction et la
        signature apposée. Images au format PNG ou JPG, fond transparent de préférence.
      </p>
      <div className="space-y-4">
        {signataires.map((s) => (
          <div key={s.id} className="space-y-3 rounded-lg border border-line p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Prénom"><input className="input" value={s.prenom ?? ''} onChange={(e) => changer(s.id, { prenom: e.target.value })} /></Field>
              <Field label="Nom"><input className="input" value={s.nom ?? ''} onChange={(e) => changer(s.id, { nom: e.target.value })} /></Field>
            </div>
            <Field label="Fonction"><input className="input" value={s.qualite ?? ''} onChange={(e) => changer(s.id, { qualite: e.target.value })} placeholder="ex. Gérant" /></Field>
            <Field label="Signature seule" hint="Placée sous le nom du signataire.">
              <div className="flex items-center gap-3">
                <FileUpload bucket="documents" onUploaded={(v) => changer(s.id, { signature_url: v })} label="Téléverser" />
                {s.signature_url && <FileLink bucket="documents" value={s.signature_url} onClear={() => changer(s.id, { signature_url: '' })} />}
              </div>
            </Field>
            <Field label="Cachet déjà signé" hint="Facultatif. Image « cachet + signature » : remplace le cachet de l'organisme pour ce signataire.">
              <div className="flex items-center gap-3">
                <FileUpload bucket="documents" onUploaded={(v) => changer(s.id, { cachet_url: v })} label="Téléverser" />
                {s.cachet_url && <FileLink bucket="documents" value={s.cachet_url} onClear={() => changer(s.id, { cachet_url: '' })} />}
              </div>
            </Field>
            <Button variant="ghost" onClick={() => setSignataires(signataires.filter((x) => x.id !== s.id))}>
              <Trash2 className="h-4 w-4" /> Retirer ce signataire
            </Button>
          </div>
        ))}
        <Button variant="secondary" onClick={() => setSignataires([...signataires, { id: crypto.randomUUID() }])}>
          <Plus className="h-4 w-4" /> Ajouter un signataire
        </Button>
        <div className="flex items-center gap-3">
          <Button onClick={() => persist('signataires', { items: signataires })} disabled={saving === 'signataires' || incomplet}
            title={incomplet ? 'Indiquez le nom de chaque signataire' : undefined}>
            <Save className="h-4 w-4" /> {saving === 'signataires' ? 'Enregistrement…' : 'Enregistrer'}
          </Button>
          {savedMsg === 'signataires' && <span className="text-sm text-emerald-600">Enregistré ✓</span>}
        </div>
      </div>
    </Card>
  );
}
