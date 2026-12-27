import { useState } from 'react';
import { Check, Copy, Send } from 'lucide-react';
import { Badge, Button, Field } from '@/components/ui';
import { formatDate } from '@/lib/utils';
import type { Depot, Suivi } from '@/lib/audit';

type Agir = (action: string, corps?: Record<string, unknown>) => Promise<boolean>;
const ACTIONS: Record<string, string> = {
  invitation: 'Lien envoyé à', connexion: 'Connexion au dépôt', code_refuse: 'Code refusé', piece_deposee: 'Pièce déposée :', piece_retiree: 'Pièce retirée :', piece_ouverte: 'Pièce ouverte :',
  acces_revoque: 'Accès fermé pour', accord_donnees: 'Accord de sous-traitance signé le', evaluation_lancee: 'Évaluation lancée :', plafond_ia: "Plafond d'IA :", audit_valide: 'Audit clôturé',
};
const formatDateTime = (d: string) => formatDate(d, "dd/MM/yyyy 'à' HH:mm");
const ouvert = (d: Depot) => !d.revoque_le && new Date(d.expire_le) > new Date();

/** Accès du client à son dépôt : accord sur les données, invitation, révocation, journal. */
export function DepotClient({ suivi, fige, agir, lien }: { suivi: Suivi; fige: boolean; agir: Agir; lien: { url: string; envoye: boolean } | null }) {
  const { organisme } = suivi;
  const [date, setDate] = useState('');
  const [nom, setNom] = useState('');
  const [email, setEmail] = useState('');
  const [jours, setJours] = useState('30');
  const [envoi, setEnvoi] = useState(false);
  const [copie, setCopie] = useState(false);
  const faire = async (a: string, c: Record<string, unknown>) => { setEnvoi(true); const ok = await agir(a, c); setEnvoi(false); return ok; };
  const accordOk = organisme.interne || Boolean(organisme.accord_donnees_le);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <div className="space-y-6">
        {!organisme.interne && (
          <section className="card space-y-3 p-5">
            <h3 className="font-semibold text-fg">Accord de sous-traitance des données</h3>
            {organisme.accord_donnees_le ? <p className="text-sm text-muted">Signé le {formatDate(organisme.accord_donnees_le)}.</p> : (
              <>
                <p className="text-sm text-muted">Les pièces du client concernent ses stagiaires. L'accord doit être signé avant le premier dépôt.</p>
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Date de signature"><input type="date" className="input" aria-label="Date de signature" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
                  <Button disabled={!date || envoi || fige} onClick={() => void faire('accord', { date })}>Enregistrer</Button>
                </div>
              </>
            )}
          </section>
        )}
        {!fige && (
          <section className="card space-y-4 p-5">
            <div><h3 className="font-semibold text-fg">Inviter une personne</h3><p className="mt-1 text-sm text-muted">Elle reçoit un lien personnel par e-mail, puis un code à chaque connexion. Elle ne voit que les pièces attendues et ses propres dépôts.</p></div>
            <Field label="Nom" required><input className="input" aria-label="Nom" value={nom} onChange={(e) => setNom(e.target.value)} /></Field>
            <Field label="Adresse e-mail" required><input type="email" className="input" aria-label="Adresse e-mail" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Durée du lien"><select className="input" aria-label="Durée du lien" value={jours} onChange={(e) => setJours(e.target.value)}>{[7, 15, 30, 60, 90].map((j) => <option key={j} value={j}>{j} jours</option>)}</select></Field>
            <Button disabled={!accordOk || !nom.trim() || !email.trim() || envoi} onClick={() => void faire('inviter', { nom, email, jours: Number(jours) }).then((ok) => { if (ok) { setNom(''); setEmail(''); setCopie(false); } })}><Send className="h-4 w-4" /> Envoyer le lien</Button>
            {!accordOk && <p className="text-xs text-muted">Enregistrez d'abord la date de l'accord.</p>}
            {lien && (
              <div role="status" className={lien.envoye ? 'bg-emerald-500/10 p-3 text-sm text-fg' : 'bg-amber-500/10 p-3 text-sm text-fg'}>
                <p>{lien.envoye ? "L'e-mail est parti." : "L'e-mail n'est pas parti. Copiez le lien et transmettez-le vous-même."} Ce lien ne sera plus affiché ensuite.</p>
                <Button variant="secondary" className="mt-2" onClick={() => void navigator.clipboard.writeText(lien.url).then(() => setCopie(true))}>{copie ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copie ? 'Lien copié' : 'Copier le lien'}</Button>
              </div>
            )}
          </section>
        )}
        {suivi.depots.length > 0 && (
          <section className="card">
            <h3 className="border-b border-line px-5 py-3 text-sm font-semibold text-fg">Personnes invitées</h3>
            <ul className="divide-y divide-line">{suivi.depots.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <div className="min-w-0"><p className="font-medium text-fg">{d.nom}</p><p className="break-all text-xs text-muted">{d.email}</p><p className="text-xs text-muted">{d.dernier_acces_le ? `Dernière connexion le ${formatDateTime(d.dernier_acces_le)}` : 'Jamais connecté'}</p>{ouvert(d) && <p className="text-xs text-muted">Lien valable jusqu'au {formatDate(d.expire_le)}</p>}</div>
                {ouvert(d) ? <div className="flex items-center gap-2"><Badge tone="success">Ouvert</Badge>{!fige && <Button variant="ghost" disabled={envoi} onClick={() => { if (confirm(`Fermer l'accès de ${d.nom} ? Son lien ne fonctionnera plus.`)) void faire('revoquer', { depotId: d.id }); }}>Fermer l'accès</Button>}</div>
                  : <Badge tone="neutral">{d.revoque_le ? 'Fermé' : 'Expiré'}</Badge>}
              </li>
            ))}</ul>
          </section>
        )}
      </div>
      <section className="card">
        <h3 className="border-b border-line px-5 py-3 text-sm font-semibold text-fg">Journal</h3>
        {!suivi.journal.length ? <p className="px-5 py-4 text-sm text-muted">Rien pour le moment.</p> : (
          <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto">{suivi.journal.map((j) => (
            <li key={j.id} className="px-5 py-2.5 text-sm"><span className="break-words text-fg">{ACTIONS[j.action] ?? j.action} {j.action === 'accord_donnees' && j.detail ? formatDate(j.detail) : j.detail}</span><span className="block text-xs text-muted">{formatDateTime(j.created_at)}, {j.profiles ? `${j.profiles.prenom} ${j.profiles.nom}` : suivi.depots.find((d) => d.id === j.depot_id)?.nom ?? 'client'}</span></li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}
