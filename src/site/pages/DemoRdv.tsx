import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { CalendarCheck, Check, Loader2, Video, X } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { appelDemo, ErreurDemo, libelleCreneau, type RdvDemo } from '@/lib/demoRdv';
import ChoixCreneauDemo from '../components/ChoixCreneauDemo';

/**
 * Gestion d'une démo en visio — page publique tokenisée (/demo/:token), hors
 * chrome du site et non indexée. Le lien arrive dans les e-mails de
 * confirmation et de rappel : confirmer sa présence (?confirmer=1), déplacer
 * ou annuler, sans compte ni appel téléphonique.
 */
export default function DemoRdv() {
  const { token } = useParams();
  const [params] = useSearchParams();
  const [rdv, setRdv] = useState<RdvDemo | null>(null);
  const [creneaux, setCreneaux] = useState<string[]>([]);
  const [erreur, setErreur] = useState('');
  const [info, setInfo] = useState('');
  const [mode, setMode] = useState<'vue' | 'deplacer' | 'annuler'>('vue');
  const [choix, setChoix] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [introuvable, setIntrouvable] = useState(false);

  useEffect(() => {
    document.title = 'Ma démo Studio IA — Aissociate';
    const meta = document.createElement('meta');
    meta.name = 'robots'; meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => { meta.remove(); };
  }, []);

  const charger = useCallback(async () => {
    try {
      const r = await appelDemo<{ rdv: RdvDemo; creneaux: string[] }>('lire', { token });
      setRdv(r.rdv); setCreneaux(r.creneaux ?? []);
      // Lien « Je confirme ma présence » du rappel de la veille.
      if (params.get('confirmer') && r.rdv.statut === 'confirme' && !r.rdv.passe && !r.rdv.presence_confirmee) {
        const c = await appelDemo<{ rdv: RdvDemo }>('confirmer', { token });
        setRdv(c.rdv); setInfo('Merci, votre présence est confirmée. À très vite !');
      }
    } catch (e) {
      if (e instanceof ErreurDemo && e.code === 'introuvable') setIntrouvable(true);
      else setErreur(e instanceof Error ? e.message : 'Chargement impossible.');
    }
  }, [token, params]);
  useEffect(() => { void charger(); }, [charger]);

  const agir = async (action: 'deplacer' | 'annuler' | 'confirmer') => {
    setEnvoi(true); setErreur(''); setInfo('');
    try {
      const r = await appelDemo<{ rdv: RdvDemo }>(action, { token, debut: choix });
      setRdv(r.rdv); setMode('vue'); setChoix(null);
      setInfo(action === 'deplacer' ? 'Votre démo est déplacée. Un e-mail de confirmation vient de partir.'
        : action === 'annuler' ? 'Votre démo est annulée. Un e-mail vous le confirme.'
        : 'Merci, votre présence est confirmée. À très vite !');
    } catch (e) {
      if (e instanceof ErreurDemo && Array.isArray(e.donnees.creneaux)) { setCreneaux(e.donnees.creneaux as string[]); setChoix(null); }
      setErreur(e instanceof Error ? e.message : 'Action impossible.');
    } finally { setEnvoi(false); }
  };

  const actif = rdv?.statut === 'confirme' && !rdv.passe;
  // Rendez-vous manqué : le même lien permet de reprendre un créneau.
  const manque = rdv?.statut === 'absent';
  const btn = 'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60';

  return (
    <div className="min-h-screen bg-[#F2ECE4] font-sans text-neutral-900">
      <header className="border-b border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-xl items-center px-4 py-4">
          <Link to="/" aria-label="Aissociate Studio IA"><Logo size="sm" branche="Studio IA" fond="clair" /></Link>
        </div>
      </header>
      <main className="mx-auto max-w-xl px-4 py-10">
        {introuvable ? (
          <div className="rounded-2xl border border-neutral-200 bg-white p-8 text-center">
            <h1 className="text-xl font-semibold">Ce lien n'est plus valable</h1>
            <p className="mt-2 text-sm text-neutral-600">Vous pouvez réserver une nouvelle démo depuis notre site.</p>
            <a href="/#capture" className={`${btn} mt-6 bg-orange-500 text-neutral-950 hover:bg-orange-400`}>Choisir un créneau</a>
          </div>
        ) : !rdv ? (
          erreur
            ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{erreur}</p>
            : <p className="flex items-center gap-2 text-sm text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> Chargement de votre rendez-vous…</p>
        ) : (
          <div className="rounded-2xl border border-neutral-200 bg-white p-6 sm:p-8">
            <p className="text-sm font-semibold uppercase tracking-wider text-orange-600">Votre démo Studio IA</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">
              {rdv.statut === 'annule' ? 'Rendez-vous annulé' : manque ? 'Nous nous sommes manqués' : rdv.passe ? 'Rendez-vous passé' : `Bonjour ${rdv.prenom}, voici votre rendez-vous`}
            </h1>
            <p className={`mt-4 border-l-4 px-4 py-3 ${actif ? 'border-orange-500 bg-orange-50' : 'border-neutral-300 bg-neutral-50 text-neutral-500 line-through'}`}>
              <b>{libelleCreneau(rdv.debut)}</b> <span className="text-sm">(heure de La Réunion)</span><br />
              <span className="text-sm">{rdv.duree_min} minutes, en visio</span>
            </p>
            {info && <p className="mt-4 flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status"><Check className="mt-0.5 h-4 w-4 shrink-0" />{info}</p>}
            {erreur && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{erreur}</p>}

            {actif && mode === 'vue' && (
              <>
                <div className="mt-6 flex flex-wrap gap-2">
                  <a href={rdv.lien_visio} target="_blank" rel="noopener noreferrer" className={`${btn} bg-orange-500 text-neutral-950 hover:bg-orange-400`}>
                    <Video className="h-4 w-4" /> Rejoindre la visio
                  </a>
                  {rdv.presence_confirmee
                    ? <span className={`${btn} bg-emerald-50 text-emerald-800`}><CalendarCheck className="h-4 w-4" /> Présence confirmée</span>
                    : <button type="button" disabled={envoi} onClick={() => void agir('confirmer')} className={`${btn} border border-neutral-300 hover:bg-neutral-50`}><CalendarCheck className="h-4 w-4" /> Je confirme ma présence</button>}
                </div>
                <p className="mt-6 border-t border-neutral-200 pt-4 text-sm text-neutral-600">Un empêchement ?</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={() => { setMode('deplacer'); setInfo(''); setErreur(''); }} className={`${btn} border border-neutral-300 hover:bg-neutral-50`}>Déplacer le rendez-vous</button>
                  <button type="button" onClick={() => { setMode('annuler'); setInfo(''); setErreur(''); }} className={`${btn} text-neutral-600 hover:bg-neutral-50`}><X className="h-4 w-4" /> Annuler</button>
                </div>
              </>
            )}

            {actif && mode === 'deplacer' && (
              <div className="mt-6">
                <ChoixCreneauDemo valeur={choix} onChange={setChoix} creneaux={creneaux} />
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" disabled={!choix || envoi} onClick={() => void agir('deplacer')} className={`${btn} bg-orange-500 text-neutral-950 hover:bg-orange-400`}>
                    {envoi ? 'Enregistrement…' : 'Valider ce nouveau créneau'}
                  </button>
                  <button type="button" onClick={() => { setMode('vue'); setChoix(null); }} className={`${btn} border border-neutral-300 hover:bg-neutral-50`}>Garder mon créneau</button>
                </div>
              </div>
            )}

            {actif && mode === 'annuler' && (
              <div className="mt-6 rounded-xl bg-neutral-50 p-4">
                <p className="text-sm">Annuler votre démo du <b>{libelleCreneau(rdv.debut)}</b> ? Si c'est seulement une question de date, mieux vaut la déplacer.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => setMode('deplacer')} className={`${btn} bg-orange-500 text-neutral-950 hover:bg-orange-400`}>Plutôt la déplacer</button>
                  <button type="button" disabled={envoi} onClick={() => void agir('annuler')} className={`${btn} border border-neutral-300 hover:bg-white`}>{envoi ? 'Annulation…' : 'Oui, annuler'}</button>
                </div>
              </div>
            )}

            {manque && (
              <div className="mt-6">
                <p className="mb-4 text-sm text-neutral-700">Un imprévu, cela arrive. Votre démo vous attend toujours : choisissez un nouveau créneau.</p>
                <ChoixCreneauDemo valeur={choix} onChange={setChoix} creneaux={creneaux} />
                <button type="button" disabled={!choix || envoi} onClick={() => void agir('deplacer')} className={`${btn} mt-4 bg-orange-500 text-neutral-950 hover:bg-orange-400`}>
                  {envoi ? 'Enregistrement…' : 'Réserver ce créneau'}
                </button>
              </div>
            )}

            {!actif && !manque && (
              <a href="/#capture" className={`${btn} mt-6 bg-orange-500 text-neutral-950 hover:bg-orange-400`}>Choisir un nouveau créneau</a>
            )}
            <p className="mt-8 text-xs text-neutral-500">Une question ? 06 92 24 68 60 · contact@aissociate.re</p>
          </div>
        )}
      </main>
    </div>
  );
}
