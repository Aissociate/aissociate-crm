// Enregistrement facultatif d'une visio (séance de formation ou démonstration) :
// le son de l'onglet de visio et le micro sont captés depuis le CRM, envoyés par
// morceaux, puis transcrits et résumés par le circuit des conversations
// enregistrées. Le compte-rendu est déposé sur la fiche du contact, ou sur celle
// de chaque participant quand la visio est celle d'une session.
import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Pause, Play, Loader2, TriangleAlert, CircleCheck } from 'lucide-react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import { formatDuree, visioSupportee } from '@/lib/audioRecorder';
import { traiterConversation } from '@/lib/conversation';
import { useCaptureConversation } from '@/hooks/useCaptureConversation';

type Etape = 'pret' | 'enregistrement' | 'finalisation' | 'traitement' | 'fini';

export default function EnregistrementVisio({ titre, lienVisio, contactId = null, telephone = '', sessionId = null, onTraitee }: {
  titre: string;
  lienVisio: string;
  /** Visio avec un contact (démonstration, rendez-vous) : compte-rendu sur sa fiche. */
  contactId?: string | null;
  telephone?: string;
  /** Visio d'une session : compte-rendu sur la fiche de chaque participant. */
  sessionId?: string | null;
  /** Appelé quand l'enregistrement est rangé (transcrit ou mis en attente). */
  onTraitee?: () => void;
}) {
  const capture = useCaptureConversation();
  const { secondes, niveau, enPause, erreur, setErreur, interrompu } = capture;
  const [etape, setEtape] = useState<Etape>('pret');
  const [resume, setResume] = useState<string | null>(null);
  const enCours = useRef(false);
  const terminerRef = useRef<() => Promise<void>>(async () => {});

  const demarrer = async () => {
    const id = await capture.demarrer({ contactId, telephone, titre, sessionId, lienVisio }, 'visio');
    if (id) { enCours.current = true; setResume(null); setEtape('enregistrement'); }
  };

  const terminer = async () => {
    if (!enCours.current) return;
    enCours.current = false;
    setEtape('finalisation');
    const id = await capture.terminer();
    if (!id) { setEtape('pret'); return; }
    setEtape('traitement');
    const { conversation, erreur: echec } = await traiterConversation(id);
    if (conversation?.statut === 'traitee') setResume(conversation.resume);
    else setErreur(echec ?? "Le traitement a échoué. L'audio est conservé : relancez la transcription depuis la liste des enregistrements.");
    setEtape('fini');
    onTraitee?.();
  };
  useEffect(() => { terminerRef.current = terminer; });

  // « Arrêter le partage » dans le navigateur, ou onglet de visio fermé : on clôt proprement.
  useEffect(() => { if (interrompu) void terminerRef.current(); }, [interrompu]);

  // Fermer la fenêtre ou la fiche en cours d'enregistrement : l'audio déjà capté
  // est rangé « à transcrire » plutôt que perdu.
  useEffect(() => {
    const avertir = (e: BeforeUnloadEvent) => { if (enCours.current) e.preventDefault(); };
    window.addEventListener('beforeunload', avertir);
    return () => {
      window.removeEventListener('beforeunload', avertir);
      if (enCours.current) { enCours.current = false; void capture.terminer(); }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!visioSupportee()) {
    return <p className="text-xs text-muted">Enregistrement de la visio : disponible dans Chrome ou Edge, sur ordinateur.</p>;
  }

  return (
    <div className="rounded-lg border border-line bg-surface-2 p-3">
      {erreur && (
        <p className="mb-2 flex items-start gap-2 text-sm text-red-600 dark:text-red-400">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {erreur}
        </p>
      )}

      {(etape === 'pret' || etape === 'fini') && (
        <>
          {etape === 'fini' && resume && (
            <p className="mb-2 flex items-start gap-2 text-sm text-fg">
              <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <span className="whitespace-pre-line">{resume}</span>
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => void demarrer()}>
              <Mic className="h-4 w-4" /> {etape === 'fini' ? 'Enregistrer à nouveau' : 'Enregistrer et transcrire la visio'}
            </Button>
            <p className="min-w-0 flex-1 text-xs text-muted">
              Facultatif. Ouvrez d'abord la visio, puis choisissez son onglet et cochez « Partager aussi l'audio de l'onglet ».
              Seul le son est enregistré. Prévenez les participants et recueillez leur accord avant de commencer.
            </p>
          </div>
        </>
      )}

      {(etape === 'enregistrement' || etape === 'finalisation') && (
        <div className="flex items-center gap-3">
          <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', enPause ? 'bg-amber-500' : 'animate-pulse bg-red-500')} />
          <p className="font-mono text-lg font-semibold tabular-nums text-fg">{formatDuree(secondes)}</p>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface">
            <div className={cn('h-full rounded-full transition-[width] duration-100', enPause ? 'bg-amber-500' : 'bg-brand-500')}
              style={{ width: `${Math.round(niveau * 100)}%` }} />
          </div>
          {etape === 'enregistrement' ? (
            <>
              <Button variant="secondary" onClick={capture.basculerPause} title={enPause ? 'Reprendre' : 'Pause'}>
                {enPause ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </Button>
              <Button variant="danger" onClick={() => void terminer()}><Square className="h-4 w-4" /> Terminer</Button>
            </>
          ) : (
            <span className="flex items-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin" /> Envoi de l'audio…</span>
          )}
        </div>
      )}
      {etape === 'enregistrement' && (
        <p className="mt-2 text-xs text-muted">Gardez cette fenêtre ouverte pendant la visio : la fermer arrête l'enregistrement (ce qui est déjà capté reste rangé).</p>
      )}

      {etape === 'traitement' && (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin text-brand-500" />
          Transcription et compte-rendu en cours (environ une minute pour dix minutes de visio). Vous pouvez continuer à travailler : le compte-rendu sera déposé sur {sessionId ? 'la fiche de chaque participant' : 'la fiche du contact'}.
        </p>
      )}
    </div>
  );
}
