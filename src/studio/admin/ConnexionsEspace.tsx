// CRM › fiche d'un espace › « Connexions en un clic » (Zernio) : messageries et réseaux
// sociaux connectés par le client, et envoi par e-mail d'un lien pour qu'il les connecte lui-même.
import { useCallback, useEffect, useState } from 'react';
import { Mail, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { functionErrorMessage } from '@/lib/invokeError';
import { Badge, Button } from '@/components/ui';

type Boite = { id: string; fournisseur: string; adresse: string; nom: string; zones: string[]; a_reconnecter: boolean };
type Compte = { id: string; reseau: string; nom: string; a_reconnecter: boolean };
type Etat = { configure: boolean; boites: Boite[]; comptes: Compte[] };

const CIBLES: Record<string, string> = {
  '': 'Sa messagerie (toute adresse)', google: 'Google (Gmail, Agenda, Drive)', microsoft: 'Microsoft (Outlook, OneDrive)',
  facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', tiktok: 'TikTok',
};
const FOURNISSEURS: Record<string, string> = { google: 'Google', microsoft: 'Microsoft', imap: 'IMAP' };
const RESEAUX: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', tiktok: 'TikTok', twitter: 'X', threads: 'Threads', pinterest: 'Pinterest', googlebusiness: 'Google Business' };

async function studio<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('studio', { body });
  if (error) throw new Error(await functionErrorMessage(error));
  return data as T;
}

const echapper = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export default function ConnexionsEspace({ workspaceId, nomEspace, emailDefaut }: { workspaceId: string; nomEspace: string; emailDefaut: string }) {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [cible, setCible] = useState('');
  const [email, setEmail] = useState(emailDefaut);
  const [message, setMessage] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const charger = useCallback(async () => {
    try { setEtat(await studio<Etat>({ action: 'admin_connexions', workspace_id: workspaceId })); }
    catch (e) { setErreur(e instanceof Error ? e.message : String(e)); }
  }, [workspaceId]);
  useEffect(() => { void charger(); }, [charger]);
  useEffect(() => { setEmail(emailDefaut); }, [emailDefaut]);

  const envoyer = async () => {
    setErreur(''); setMessage(''); setEnvoi(true);
    try {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Error('Adresse e-mail invalide.');
      const { url } = await studio<{ url: string }>({
        action: 'admin_invitation', workspace_id: workspaceId, cible: cible || null, email: email.trim(), origine: window.location.origin,
      });
      const appli = cible ? CIBLES[cible] : null;
      const quoi = appli ? `votre compte ${appli}` : 'votre messagerie (e-mails, agenda, fichiers)';
      const espace = nomEspace.replace(/^Démo — /, '');
      const { error } = await supabase.functions.invoke('send-email', {
        body: {
          to: email.trim(),
          modele: true,
          subject: appli ? `Connectez ${appli} à votre Studio IA` : 'Connectez votre messagerie à votre Studio IA',
          text: `Bonjour,\n\nPour que vos agents IA puissent travailler avec ${quoi}, autorisez la connexion en un clic :\n${url}\n\nLe lien est valable 7 jours et réservé à l'espace « ${espace} ». Vos identifiants ne sont jamais transmis à Aissociate, et rien n'est envoyé ni publié sans la validation du propriétaire de l'espace, sauf les actions qu'il a choisi de rendre autonomes.\n\nL'équipe Aissociate`,
          html: `<p>Bonjour,</p><p>Pour que vos agents IA puissent travailler avec ${echapper(quoi)}, autorisez la connexion en un clic :</p>`
            + `<p><a href="${echapper(url)}" style="display:inline-block;background:#1b1713;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">Connecter ${echapper(appli ?? 'ma messagerie')}</a></p>`
            + `<p style="color:#7a6f64;font-size:13px">Lien valable 7 jours, réservé à l'espace « ${echapper(espace)} ». Vos identifiants ne sont jamais transmis à Aissociate, et rien n'est envoyé ni publié sans la validation du propriétaire de l'espace, sauf les actions qu'il a choisi de rendre autonomes.</p>`
            + '<p>L\'équipe Aissociate</p>',
        },
      });
      if (error) throw new Error(`Lien créé mais e-mail non envoyé : ${await functionErrorMessage(error)}. Lien à transmettre : ${url}`);
      setMessage(`Lien envoyé à ${email.trim()} (valable 7 jours).`);
    } catch (e) { setErreur(e instanceof Error ? e.message : String(e)); }
    finally { setEnvoi(false); }
  };

  if (!etat) return erreur ? <p className="break-all rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-600">{erreur}</p> : null;
  return (
    <section>
      <div className="mb-1 flex items-center gap-2">
        <h3 className="font-semibold text-fg">Connexions en un clic (Zernio)</h3>
        <button className="ml-auto text-muted hover:text-fg" onClick={charger} aria-label="Actualiser"><RefreshCw className="h-3.5 w-3.5" /></button>
      </div>
      {!etat.configure ? (
        <p className="text-sm text-muted">Secret ZERNIO_API_KEY non configuré sur Supabase.</p>
      ) : (
        <>
          <p className="mb-2 text-xs text-muted">
            Le client autorise lui-même ses comptes, depuis le Studio ou via le lien reçu par e-mail. Chaque compte est rattaché au profil
            Zernio de cet espace uniquement, et facturé comme un compte connecté.
          </p>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {etat.boites.length + etat.comptes.length === 0 && <span className="text-xs text-muted">Aucun compte connecté.</span>}
            {etat.boites.map((b) => (
              <Badge key={b.id} tone={b.a_reconnecter ? 'warning' : 'success'}>
                {FOURNISSEURS[b.fournisseur] ?? b.fournisseur} · {b.adresse || b.nom}{b.a_reconnecter ? ' · à reconnecter' : ''}
              </Badge>
            ))}
            {etat.comptes.map((c) => (
              <Badge key={c.id} tone={c.a_reconnecter ? 'warning' : 'success'}>
                {RESEAUX[c.reseau] ?? c.reseau} · {c.nom}{c.a_reconnecter ? ' · à reconnecter' : ''}
              </Badge>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_1.2fr_auto]">
            <select className="input" value={cible} onChange={(e) => setCible(e.target.value)}>
              {Object.entries(CIBLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <input className="input" placeholder="E-mail du client" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Button onClick={envoyer} disabled={envoi}><Mail className="mr-1 inline h-4 w-4" />{envoi ? 'Envoi…' : 'Envoyer le lien'}</Button>
          </div>
          {message && <p className="mt-2 text-sm text-emerald-600">{message}</p>}
        </>
      )}
      {erreur && <p className="mt-2 break-all rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-600">{erreur}</p>}
    </section>
  );
}
