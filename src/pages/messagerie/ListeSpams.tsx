import { useState } from 'react';
import { ChevronDown, ChevronRight, MailCheck, Paperclip, ShieldAlert, Trash2 } from 'lucide-react';
import { Badge, TONE_TILE } from '@/components/ui';
import { formatDate, cn } from '@/lib/utils';
import type { EmailSpam } from '@/lib/database.types';

/**
 * Vue « Spams » : les messages que le serveur a classés en indésirables. Le texte est affiché
 * brut, sans lien cliquable, et les pièces jointes ne s'ouvrent pas tant que le message n'a pas
 * été remis dans la messagerie.
 */
export function ListeSpams({
  spams, selection, basculer, nomContact, recuperer, remove,
}: {
  spams: EmailSpam[];
  selection: Set<string>;
  basculer: (id: string) => void;
  nomContact: (id: string | null) => string | null;
  recuperer: (ids: string[]) => Promise<void>;
  remove: (ids: string[]) => Promise<void>;
}) {
  const [ouvertId, setOuvertId] = useState<string | null>(null);

  return (
    <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
      {spams.map((e) => {
        const ouvert = ouvertId === e.id;
        const contact = nomContact(e.contact_id);
        return (
          <div key={e.id} className={selection.has(e.id) ? 'bg-brand-500/5' : ''}>
            <div className="flex items-start gap-2.5 p-3">
              <input type="checkbox" className="mt-2 shrink-0" checked={selection.has(e.id)} title="Sélectionner ce message" onChange={() => basculer(e.id)} />
              <button onClick={() => setOuvertId(ouvert ? null : e.id)} aria-expanded={ouvert} className="flex min-w-0 flex-1 items-start gap-3 text-left">
                <div className={cn('mt-0.5 shrink-0 rounded-full p-2', TONE_TILE.warning)}><ShieldAlert className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-medium text-fg">{e.sujet || '(sans objet)'}</p>
                    {!!e.attachments?.length && <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted" />}
                    <span className="ml-auto shrink-0 text-xs text-muted">{formatDate(e.sent_at ?? e.created_at, 'dd/MM/yyyy HH:mm')}</span>
                    {ouvert ? <ChevronDown className="h-4 w-4 shrink-0 text-muted" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted" />}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted">De {e.expediteur ?? '—'}</p>
                  {contact && <div className="mt-1.5 text-xs"><Badge tone="brand">Adresse d'un contact · {contact}</Badge></div>}
                </div>
              </button>
              <button onClick={() => void remove([e.id])} title="Supprimer ce message" className="shrink-0 rounded p-1.5 text-muted hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
            </div>
            <div className="px-3 pb-3 pl-[5.25rem]">
              <button onClick={() => void recuperer([e.id])} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-fg hover:bg-surface-2">
                <MailCheck className="h-3.5 w-3.5" /> Ce n'est pas un spam
              </button>
            </div>
            {ouvert && (
              <div className="border-t border-line bg-surface-2/40 p-3">
                {e.corps
                  ? <p className="max-h-[28rem] overflow-y-auto whitespace-pre-wrap break-words text-sm text-fg">{e.corps}</p>
                  : <p className="text-sm text-muted">(message vide)</p>}
                {!!e.attachments?.length && (
                  <p className="mt-2 text-xs text-muted">
                    Pièces jointes, à ouvrir après récupération du message : {e.attachments.map((a) => a.filename).join(', ')}
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
