// Réglages › Autonomie : les actions que le propriétaire laisse ses agents faire sans lui demander.
// Tout est éteint par défaut ; chaque activation est confirmée. Les règles vivent côté serveur
// (supabase/functions/studio/autonomie_regles.ts) : cette page n'affiche que le catalogue qu'il renvoie.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Zap } from 'lucide-react';
import { useStudio } from '../StudioApp';
import { appel } from '../api';
import { Carte, Chargement, Interrupteur, Titre, cx } from '../composants';
import Confirmation from '../composants/Confirmation';

type Action = { cle: string; groupe: string; label: string; detail: string };
type Reglage = { actions: Record<string, string[] | null>; plafond_jour: number; accord_chat: boolean };
type Etat = { disponible: boolean; reglage: Reglage; catalogue: Action[]; jamais: string[]; plafond_max: number; faites_aujourdhui: number };

export default function Autonomie() {
  const { me, gerer, rafraichir } = useStudio();
  const [etat, setEtat] = useState<Etat | null>(null);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [aConfirmer, setAConfirmer] = useState<Action | null>(null);
  const [plafond, setPlafond] = useState('');
  const proprietaire = me.user.role === 'proprietaire';
  const equipe = me.agents;

  useEffect(() => {
    appel<Etat>('autonomie').then((e) => { setEtat(e); setPlafond(String(e.reglage.plafond_jour)); }).catch((e) => setErreur(gerer(e)));
  }, [gerer]);

  const regler = useCallback(async (reglage: Reglage) => {
    setErreur(''); setEnvoi(true);
    try {
      const e = await appel<Etat>('autonomie_regler', { reglage });
      setEtat(e); setPlafond(String(e.reglage.plafond_jour));
      void rafraichir();
    } catch (e) { setErreur(gerer(e)); } finally { setEnvoi(false); }
  }, [gerer, rafraichir]);

  if (!etat) return erreur ? <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{erreur}</p> : <Chargement />;
  const r = etat.reglage;
  const activee = (cle: string) => cle in r.actions;
  const nbActives = Object.keys(r.actions).length;
  const groupes = [...new Set(etat.catalogue.map((a) => a.groupe))];
  const figee = !proprietaire || envoi || !etat.disponible;

  const basculer = (a: Action, actif: boolean) => {
    if (actif) { setAConfirmer(a); return; }
    const actions = { ...r.actions }; delete actions[a.cle];
    void regler({ ...r, actions });
  };
  /** Coche ou décoche un agent ; tout cocher revient à « toute l'équipe », tout décocher éteint l'action. */
  const basculerAgent = (cle: string, agentId: string) => {
    const actuels = r.actions[cle] ?? equipe.map((x) => x.id);
    const suivants = actuels.includes(agentId) ? actuels.filter((x) => x !== agentId) : [...actuels, agentId];
    const actions = { ...r.actions };
    if (!suivants.length) delete actions[cle];
    else actions[cle] = suivants.length === equipe.length ? null : suivants;
    void regler({ ...r, actions });
  };
  const enregistrerPlafond = () => {
    const n = Math.round(Number(plafond));
    if (!Number.isFinite(n) || n < 1) { setPlafond(String(r.plafond_jour)); return; }
    if (n !== r.plafond_jour) void regler({ ...r, plafond_jour: Math.min(n, etat.plafond_max) });
  };

  return (
    <div className="max-w-3xl">
      <Titre sous="Par défaut, vos agents préparent et vous validez. Ici, vous choisissez ce qu'ils peuvent faire sans vous demander.">
        Autonomie
      </Titre>

      {erreur && <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{erreur}</p>}
      {!etat.disponible && (
        <p className="mb-4 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-600">
          Le mode autonome n'est pas encore ouvert sur votre espace. Tout reste soumis à votre validation.
        </p>
      )}
      {!proprietaire && (
        <p className="mb-4 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-600">
          Seul le propriétaire de l'espace règle l'autonomie des agents.
        </p>
      )}

      <div className={cx('mb-6 flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm', nbActives ? 'border-orange-200 bg-orange-50 text-orange-900' : 'border-neutral-200 bg-white text-neutral-700')}>
        {nbActives ? <Zap className="mt-0.5 h-5 w-5 shrink-0" aria-hidden /> : <Lock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />}
        <p>
          {nbActives
            ? <><b className="font-semibold">{nbActives} action{nbActives > 1 ? 's' : ''} autonome{nbActives > 1 ? 's' : ''}.</b> Ce que vous activez ici part sans attendre votre accord, sous votre responsabilité. Chaque action reste notée dans le <Link to="/studio/aujourdhui/journal" className="underline">journal</Link> et dans <Link to="/studio/aujourdhui/livrables" className="underline">Tous les livrables</Link>.</>
            : <><b className="font-semibold">Aucune action autonome.</b> Rien n'est envoyé ni publié sans votre accord.</>}
          {nbActives > 0 && <> Aujourd'hui : {etat.faites_aujourdhui} sur {r.plafond_jour} au plus.</>}
        </p>
      </div>

      {groupes.map((g) => (
        <Carte key={g} className="mb-4">
          <h2 className="mb-1 text-base font-semibold text-neutral-900">{g}</h2>
          <ul className="divide-y divide-neutral-100">
            {etat.catalogue.filter((a) => a.groupe === g).map((a) => {
              const on = activee(a.cle);
              const agents = r.actions[a.cle] ?? null;
              return (
                <li key={a.cle} className="py-3">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-neutral-900">{a.label}</p>
                      <p className="mt-0.5 text-sm text-neutral-500">{a.detail}</p>
                    </div>
                    {figee
                      ? <span className={cx('shrink-0 rounded-full px-2.5 py-1 text-xs font-medium', on ? 'bg-orange-100 text-orange-800' : 'bg-neutral-100 text-neutral-600')}>{on ? 'Autonome' : 'Avec votre accord'}</span>
                      : <Interrupteur actif={on} onChange={(v) => basculer(a, v)} label={`${a.label} : sans validation`} />}
                  </div>
                  {on && equipe.length > 1 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label={`Agents autorisés : ${a.label}`}>
                      <span className="mr-1 text-xs text-neutral-500">{agents ? 'Seulement :' : "Toute l'équipe :"}</span>
                      {equipe.map((ag) => {
                        const coche = !agents || agents.includes(ag.id);
                        return (
                          <button key={ag.id} type="button" disabled={figee} aria-pressed={coche} onClick={() => basculerAgent(a.cle, ag.id)}
                            className={cx('min-h-[32px] rounded-full border px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed',
                              coche ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-200 bg-white text-neutral-500 hover:border-neutral-400')}>
                            {ag.prenom}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Carte>
      ))}

      <Carte className="mb-4">
        <h2 className="mb-1 text-base font-semibold text-neutral-900">Garde-fous</h2>
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <label htmlFor="plafond-autonomie" className="min-w-0 flex-1 text-sm">
            <span className="font-medium text-neutral-900">Nombre d'actions autonomes par jour</span>
            <span className="mt-0.5 block text-neutral-500">Au-delà, vos agents reviennent vous demander jusqu'au lendemain ({etat.plafond_max} au plus).</span>
          </label>
          <input id="plafond-autonomie" type="number" inputMode="numeric" min={1} max={etat.plafond_max} value={plafond} disabled={figee}
            onChange={(e) => setPlafond(e.target.value)} onBlur={enregistrerPlafond}
            className="w-24 rounded-xl border border-neutral-200 px-3 py-2 text-right text-sm tabular-nums disabled:bg-neutral-50 disabled:text-neutral-500" />
        </div>
        <div className="border-t border-neutral-100 pt-3">
          <p className="text-sm font-medium text-neutral-900">Toujours avec votre accord, quel que soit le réglage</p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-neutral-600">
            {etat.jamais.map((j) => <li key={j}>{j}</li>)}
            <li>ce que préparent vos routines, vos traitements en lot et les missions reçues par e-mail</li>
          </ul>
          <p className="mt-2 text-sm text-neutral-500">
            L'arrêt d'urgence de <Link to="/studio/reglages/perimetre" className="underline">Mon périmètre</Link> suspend aussi les actions autonomes.
          </p>
        </div>
      </Carte>

      <Carte>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-neutral-900">Valider en l'écrivant dans la conversation</h2>
            <p className="mt-0.5 text-sm text-neutral-500">
              Quand un agent vous a préparé un e-mail ou une publication, répondre « c'est ok, envoie » vaut un clic sur « Valider ».
              Réservé au propriétaire ; une question ou une réserve (« ok mais… ») ne valide rien.
            </p>
          </div>
          {figee
            ? <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium text-neutral-600">{r.accord_chat ? 'Activé' : 'Désactivé'}</span>
            : <Interrupteur actif={r.accord_chat} onChange={(v) => void regler({ ...r, accord_chat: v })} label="Valider en l'écrivant dans la conversation" />}
        </div>
      </Carte>

      <Confirmation
        ouvert={Boolean(aConfirmer)} enCours={envoi}
        titre="Rendre cette action autonome ?"
        message={aConfirmer && (
          <>
            <b className="font-semibold">{aConfirmer.label}.</b> {aConfirmer.detail}<br /><br />
            Vos agents le feront sans vous demander, dans vos conversations avec eux. Vous restez responsable de ce qui part en votre nom, et vous pouvez revenir en arrière ici à tout moment.
          </>
        )}
        confirmer={{ label: 'Rendre autonome', onClick: async () => { if (aConfirmer) await regler({ ...r, actions: { ...r.actions, [aConfirmer.cle]: null } }); setAConfirmer(null); } }}
        annuler={{ onClick: () => setAConfirmer(null) }}
      />
    </div>
  );
}
