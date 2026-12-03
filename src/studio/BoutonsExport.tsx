// Boutons « Word », « PDF », « Excel » et « CSV » sous une réponse d'agent ou un contenu gardé.
// « Excel » et « CSV » n'apparaissent que si le contenu comporte au moins un tableau.
import { useMemo, useState } from 'react';
import { FileDown, Loader2 } from 'lucide-react';
import { aTableaux, exporterCsv, exporterExcel, exporterPdf, exporterWord, type Source } from './exports';
import { cx } from './composants';

type Format = 'word' | 'pdf' | 'excel' | 'csv';
const EXPORTS: Record<Format, { lancer: (s: Source) => Promise<void>; titre: string }> = {
  word: { lancer: exporterWord, titre: 'Télécharger en Word (.docx), avec votre papier à en-tête' },
  pdf: { lancer: exporterPdf, titre: 'Enregistrer en PDF, avec votre papier à en-tête' },
  excel: { lancer: exporterExcel, titre: 'Télécharger les tableaux en Excel (.xlsx), une feuille par tableau' },
  csv: { lancer: exporterCsv, titre: "Télécharger les tableaux en CSV (s'ouvre dans Excel, s'importe dans vos logiciels), un fichier par tableau" },
};

export default function BoutonsExport({ source, className }: { source: Source; className?: string }) {
  const [enCours, setEnCours] = useState<'' | Format>('');
  const [erreur, setErreur] = useState('');
  const tableaux = useMemo(() => aTableaux(source.contenu), [source.contenu]);

  const lancer = async (format: Format) => {
    setEnCours(format); setErreur('');
    try { await EXPORTS[format].lancer(source); }
    catch (e) { setErreur(e instanceof Error ? e.message : 'Export impossible'); }
    finally { setEnCours(''); }
  };

  const bouton = (format: Format, libelle: string) => (
    <button type="button" onClick={() => void lancer(format)} disabled={Boolean(enCours)}
      title={EXPORTS[format].titre}
      className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs hover:bg-neutral-100 hover:text-neutral-700 disabled:opacity-60">
      {enCours === format ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />} {libelle}
    </button>
  );

  return (
    <span className={cx('inline-flex items-center gap-0.5', className)}>
      {bouton('word', 'Word')}
      {bouton('pdf', 'PDF')}
      {tableaux && bouton('excel', 'Excel')}
      {tableaux && bouton('csv', 'CSV')}
      {erreur && <span className="text-xs text-red-600" role="alert">{erreur}</span>}
    </span>
  );
}
