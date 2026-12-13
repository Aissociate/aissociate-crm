import { useState } from 'react';
import { Video, Copy, Check, ExternalLink, RefreshCw, ClipboardList, Forward } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui';
import { fullName } from '@/lib/utils';
import { genererLienVisio, lienVisioValide } from '@/lib/visio';
import EnregistrementVisio from '@/components/EnregistrementVisio';
import type { Contact } from '@/lib/database.types';
import { titreSection } from './outils';
import { DemosContact } from '@/components/DemosVisio';
import { DEMANDE_PREPARER_RDV, DEMANDE_SUITE_RDV, demanderAssistant } from '@/lib/assistantContact';

/**
 * Visio avec le contact (démonstration, rendez-vous à distance) : une salle
 * Jitsi Meet à son nom, à lui envoyer, et l'enregistrement facultatif de
 * l'échange — transcrit puis résumé dans sa fiche, comme les appels.
 * À monter avec `key={c.id}` : le lien affiché est celui du contact au montage.
 */
export function VisioContact({ c, onEnregistree }: { c: Contact; onEnregistree: () => void }) {
  const [lien, setLien] = useState<string | null>(lienVisioValide(c.lien_visio));
  const [copie, setCopie] = useState(false);
  const [occupe, setOccupe] = useState(false);

  const nom = fullName(c.prenom, c.nom);
  const creer = async () => {
    setOccupe(true);
    const nouveau = genererLienVisio(nom);
    const { error } = await supabase.from('contacts').update({ lien_visio: nouveau }).eq('id', c.id);
    setOccupe(false);
    if (error) { alert(error.message); return; }
    setLien(nouveau);
  };
  const copier = async () => {
    if (!lien) return;
    try { await navigator.clipboard.writeText(lien); setCopie(true); setTimeout(() => setCopie(false), 1500); }
    catch { alert(lien); }
  };

  return (
    <section>
      <div className="mb-2 flex items-center gap-2"><Video className="h-4 w-4 text-muted" /><h3 className={titreSection}>Visio</h3></div>
      {!lien ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={() => void creer()} disabled={occupe}><Video className="h-4 w-4" /> Créer une salle de visio</Button>
          <p className="min-w-0 flex-1 text-xs text-muted">Un lien Jitsi Meet à envoyer au contact pour une démonstration ou un rendez-vous à distance.</p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <input className="input min-w-0 flex-1 text-sm" readOnly value={lien} onFocus={(e) => e.target.select()} />
            <Button variant="secondary" onClick={() => void copier()} title="Copier le lien">
              {copie ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />} {copie ? 'Copié' : 'Copier'}
            </Button>
            <a href={lien} target="_blank" rel="noopener noreferrer" className="btn-secondary" title="Ouvrir la salle dans un nouvel onglet">
              <ExternalLink className="h-4 w-4" /> Ouvrir
            </a>
            <Button variant="ghost" disabled={occupe} title="Générer un nouveau lien"
              onClick={() => { if (confirm('Générer un nouveau lien ? L\'ancien ne sera plus celui du contact : pensez à lui renvoyer le nouveau.')) void creer(); }}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
          <EnregistrementVisio titre={`Visio avec ${nom}`} lienVisio={lien} contactId={c.id} telephone={c.telephone ?? ''} onTraitee={onEnregistree} />
        </div>
      )}
      <DemosContact contactId={c.id} onChange={onEnregistree} />
      {/* L'assistant prépare le rendez-vous, puis propose la suite : rien n'est écrit sans validation. */}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => demanderAssistant(c.id, DEMANDE_PREPARER_RDV)} title="Fiche de préparation : besoin, échanges, objections, questions à poser">
          <ClipboardList className="h-4 w-4" /> Préparer le rendez-vous
        </Button>
        <Button variant="secondary" onClick={() => demanderAssistant(c.id, DEMANDE_SUITE_RDV)} title="Mise à jour de la fiche, prochaine action et e-mail de suivi, à valider">
          <Forward className="h-4 w-4" /> Suite à donner
        </Button>
      </div>
    </section>
  );
}
