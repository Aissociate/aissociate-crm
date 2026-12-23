import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FORMATS } from '@/lib/audit';

/** Dépôt par glisser-déposer, choix de fichiers, photo ou collage (Ctrl+V) d'une capture d'écran. */
export function ZoneDepot({ avance, onFichiers }: { avance: string | null; onFichiers: (f: File[]) => void }) {
  const [survol, setSurvol] = useState(false);
  const fichiers = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const occupe = avance !== null;

  useEffect(() => {
    const coller = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])];
      if (occupe || !f.length) return;
      e.preventDefault();
      // Les captures collées s'appellent toutes « image.png » : l'heure les distingue.
      const heure = new Date().toLocaleString('fr-FR').replace(/[/:]/g, '-');
      onFichiers(f.map((x, i) => (x.name === 'image.png' ? new File([x], `Capture ${heure}${i ? ` ${i + 1}` : ''}.png`, { type: x.type }) : x)));
    };
    document.addEventListener('paste', coller);
    return () => document.removeEventListener('paste', coller);
  }, [occupe, onFichiers]);

  const choisir = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = [...(e.target.files ?? [])];
    e.target.value = '';
    if (f.length) onFichiers(f);
  };
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setSurvol(true); }} onDragLeave={() => setSurvol(false)}
      onDrop={(e) => { e.preventDefault(); setSurvol(false); if (!occupe) onFichiers([...e.dataTransfer.files]); }}
      className={cn('border-2 border-dashed px-4 py-6 text-center', survol ? 'border-brand-500 bg-brand-500/10' : 'border-line')}
    >
      {occupe ? (
        <p role="status" className="flex items-center justify-center gap-2 text-sm text-fg"><Loader2 className="h-4 w-4 shrink-0 animate-spin" /> <span className="min-w-0 break-words">{avance}</span></p>
      ) : (
        <>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="btn-primary" onClick={() => fichiers.current?.click()}><Upload className="h-4 w-4" /> Choisir des fichiers</button>
            <button type="button" className="btn-secondary" onClick={() => photo.current?.click()}><Camera className="h-4 w-4" /> Prendre une photo</button>
          </div>
          <p className="mt-3 text-sm text-muted">Vous pouvez aussi glisser des fichiers ici ou coller une capture d'écran avec Ctrl+V.</p>
          <p className="mt-1 text-xs text-muted">PDF, Word, Excel, PowerPoint, texte, images ou ZIP, 15 Mo au plus par fichier</p>
        </>
      )}
      <input ref={fichiers} type="file" multiple accept={FORMATS} onChange={choisir} className="hidden" aria-label="Fichiers à déposer" />
      <input ref={photo} type="file" accept="image/jpeg,image/png" capture="environment" onChange={choisir} className="hidden" aria-label="Photo à déposer" />
    </div>
  );
}
