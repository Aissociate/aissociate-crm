import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, LogOut, Trash2 } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { ZoneDepot } from '@/components/audit/ZoneDepot';
import { appelDepot, envoyerFichiers, ErreurAudit, messageDe, taille } from '@/lib/audit';

type Liste = {
  organisme: string; nom: string; expire_le: string; retrait_possible: boolean;
  demandes: { numero: number; critere: number; intitule: string; preuves: string; recu: boolean }[];
  pieces: { id: string; nom: string; taille: number; indicateurs: number[]; a_remplacer: string | null; created_at: string }[];
};
// sessionStorage : la session s'oublie à la fermeture de l'onglet, utile sur un poste partagé.
const CLE = 'depot-audit-session';
const jour = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Dépôt sécurisé des pièces d'un audit blanc : page publique, sans compte.
 * Lien personnel (jeton après le « # »), puis code reçu par e-mail.
 */
export default function DepotAudit() {
  const [jeton] = useState(() => window.location.hash.slice(1));
  const [session, setSession] = useState<string | null>(() => sessionStorage.getItem(CLE));
  const [email, setEmail] = useState<string | null>(null);
  const [donnees, setDonnees] = useState<Liste | null>(null);
  const [codeEnvoye, setCodeEnvoye] = useState(false);
  const [code, setCode] = useState('');
  const [ferme, setFerme] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [avance, setAvance] = useState<string | null>(null);
  const [cible, setCible] = useState('');

  useEffect(() => {
    document.title = 'Dépôt de pièces | Aissociate';
    const meta = document.createElement('meta');
    meta.name = 'robots'; meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => { meta.remove(); };
  }, []);

  const oublier = useCallback(() => { sessionStorage.removeItem(CLE); setSession(null); setDonnees(null); setCodeEnvoye(false); setCode(''); }, []);
  const echec = useCallback((e: unknown) => {
    if (e instanceof ErreurAudit && e.code === 'lien') { oublier(); setFerme(true); return; }
    if (e instanceof ErreurAudit && e.code === 'session') oublier();
    setErreur(messageDe(e));
  }, [oublier]);

  useEffect(() => {
    void (async () => {
      try {
        setEmail((await appelDepot<{ email: string }>('etat', { jeton })).email);
        const s = sessionStorage.getItem(CLE);
        if (s) setDonnees(await appelDepot<Liste>('liste', { jeton, session: s }));
      } catch (e) {
        // Session finie au retour sur la page : on redemande un code, sans message d'erreur.
        if (e instanceof ErreurAudit && e.code === 'session') oublier(); else echec(e);
      }
    })();
  }, [jeton, echec, oublier]);

  const faire = async (f: () => Promise<void>) => { setEnvoi(true); setErreur(null); setInfo(null); try { await f(); } catch (e) { echec(e); } setEnvoi(false); };
  const demanderCode = () => faire(async () => {
    const r = await appelDepot<{ email: string; minutes: number }>('code', { jeton });
    setCodeEnvoye(true); setCode(''); setInfo(`Code envoyé à ${r.email}, valable ${r.minutes} minutes.`);
  });
  const entrer = () => faire(async () => {
    const { session: s, ...liste } = await appelDepot<Liste & { session: string }>('entrer', { jeton, code });
    sessionStorage.setItem(CLE, s); setSession(s); setDonnees(liste);
  });
  const deposer = async (f: File[]) => {
    setErreur(null); setInfo(null); setAvance('Préparation');
    try {
      const refus = await envoyerFichiers(f, { fonction: 'audit-depot', champs: { indicateur: cible }, entetes: { 'x-depot-jeton': jeton, 'x-depot-session': session ?? '' } }, setAvance);
      setDonnees(await appelDepot<Liste>('liste', { jeton, session }));
      if (refus.length) setErreur(refus.join(' ')); else setInfo('Vos pièces sont bien reçues.');
    } catch (e) { echec(e); }
    setAvance(null);
  };

  const messages = (
    <>
      {info && <p role="status" className="mt-4 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{info}</p>}
      {erreur && <p role="alert" className="mt-4 bg-red-50 px-3 py-2 text-sm text-red-700">{erreur}</p>}
    </>
  );
  const recus = donnees?.demandes.filter((d) => d.recu).length ?? 0;

  return (
    <div className="theme-clair min-h-screen bg-[#F2ECE4] font-sans text-neutral-900">
      <header className="border-b border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
          <Logo size="sm" fond="clair" />
          {donnees && <button type="button" className="flex items-center gap-1.5 text-sm text-neutral-600 hover:text-neutral-900" onClick={() => void faire(async () => { await appelDepot('sortir', { jeton, session }); oublier(); })}><LogOut className="h-4 w-4" /> Quitter</button>}
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10">
        {ferme ? (
          <div className="bg-white p-6 sm:p-8"><h1 className="text-xl font-semibold">Ce lien n'est plus valable</h1><p className="mt-2 text-sm text-neutral-600">Demandez-en un nouveau à votre interlocuteur chez Aissociate.</p></div>
        ) : !donnees ? (
          <div className="mx-auto max-w-md bg-white p-6 sm:p-8">
            <h1 className="text-2xl font-semibold tracking-tight">Dépôt de vos pièces</h1>
            {!email ? (!erreur && <p className="mt-4 flex items-center gap-2 text-sm text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> Chargement</p>) : (
              <>
                <p className="mt-2 text-sm text-neutral-600">Pour protéger vos documents, nous envoyons un code à {email}.</p>
                {codeEnvoye && (
                  <form className="mt-6" onSubmit={(e) => { e.preventDefault(); void entrer(); }}>
                    <label className="block text-sm font-medium">Code à 6 chiffres
                      <input autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" className="mt-1 w-full border border-neutral-300 px-3 py-2 text-center text-2xl tracking-[0.4em] outline-none focus:border-orange-500" />
                    </label>
                    <button type="submit" disabled={envoi || code.length < 6} className="btn-primary mt-4 w-full justify-center">Ouvrir mon dépôt</button>
                  </form>
                )}
                <button type="button" disabled={envoi} onClick={() => void demanderCode()} className={codeEnvoye ? 'mt-4 w-full text-sm text-neutral-600 underline' : 'btn-primary mt-6 w-full justify-center'}>{codeEnvoye ? 'Renvoyer un code' : 'Recevoir mon code'}</button>
              </>
            )}
            {messages}
          </div>
        ) : (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Audit blanc de {donnees.organisme}</h1>
            <p className="mt-1 text-sm text-neutral-600">Bonjour {donnees.nom}. Votre dépôt est ouvert jusqu'au {jour(donnees.expire_le)}.</p>
            <section className="mt-6 bg-white p-5 sm:p-6">
              <p className="border-l-4 border-orange-500 bg-orange-50 px-4 py-3 text-sm">Avant d'envoyer une pièce, masquez les données inutiles de vos stagiaires, surtout celles de santé. Vos pièces sont lues par un service d'IA, puis par notre équipe.</p>
              <label className="mt-5 block text-sm font-medium">Cette pièce concerne
                <select value={cible} onChange={(e) => setCible(e.target.value)} className="mb-4 mt-1 w-full border border-neutral-300 bg-white px-3 py-2 text-sm">
                  <option value="">Je ne sais pas</option>
                  {donnees.demandes.map((d) => <option key={d.numero} value={d.numero}>{d.numero}. {d.intitule}</option>)}
                </select>
              </label>
              <ZoneDepot avance={avance} onFichiers={(f) => void deposer(f)} />
              {messages}
            </section>
            {donnees.pieces.length > 0 && (
              <section className="mt-6 bg-white p-5 sm:p-6">
                <h2 className="font-semibold">Vos pièces déposées ({donnees.pieces.length})</h2>
                {!donnees.retrait_possible && <p className="mt-1 text-sm text-neutral-600">L'évaluation a commencé : vous pouvez ajouter des pièces, mais plus en retirer.</p>}
                <ul className="mt-3 divide-y divide-neutral-200">{donnees.pieces.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0"><p className="break-all font-medium">{p.nom}</p><p className="text-xs text-neutral-500">{taille(p.taille)}, le {jour(p.created_at)}</p>{p.a_remplacer && <p className="mt-1 text-amber-700">À remplacer : {p.a_remplacer}</p>}</div>
                    {donnees.retrait_possible && <button type="button" disabled={envoi} aria-label={`Retirer ${p.nom}`} className="flex shrink-0 items-center gap-1 text-neutral-600 hover:text-red-700" onClick={() => { if (confirm(`Retirer « ${p.nom} » ?`)) void faire(async () => setDonnees(await appelDepot<Liste>('retirer', { jeton, session, preuveId: p.id }))); }}><Trash2 className="h-4 w-4" /> Retirer</button>}
                  </li>
                ))}</ul>
              </section>
            )}
            <section className="mt-6 bg-white p-5 sm:p-6">
              <h2 className="font-semibold">Pièces attendues</h2>
              <p className="mt-1 text-sm text-neutral-600">{recus} sujets couverts sur {donnees.demandes.length}. Les exemples sont indicatifs : envoyez ce que vous avez.</p>
              <ul className="mt-3 divide-y divide-neutral-200">{donnees.demandes.map((d) => (
                <li key={d.numero} className="flex items-start justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0"><p className="font-medium">{d.numero}. {d.intitule}</p><p className="text-neutral-600">{d.preuves}</p></div>
                  {d.recu ? <span className="flex shrink-0 items-center gap-1 text-emerald-700"><Check className="h-4 w-4" /> Reçu</span> : <span className="shrink-0 text-neutral-500">Manquant</span>}
                </li>
              ))}</ul>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
