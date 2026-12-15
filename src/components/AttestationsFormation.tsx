import { useCallback, useEffect, useMemo, useState } from 'react';
import { CircleCheck, Eye, Loader as Loader2, Send, TriangleAlert } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { functionErrorMessage } from '@/lib/invokeError';
import { Badge, Button, Field, Modal } from '@/components/ui';
import { formatDate, fullName } from '@/lib/utils';
import type {
  EmargementCreneau, EmargementSignature, QualiopiDossierDoc, SessionFormation, SessionParticipant,
} from '@/lib/database.types';
import {
  blocageSession, etatAttestation, heuresCourtes, jourLocal, messageAttestation, TYPE_ATTESTATION,
} from '../../supabase/functions/_shared/attestation';

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Props = {
  session: SessionFormation;
  participants: SessionParticipant[];
  creneaux: EmargementCreneau[];
  signatures: EmargementSignature[];
  onClose: () => void;
};

/**
 * Attestations de formation d'une session : aperçu du PDF de chaque stagiaire,
 * puis envoi par e-mail après validation. Seuls les stagiaires dont
 * l'émargement est complet peuvent être cochés ; le serveur refait le contrôle
 * au moment de l'envoi (fonction attestation-formation).
 */
export default function AttestationsFormation({ session, participants, creneaux, signatures, onClose }: Props) {
  const defaut = messageAttestation(session.titre);
  const [objet, setObjet] = useState(defaut.objet);
  const [message, setMessage] = useState(defaut.message);
  const [docs, setDocs] = useState<QualiopiDossierDoc[] | null>(null);
  const [choix, setChoix] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [bilan, setBilan] = useState<Record<string, { ok: boolean; texte: string }>>({});

  const aujourdhui = jourLocal(new Date().toISOString());
  const blocage = blocageSession(session, aujourdhui);
  const lignes = useMemo(
    () => participants.map((p) => ({ p, etat: etatAttestation(session, creneaux, signatures, p.id, aujourdhui) })),
    [participants, session, creneaux, signatures, aujourdhui],
  );

  const chargerDocs = useCallback(async () => {
    const { data, error } = await supabase.from('qualiopi_dossier_docs').select('*')
      .eq('session_id', session.id).eq('type_doc', TYPE_ATTESTATION);
    if (error) setErreur(error.message);
    const l = (data ?? []) as QualiopiDossierDoc[];
    setDocs(l);
    return l;
  }, [session.id]);
  useEffect(() => { void chargerDocs(); }, [chargerDocs]);

  const docDe = (id: string) => docs?.find((d) => d.participant_id === id);
  const envoyable = (l: typeof lignes[number]) => !l.etat.blocageEnvoi && !!l.p.email;
  // Par défaut : tous ceux qui peuvent la recevoir et ne l'ont pas encore reçue.
  const coches = choix ?? new Set(docs ? lignes.filter((l) => envoyable(l) && docDe(l.p.id)?.statut !== 'envoye').map((l) => l.p.id) : []);
  const retenus = lignes.filter((l) => coches.has(l.p.id) && envoyable(l));

  const apercu = async (p: SessionParticipant) => {
    setErreur(null);
    // Onglet ouvert dès le clic : après un appel réseau, le navigateur le bloquerait.
    const onglet = window.open('', '_blank');
    setBusy(p.id);
    try {
      let doc = docDe(p.id);
      if (!doc) {
        const { error } = await supabase.rpc('qualiopi_prepare_session', { p_session: session.id });
        if (error) throw new Error(error.message);
        doc = (await chargerDocs()).find((d) => d.participant_id === p.id);
      }
      if (!doc) throw new Error("La ligne « Attestation » du dossier Qualiopi n'a pas pu être créée.");
      const { data, error } = await supabase.functions.invoke('qualiopi-doc', { body: { docId: doc.id } });
      if (error) throw new Error(await functionErrorMessage(error));
      const r = data as { path?: string; bucket?: string; error?: string };
      if (r.error || !r.path) throw new Error(r.error ?? 'PDF non produit');
      const { data: s, error: eS } = await supabase.storage.from(r.bucket ?? 'qualiopi').createSignedUrl(r.path, 3600);
      if (eS || !s?.signedUrl) throw new Error(eS?.message ?? 'PDF illisible');
      if (onglet) onglet.location.href = s.signedUrl; else window.location.assign(s.signedUrl);
      void chargerDocs();
    } catch (e) {
      onglet?.close();
      setErreur(e instanceof Error ? e.message : 'Aperçu impossible');
    } finally {
      setBusy(null);
    }
  };

  const envoyer = async () => {
    setErreur(null);
    setBusy('envoi');
    const partis: string[] = [];
    // Un appel par stagiaire : l'échec de l'un n'empêche pas l'envoi des autres.
    for (const { p } of retenus) {
      const { data, error } = await supabase.functions.invoke('attestation-formation', {
        body: { session_id: session.id, participant_id: p.id, objet, message },
      });
      const motif = error ? await functionErrorMessage(error, 'Envoi impossible') : (data as { error?: string } | null)?.error;
      if (!motif) partis.push(p.id);
      setBilan((b) => ({ ...b, [p.id]: motif ? { ok: false, texte: motif } : { ok: true, texte: `Envoyée à ${p.email}` } }));
    }
    setChoix(new Set(retenus.map((l) => l.p.id).filter((id) => !partis.includes(id))));
    await chargerDocs();
    setBusy(null);
  };

  return (
    <Modal
      open onClose={busy === 'envoi' ? () => undefined : onClose} title="Attestations de formation" wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy === 'envoi'}>Fermer</Button>
          <Button onClick={() => void envoyer()} disabled={!!busy || retenus.length === 0 || !objet.trim() || !message.trim()}>
            {busy === 'envoi' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Valider et envoyer ({retenus.length})
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-muted">
          Session : <strong className="text-fg">{session.titre}</strong>. L'envoi s'ouvre quand l'émargement du
          stagiaire est complet. Rien ne part sans votre validation.
        </p>
        {blocage && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {majuscule(blocage)}.
          </p>
        )}
        {erreur && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-400">{erreur}</p>}
        {!blocage && lignes[0]?.etat.avertissements.map((a) => (
          <p key={a} className="text-xs text-amber-700 dark:text-amber-400">À vérifier : {a}.</p>
        ))}

        <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {lignes.map((l) => {
            const { p, etat } = l;
            const ok = envoyable(l);
            const r = bilan[p.id];
            const doc = docDe(p.id);
            const motif = blocage ? null : etat.blocageEnvoi ?? (p.email ? null : "pas d'adresse e-mail");
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <label className={`flex min-w-[240px] flex-1 items-start gap-3 ${ok ? 'cursor-pointer' : ''}`}>
                  <input type="checkbox" className="mt-1" checked={ok && coches.has(p.id)} disabled={!ok || busy === 'envoi'}
                    onChange={(e) => {
                      const n = new Set(coches);
                      if (e.target.checked) n.add(p.id); else n.delete(p.id);
                      setChoix(n);
                    }} />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-fg">{fullName(p.prenom, p.nom)}</span>
                    <span className="block text-xs text-muted">{p.email ?? 'sans e-mail'}</span>
                    {motif && <span className="block text-xs text-amber-700 dark:text-amber-400">{majuscule(motif)}</span>}
                    {!etat.blocageEnvoi && (
                      <span className="block text-xs text-muted">
                        {heuresCourtes(etat.heuresPresent)} de présence sur {heuresCourtes(etat.heuresPrevues)} · {etat.joursPresent.map((j) => formatDate(j, 'dd/MM')).join(', ')}
                      </span>
                    )}
                    {r && <span className={`block text-xs ${r.ok ? 'text-emerald-600' : 'text-red-600'}`}>{r.texte}</span>}
                  </span>
                </label>
                {etat.total > 0 && (
                  <Badge tone={etat.repondues === etat.total ? 'success' : 'warning'}>Émargement {etat.repondues}/{etat.total}</Badge>
                )}
                {doc?.statut === 'envoye' && <Badge tone="info"><CircleCheck className="mr-1 inline h-3 w-3" />Envoyée</Badge>}
                <Button variant="ghost" className="h-8 py-0 text-xs" onClick={() => void apercu(p)} disabled={!!busy || !!etat.blocageProduction}>
                  {busy === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />} Aperçu
                </Button>
              </li>
            );
          })}
        </ul>

        <Field label="Objet de l'e-mail">
          <input className="input" value={objet} onChange={(e) => setObjet(e.target.value)} />
        </Field>
        <Field label="Message" hint="« Bonjour [prénom] » et la signature de l'équipe sont ajoutés. Le PDF est joint.">
          <textarea className="input min-h-[120px]" value={message} onChange={(e) => setMessage(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
