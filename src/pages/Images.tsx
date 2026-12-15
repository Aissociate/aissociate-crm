// Espace d'images : PNG et JPG à adresse publique permanente, pour les couvertures,
// visuels de réseaux sociaux, en-têtes de devis… (voir lib/images.ts).
import { useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, Search, Trash2, Upload } from 'lucide-react';
import { useCollection } from '@/hooks/useCollection';
import { useAuth } from '@/contexts/AuthContext';
import { PageHeader, Button, EmptyState, Spinner } from '@/components/ui';
import { cheminDepuisUrl, deposerImage, estImagePublique, supprimerImage } from '@/lib/images';
import { formatDate, cn } from '@/lib/utils';
import type { Document } from '@/lib/database.types';

export default function Images() {
  const { isManager, session } = useAuth();
  const { data, loading, refresh } = useCollection<Document>('documents', {
    orderBy: { column: 'created_at', ascending: false },
  });
  const champ = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [envoi, setEnvoi] = useState<{ fait: number; total: number } | null>(null);
  const [survol, setSurvol] = useState(false);
  const [copie, setCopie] = useState<string | null>(null);
  const [suppression, setSuppression] = useState<string | null>(null);
  const [erreurs, setErreurs] = useState<string[]>([]);

  const deposer = async (fichiers: File[]) => {
    if (!isManager || envoi || !fichiers.length) return;
    const echecs: string[] = [];
    setErreurs([]);
    for (let i = 0; i < fichiers.length; i++) {
      setEnvoi({ fait: i, total: fichiers.length });
      const f = fichiers[i];
      const e = await deposerImage(f, session?.user.id).catch((x) => (x instanceof Error ? x.message : 'envoi impossible'));
      if (e) echecs.push(`${f.name} : ${e}`);
    }
    setEnvoi(null);
    setErreurs(echecs);
    void refresh();
  };

  const copier = async (d: Document) => {
    const url = d.fichier_url as string;
    try { await navigator.clipboard.writeText(url); setCopie(d.id); setTimeout(() => setCopie(null), 1500); }
    catch { prompt("Adresse de l'image :", url); }
  };

  const supprimer = async (d: Document) => {
    if (!confirm(`Supprimer définitivement « ${d.titre} » ?\n\nSon lien cessera de fonctionner partout où il est utilisé.`)) return;
    setSuppression(d.id);
    const e = await supprimerImage(d).catch((x) => (x instanceof Error ? x.message : 'suppression impossible'));
    setSuppression(null);
    setErreurs(e ? [`${d.titre} : ${e}`] : []);
    void refresh();
  };

  const images = data.filter((d) => estImagePublique(d.fichier_url)
    && `${d.titre} ${(d.tags ?? []).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div
      onDragOver={(e) => { if (isManager) { e.preventDefault(); setSurvol(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSurvol(false); }}
      onDrop={(e) => { if (isManager) { e.preventDefault(); setSurvol(false); void deposer([...e.dataTransfer.files]); } }}
    >
      <PageHeader
        title="Images"
        subtitle="Couvertures, visuels, logos : chaque image a une adresse https permanente"
        actions={isManager && (
          <Button onClick={() => champ.current?.click()} disabled={!!envoi}>
            {envoi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {envoi ? `Envoi ${envoi.fait + 1} sur ${envoi.total}…` : 'Ajouter des images'}
          </Button>
        )}
      />
      <input ref={champ} type="file" accept="image/png,image/jpeg" multiple hidden
        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void deposer(f); }} />

      <p className={cn('mb-4 border border-dashed px-4 py-3 text-sm', survol ? 'border-brand-500 bg-brand-500/10 text-fg' : 'border-line text-muted')}>
        {isManager && 'Glissez vos fichiers PNG ou JPG ici (10 Mo maximum par image). '}
        Toute personne qui a le lien peut voir l'image, sans se connecter : n'y mettez rien de confidentiel.
      </p>

      {erreurs.length > 0 && (
        <ul role="alert" className="mb-4 space-y-1 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">
          {erreurs.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}

      <div className="relative mb-4 max-w-md">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted" />
        <input className="input !pl-9" placeholder="Rechercher une image…" aria-label="Rechercher une image" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Spinner className="h-7 w-7" /></div>
      ) : images.length === 0 ? (
        <EmptyState title="Aucune image" message={q ? 'Aucune image ne correspond à cette recherche.' : undefined} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {images.map((d) => (
            <div key={d.id} className="flex flex-col border border-line bg-surface">
              {/* Gris moyen : un logo blanc ou foncé à fond transparent reste visible. */}
              <div className="flex h-44 items-center justify-center bg-neutral-400 p-3">
                <img src={d.fichier_url as string} alt={d.titre} loading="lazy" className="max-h-full max-w-full object-contain" />
              </div>
              <div className="flex flex-1 flex-col gap-2 p-3">
                <div className="flex-1">
                  <p className="break-words text-sm font-medium text-fg">{d.titre}</p>
                  <p className="text-xs text-muted">{formatDate(d.created_at)}</p>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="secondary" className="h-8 flex-1 whitespace-nowrap !px-2 py-0 text-xs" onClick={() => void copier(d)}>
                    {copie === d.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copie === d.id ? 'Lien copié' : 'Copier le lien'}
                  </Button>
                  <a href={d.fichier_url as string} target="_blank" rel="noreferrer" title="Ouvrir l'image" aria-label={`Ouvrir ${d.titre}`} className="p-1.5 text-muted hover:text-brand-600"><ExternalLink className="h-4 w-4" /></a>
                  {/* Logos de la marque et images liées ailleurs : gérés dans l'espace documentaire. */}
                  {isManager && cheminDepuisUrl(d.fichier_url) && (
                    <button onClick={() => void supprimer(d)} disabled={suppression === d.id} title="Supprimer" aria-label={`Supprimer ${d.titre}`} className="p-1.5 text-muted hover:text-red-600 disabled:opacity-50"><Trash2 className="h-4 w-4" /></button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
