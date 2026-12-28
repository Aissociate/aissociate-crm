import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { Button, Field, Modal } from '@/components/ui';
import { fullName } from '@/lib/utils';
import { linkifyHtml } from '@/lib/linkify';
import { journaliserEnvoi } from '@/lib/journalEmail';
import { invitationVisio, lireAdresses, personnaliser } from '@/lib/invitationVisio';
import { buildSignatureHtml, type OrganismeInfo, type SignatureCfg } from '@/lib/signature';
import type { Contact, SessionParticipant } from '@/lib/database.types';
import { alertesControle, envoyerControle } from '@/lib/controleEnvoi';

type Destinataire = { email: string; prenom: string | null; contactId: string | null };

/**
 * Envoi du lien de visio d'une session. Un e-mail distinct part à chaque
 * personne : les participants ne voient pas les adresses des autres, et chaque
 * envoi est rangé sur la bonne fiche contact.
 * À monter à l'ouverture : le message proposé est celui de la session à cet instant.
 */
export default function EnvoiVisioMail({ session, participants, contacts, onClose }: {
  session: { titre: string; debut: string; fin?: string; lien: string };
  participants: SessionParticipant[];
  contacts: Contact[];
  onClose: () => void;
}) {
  const { session: auth, profile } = useAuth();
  const [message, setMessage] = useState(() => invitationVisio(session));
  const [autres, setAutres] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [bilan, setBilan] = useState<{ envoyes: string[]; echecs: string[]; avertissements: string[] } | null>(null);
  const [reglages, setReglages] = useState<{ from: string | null; organisme: OrganismeInfo | null; signature: SignatureCfg | null }>(
    { from: null, organisme: null, signature: null });

  const adresseDe = (p: SessionParticipant) =>
    (p.email?.trim() || contacts.find((c) => c.id === p.contact_id)?.email?.trim() || '').toLowerCase();
  const [choisis, setChoisis] = useState(() =>
    new Set(participants.filter((p) => p.statut !== 'annule' && adresseDe(p)).map((p) => p.id)));
  const basculer = (id: string) => setChoisis((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  useEffect(() => {
    void supabase.from('parametres').select('cle, valeur').in('cle', ['smtp', 'organisme', 'email_signature']).then(({ data }) => {
      const lire = (cle: string) => (data ?? []).find((r) => r.cle === cle)?.valeur ?? null;
      setReglages({
        from: (lire('smtp') as { from?: string } | null)?.from ?? null,
        organisme: lire('organisme') as OrganismeInfo | null,
        signature: lire('email_signature') as SignatureCfg | null,
      });
    });
  }, []);

  const { valides, invalides } = lireAdresses(autres);
  // Une même adresse ne reçoit qu'un message, même cochée et saisie à la main.
  const parAdresse = new Map<string, Destinataire>();
  for (const p of participants) {
    const email = adresseDe(p);
    if (choisis.has(p.id) && email && !parAdresse.has(email)) parAdresse.set(email, { email, prenom: p.prenom, contactId: p.contact_id });
  }
  for (const email of valides) {
    if (parAdresse.has(email)) continue;
    const c = contacts.find((x) => [x.email, x.email2, x.email3].some((e) => e?.trim().toLowerCase() === email));
    parAdresse.set(email, { email, prenom: c?.prenom ?? null, contactId: c?.id ?? null });
  }
  const destinataires = [...parAdresse.values()];
  const lienAbsent = !message.corps.includes(session.lien);

  const envoyer = async () => {
    setEnvoi(true);
    setBilan(null);
    const envoyes: string[] = [], echecs: string[] = [], avertissements: string[] = [];
    const signature = buildSignatureHtml(reglages.signature, reglages.organisme, profile);
    for (const d of destinataires) {
      const texte = personnaliser(message.corps, d.prenom);
      const { erreur, data } = await envoyerControle('send-email', {
        to: d.email, subject: message.sujet, html: linkifyHtml(texte) + signature, text: texte, contact_id: d.contactId,
      });
      if (erreur) { echecs.push(`${d.email} : ${erreur}`); continue; }
      envoyes.push(d.email);
      const alertes = alertesControle(data);
      if (alertes) avertissements.push(`${d.email} : envoyé. ${alertes}`);
      const nonTrace = await journaliserEnvoi({
        destinataire: d.email, sujet: message.sujet, corps: texte,
        expediteur: reglages.from ?? profile?.email ?? null, ownerId: auth?.user.id ?? null, contactId: d.contactId,
      });
      if (nonTrace) avertissements.push(`${d.email} : envoyé, mais absent de la Messagerie (${nonTrace})`);
    }
    // Les adresses servies sont décochées : un nouvel essai ne vise que les échecs.
    setChoisis((s) => new Set(participants.filter((p) => s.has(p.id) && !envoyes.includes(adresseDe(p))).map((p) => p.id)));
    setAutres([...valides.filter((a) => !envoyes.includes(a)), ...invalides].join(', '));
    setBilan({ envoyes, echecs, avertissements });
    setEnvoi(false);
  };

  const fermer = () => { if (!envoi) onClose(); };

  return (
    <Modal open onClose={fermer} title="Envoyer le lien de visio"
      footer={
        <>
          <Button variant="secondary" onClick={fermer} disabled={envoi}>Fermer</Button>
          <Button onClick={() => void envoyer()}
            disabled={envoi || !destinataires.length || invalides.length > 0 || !message.sujet.trim() || lienAbsent}>
            <Send className="h-4 w-4" /> {envoi ? 'Envoi…' : destinataires.length ? `Envoyer (${destinataires.length})` : 'Envoyer'}
          </Button>
        </>
      }>
      <div className="space-y-4">
        <Field label="Participants" hint="Chacun reçoit son propre e-mail, sans voir les adresses des autres.">
          {participants.length === 0 ? <p className="text-sm text-muted">Aucun participant inscrit : saisissez une adresse ci-dessous.</p> : (
            <ul className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
              {participants.map((p) => {
                const email = adresseDe(p);
                return (
                  <li key={p.id}>
                    <label className={`flex items-center gap-2 px-1 py-1 text-sm ${email ? 'cursor-pointer' : 'opacity-60'}`}>
                      <input type="checkbox" checked={choisis.has(p.id)} disabled={!email || envoi} onChange={() => basculer(p.id)} />
                      <span className="min-w-0 truncate text-fg">{fullName(p.prenom, p.nom)}
                        <span className="text-muted"> · {email || 'pas d\'adresse e-mail'}{p.statut === 'annule' && ' · annulé'}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </Field>
        <Field label="Autres adresses" hint={invalides.length ? `Adresse invalide : ${invalides.join(', ')}` : 'Facultatif, séparées par des virgules (le formateur, par exemple).'}>
          <input className="input" value={autres} disabled={envoi} onChange={(e) => setAutres(e.target.value)} />
        </Field>
        <Field label="Sujet" required>
          <input className="input" value={message.sujet} disabled={envoi} onChange={(e) => setMessage({ ...message, sujet: e.target.value })} />
        </Field>
        <Field label="Message" hint={lienAbsent ? 'Le lien de la visio ne figure plus dans le message : remettez-le pour envoyer.' : '{{prenom}} est remplacé par le prénom de chacun. Votre signature est ajoutée à la fin.'}>
          <textarea className="input" rows={11} value={message.corps} disabled={envoi} onChange={(e) => setMessage({ ...message, corps: e.target.value })} />
        </Field>
        {bilan && (
          <div role="status" className="space-y-1 text-sm">
            {bilan.envoyes.length > 0 && <p className="text-emerald-600 dark:text-emerald-400">Envoyé à {bilan.envoyes.join(', ')}.</p>}
            {bilan.echecs.map((e) => <p key={e} className="text-red-600 dark:text-red-400">Non envoyé — {e}</p>)}
            {bilan.avertissements.map((e) => <p key={e} className="text-amber-700 dark:text-amber-400">{e}</p>)}
          </div>
        )}
      </div>
    </Modal>
  );
}
