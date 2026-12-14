// « Mon périmètre » : ce que couvre la formule, consommation du mois, plafond
// IA du jour et interrupteur d'urgence (suspendre / relancer les agents).
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BatteryCharging, CreditCard, Lock, MapPin, PauseCircle, PlayCircle, Plus } from 'lucide-react';
import { appel } from '../api';
import { Avatar, Bouton, Carte, Chargement, Titre, cx } from '../composants';
import Confirmation from '../composants/Confirmation';
import { useStudio } from '../StudioApp';
import { bulletin, contrat as contratDe, droits, libelleTemps, type Choix } from '../../../supabase/functions/studio/contrats';

const PAGE_CONTRAT = '/studio/reglages/perimetre/contrat';

type Quota = { utilise?: number; max: number | null };
type Perimetre = {
  suspendu: boolean; suspendu_le: string | null; suspendu_par: string | null;
  budget_ia_jour_eur: number | null; budget_utilise_pct: number | null;
  offre: string; expire_le: string | null;
  agents: { id: string; prenom: string; metier: string; photo: string | null; couleur: string; ouvert: boolean; incluse?: boolean }[];
  quotas: { demandes: Quota; images: Quota; videos: Quota; utilisateurs: Quota };
  recharges?: Recharges;
  prospection?: Prospection | null;
  abonnement?: Abonnement | null;
};
type Abonnement = {
  statut: string | null; fin: string | null; mensuel_ht: number | null;
  factures: { agents: number | null; connecteurs: number | null };
  actuels: { agents: number; connecteurs: number | null };
  prix_connecteur: number; tva_pourcent: number | null; test: boolean; estimation_ht: number;
  agent_suivant_ht?: number; premier_agent_ht?: number; dernier_palier_ht?: number;
  /** Grille des contrats : contrat en vigueur (null : espace hors grille) ; abonné facturé par agent. */
  contrat?: Choix | null; ancienne_grille?: boolean;
};
const OFFRES: Record<string, string> = { essai: 'Essai gratuit', essentiel: 'Essentiel', pro: 'Pro', sur_mesure: 'Sur mesure' };
const STATUTS: Record<string, string> = {
  active: 'Actif', trialing: 'Essai', past_due: 'Paiement en retard', unpaid: 'Impayé', incomplete: 'Paiement à finaliser',
  paused: 'En pause', canceled: 'Résilié', incomplete_expired: 'Non finalisé',
};
const EN_COURS = ['active', 'trialing', 'past_due', 'unpaid', 'paused'];
const tvaTexte = (t: number | null) => t != null ? `TVA ${String(t).replace('.', ',')} % en sus` : 'TVA en sus';
type Recharges = {
  solde: number; consommes_mois: number; achat_libre: boolean; paiement_en_ligne?: boolean;
  packs: { prix: number; credits: number }[];
  couts: { demande: number; image: number; video: number };
  historique: { nature: string; credits: number; prix_ht: number | null; note: string | null; created_at: string }[];
};
/** Option Prospection de Sam : contacts prépayés, distincts des crédits de recharge. */
type Prospection = {
  solde: number; utilises_mois: number; paiement_en_ligne?: boolean;
  pack: { prix: number; contacts: number };
  historique: { nature: string; contacts: number; prix_ht: number | null; note: string | null; created_at: string }[];
};
const nb = (n: number) => n.toLocaleString('fr-FR');
const eur = (n: number) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });

function Jauge({ label, q }: { label: string; q: Quota }) {
  const pct = q.max ? Math.min(100, Math.round(((q.utilise ?? 0) / q.max) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-sm"><span className="text-neutral-600">{label}</span>
        <span className="font-medium">{q.utilise ?? 0}{q.max != null ? ` / ${q.max}` : ' (illimité)'}</span></div>
      {q.max != null && (
        <div className="mt-1.5 h-2 rounded-full bg-neutral-100">
          <div className={cx('h-2 rounded-full', pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

export default function PagePerimetre() {
  const { me, gerer, rafraichir } = useStudio();
  const essaiFini = Boolean(me.essai?.termine || me.stage?.termine);
  const [ajout, setAjout] = useState<string | null>(null);
  const [p, setP] = useState<Perimetre | null>(null);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [demandeSuspension, setDemandeSuspension] = useState(false);
  const [achat, setAchat] = useState<number | null>(null);
  const [achatProspection, setAchatProspection] = useState(false);
  const [merci, setMerci] = useState('');
  const [majAbo, setMajAbo] = useState(false);
  const proprietaire = me.user.role === 'proprietaire';

  // Retour de la page de paiement Stripe.
  useEffect(() => {
    const u = new URL(window.location.href);
    const r = u.searchParams.get('paiement');
    if (!r) return;
    setMerci(r === 'recharge' ? 'Paiement reçu : vos crédits apparaissent dans quelques secondes (actualisez la page si besoin).'
      : r === 'prospection' ? 'Paiement reçu : vos contacts de prospection apparaissent dans quelques secondes (actualisez la page si besoin). Demandez ensuite à Sam de « Trouver des prospects locaux ».'
      : r === 'abonnement' ? 'Contrat signé : merci ! Vos agents ont leurs nouvelles heures et leurs badges dans quelques secondes (actualisez la page si besoin). Votre facture est dans « Gérer mon abonnement ».'
      : r === 'contrat' ? 'Avenant signé : la différence est calculée au prorata sur votre prochaine facture.'
      : r === 'stage' ? 'Vous êtes en Stage gratuit.'
      : r === 'resilie' ? 'Résiliation enregistrée : votre contrat reste actif jusqu\'à la fin de la période payée, puis vos agents repassent en Stage gratuit. Tout ce que vous avez créé est conservé.'
      : 'Paiement annulé : rien n\'a été débité.');
    u.searchParams.delete('paiement');
    window.history.replaceState(null, '', u.pathname + u.search);
  }, []);

  /** Actions qui renvoient vers une page Stripe (paiement, portail). */
  const versStripe = async (action: string) => {
    setEnvoi(true); setErreur('');
    try {
      const r = await appel<{ url?: string; ok?: boolean }>(action);
      if (r.url) { window.location.href = r.url; return; }
      await charger();
      setEnvoi(false);
      setMerci('Abonnement mis à jour : la différence est calculée au prorata sur votre prochaine facture.');
    } catch (e) { setErreur(gerer(e)); setEnvoi(false); }
    setMajAbo(false);
  };

  const charger = useCallback(() => appel<Perimetre>('perimetre').then(setP).catch((e) => setErreur(gerer(e))), [gerer]);
  useEffect(() => { void charger(); }, [charger]);

  const appliquerBascule = async () => {
    if (!p) return;
    setEnvoi(true);
    try { await appel('suspendre', { suspendu: !p.suspendu }); await charger(); }
    catch (e) { setErreur(gerer(e)); } finally { setEnvoi(false); setDemandeSuspension(false); }
  };

  const acheter = async () => {
    if (achat === null || !p?.recharges) return;
    const pack = p.recharges.packs[achat];
    setEnvoi(true); setErreur('');
    try {
      const r = await appel<{ url?: string }>('recharge_acheter', { pack: achat });
      if (r.url) { window.location.href = r.url; return; }
      setMerci(`${pack.credits} crédits ajoutés. ${eur(pack.prix)} HT figureront sur votre prochaine facture.`);
      await charger();
    } catch (e) { setErreur(gerer(e)); } finally { setEnvoi(false); setAchat(null); }
  };

  const acheterProspection = async () => {
    setEnvoi(true); setErreur('');
    try {
      const r = await appel<{ url?: string }>('prospection_acheter');
      if (r.url) { window.location.href = r.url; return; }
      await charger();
    } catch (e) { setErreur(gerer(e)); } finally { setEnvoi(false); setAchatProspection(false); }
  };

  const ajouterAgent = async () => {
    if (!ajout) return;
    setEnvoi(true); setErreur('');
    try {
      await appel('agent_ajouter', { agent_id: ajout });
      await Promise.all([charger(), rafraichir()]);
    } catch (e) { setErreur(gerer(e)); } finally { setEnvoi(false); setAjout(null); }
  };

  const basculer = () => {
    if (!p) return;
    // Suspension = geste à risque : on demande confirmation. Reprise = direct.
    if (!p.suspendu) setDemandeSuspension(true);
    else void appliquerBascule();
  };

  if (!p) return erreur ? <p className="text-sm text-red-700">{erreur}</p> : <Chargement />;
  const carteAbonnement = p.abonnement && (() => {
        const a = p.abonnement;
        // Grille des contrats (tout espace sauf les abonnés de l'ancienne formule par agent).
        if (!a.ancienne_grille) {
          const ch = a.contrat ?? null;
          const c = contratDe(ch?.contrat ?? 'stage');
          const enCoursC = a.statut != null && EN_COURS.includes(a.statut);
          const b = ch ? bulletin(ch) : null;
          const dr = ch ? droits(ch) : null;
          const avenants = ch ? b!.lignes.filter((l) => l.cle.startsWith('avenant_')) : [];
          return (
            <Carte>
              <div className="flex flex-wrap items-start gap-6">
                <div className="min-w-[12rem]">
                  <p className="flex items-center gap-2 font-semibold"><CreditCard className="h-5 w-5 text-neutral-500" />Mon contrat
                    {a.test && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-normal text-amber-700">mode test</span>}</p>
                  <p className="mt-2 text-2xl font-semibold">{ch ? c.nom : 'Aucun contrat'}{ch && c.prix > 0 ? <span className="text-base font-normal text-neutral-400"> · {ch.cdi ? 'CDI annuel' : 'CDD mensuel'}</span> : null}</p>
                  <p className="mt-1 text-3xl font-semibold">{eur(b?.mensuel_ht ?? 0)}<span className="text-base font-normal text-neutral-400"> HT / mois</span></p>
                  <p className="mt-1 text-xs text-neutral-500">
                    {enCoursC ? (STATUTS[a.statut!] ?? a.statut) : ch?.contrat === 'stage' ? (me.stage ? (me.stage.termine ? 'Stage terminé : agents en sommeil' : `Gratuit jusqu'au ${new Date(me.stage.fin).toLocaleDateString('fr-FR')}`) : 'Gratuit') : a.statut ? STATUTS[a.statut] ?? a.statut : ''}
                    {enCoursC && a.fin ? ` · prochaine échéance le ${new Date(a.fin).toLocaleDateString('fr-FR')}` : ''}
                  </p>
                </div>
                <div className="min-w-0 flex-1 text-sm text-neutral-600">
                  {dr && (
                    <ul className="grid gap-1 sm:grid-cols-2">
                      <li>{libelleTemps(dr.heures)}</li>
                      <li>{dr.connecteurs_max} badge{dr.connecteurs_max > 1 ? 's' : ''} d'accès à vos outils</li>
                      <li>{dr.max_utilisateurs} responsable{dr.max_utilisateurs > 1 ? 's' : ''}</li>
                      <li>Casier de {dr.stockage_go} Go</li>
                      <li>{dr.expert ? 'Qualification Expert' : 'Modèle standard'}{dr.astreinte ? ' · astreinte' : ''}</li>
                      <li>Agents illimités</li>
                    </ul>
                  )}
                  {avenants.length > 0 && <p className="mt-2 text-neutral-500">Avenants : {avenants.map((l) => `${l.libelle.toLowerCase()}${l.quantite > 1 ? ` × ${l.quantite}` : ''}`).join(', ')}.</p>}
                  <p className="mt-2 text-neutral-500">{tvaTexte(a.tva_pourcent)}. Contrat et avenants modifiables à tout moment ; la différence est calculée au prorata.</p>
                  {proprietaire ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Link to={PAGE_CONTRAT} className="inline-flex items-center justify-center gap-2 rounded-xl bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700">
                        {enCoursC ? 'Modifier mon contrat' : 'Choisir mon contrat'}
                      </Link>
                      {enCoursC && <Bouton variante="clair" disabled={envoi} onClick={() => versStripe('abonnement_gerer')}>Gérer mon abonnement</Bouton>}
                    </div>
                  ) : <p className="mt-3 text-xs text-neutral-500">Le propriétaire de l'espace gère le contrat.</p>}
                </div>
              </div>
            </Carte>
          );
        }
        const enCours = a.statut != null && EN_COURS.includes(a.statut);
        const ecart = enCours && a.actuels.connecteurs != null
          && (a.factures.agents !== a.actuels.agents || a.factures.connecteurs !== a.actuels.connecteurs);
        return (
          <Carte>
            <div className="flex flex-wrap items-start gap-6">
              <div className="min-w-[12rem]">
                <p className="flex items-center gap-2 font-semibold"><CreditCard className="h-5 w-5 text-neutral-500" />Abonnement mensuel
                  {a.test && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-normal text-amber-700">mode test</span>}</p>
                <p className="mt-2 text-3xl font-semibold">{eur(enCours && a.mensuel_ht != null ? Number(a.mensuel_ht) : a.estimation_ht)}<span className="text-base font-normal text-neutral-400"> HT / mois</span></p>
                <p className="mt-1 text-xs text-neutral-500">
                  {a.statut ? STATUTS[a.statut] ?? a.statut : 'Aucun abonnement en cours'}
                  {enCours && a.fin ? ` · prochaine échéance le ${new Date(a.fin).toLocaleDateString('fr-FR')}` : ''}
                </p>
              </div>
              <div className="min-w-0 flex-1 text-sm text-neutral-600">
                <p>
                  {enCours ? `Facturé : ${a.factures.agents ?? 0} agent${(a.factures.agents ?? 0) > 1 ? 's' : ''}` : `${a.actuels.agents} agent${a.actuels.agents > 1 ? 's' : ''}`}
                  {(enCours ? a.factures.connecteurs : a.actuels.connecteurs) ? ` + ${enCours ? a.factures.connecteurs : a.actuels.connecteurs} connecteur(s) supplémentaire(s) à ${eur(a.prix_connecteur)}` : ''}
                  {` · ${tvaTexte(a.tva_pourcent)}.`}
                </p>
                <p className="mt-1 text-neutral-500">{eur(a.premier_agent_ht ?? 149)} HT le premier agent, puis dégressif jusqu'à {eur(a.dernier_palier_ht ?? 74.5)} à partir du cinquième. Sans frais de mise en place, sans engagement : paiement par carte chaque mois, factures et résiliation depuis votre espace de paiement.</p>
                {ecart && (
                  <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-amber-800">
                    Votre équipe a changé : {a.actuels.agents} agent{a.actuels.agents > 1 ? 's' : ''}{a.actuels.connecteurs ? ` et ${a.actuels.connecteurs} connecteur(s) supplémentaire(s)` : ''} aujourd'hui.
                  </p>
                )}
                {proprietaire ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {enCours ? (
                      <>
                        {ecart && <Bouton variante="noir" disabled={envoi} onClick={() => setMajAbo(true)}>Mettre à jour mon abonnement</Bouton>}
                        <Bouton variante="clair" disabled={envoi} onClick={() => versStripe('abonnement_gerer')}>Gérer mon abonnement</Bouton>
                        <Link to={PAGE_CONTRAT} className="inline-flex items-center rounded-xl px-4 py-2 text-sm font-medium text-neutral-700 underline hover:text-neutral-900">Voir les nouveaux contrats</Link>
                      </>
                    ) : (
                      <Link to={PAGE_CONTRAT} className="inline-flex items-center justify-center rounded-xl bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700">Choisir mon contrat</Link>
                    )}
                  </div>
                ) : <p className="mt-3 text-xs text-neutral-500">Le propriétaire de l'espace gère l'abonnement.</p>}
              </div>
            </div>
          </Carte>
        );
      })();

  return (
    <div className="space-y-6">
      <Titre sous={essaiFini ? 'Choisissez votre abonnement pour retrouver vos agents. Tout ce que vous avez créé est conservé.' : "Ce que couvre votre formule, ce que vous avez consommé ce mois-ci, et l'arrêt d'urgence de vos agents."}>
        {essaiFini ? 'Mon abonnement' : 'Mon périmètre'}
      </Titre>
      {merci && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{merci}</p>}
      {essaiFini && carteAbonnement}

      {!essaiFini && <Carte className={cx(p.suspendu && 'border-red-200 bg-red-50')}>
        <div className="flex flex-wrap items-center gap-4">
          {p.suspendu ? <PauseCircle className="h-8 w-8 shrink-0 text-red-600" /> : <PlayCircle className="h-8 w-8 shrink-0 text-emerald-600" />}
          <div className="min-w-[12rem] flex-1">
            <p className="font-semibold">{p.suspendu ? 'Vos agents sont suspendus' : 'Vos agents sont actifs'}</p>
            <p className="text-sm text-neutral-600">
              {p.suspendu
                ? `Depuis le ${new Date(p.suspendu_le ?? '').toLocaleString('fr-FR')}${p.suspendu_par === 'crm' ? ' (par Aissociate)' : ''}. Aucune mission n'est traitée.`
                : 'En cas de doute (erreur répétée, donnée sensible…), suspendez-les d\'un clic : tout s\'arrête immédiatement.'}
            </p>
          </div>
          {proprietaire && (
            <Bouton variante={p.suspendu ? 'noir' : 'clair'} onClick={basculer} disabled={envoi}
              className={cx(!p.suspendu && 'border-red-200 text-red-700 hover:bg-red-50')}>
              {p.suspendu ? 'Relancer les agents' : 'Suspendre les agents'}
            </Bouton>
          )}
        </div>
      </Carte>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Carte>
          <p className="mb-4 font-semibold">Consommation du mois</p>
          <div className="space-y-4">
            <Jauge label="Demandes aux agents" q={p.quotas.demandes} />
            <Jauge label="Visuels" q={p.quotas.images} />
            <Jauge label="Vidéos" q={p.quotas.videos} />
          </div>
          <p className="mt-3 text-xs text-neutral-500">1 demande = 1 message envoyé à un agent (relances comprises). Une demande relayée à un collègue ne compte pas ; les visuels et vidéos ont leurs propres quotas.</p>
          {p.budget_utilise_pct != null && (
            <div className="mt-5 border-t border-neutral-100 pt-4">
              <Jauge label="Plafond IA du jour (en %)" q={{ utilise: p.budget_utilise_pct, max: 100 }} />
              <p className="mt-1.5 text-xs text-neutral-500">Au plafond, les agents s'arrêtent jusqu'au lendemain : jamais de dépassement surprise.</p>
            </div>
          )}
        </Carte>

        <Carte>
          <p className="mb-1 font-semibold">Votre équipe</p>
          <p className="mb-4 text-sm text-neutral-500">
            {me.essai
              ? (essaiFini ? 'Essai gratuit terminé' : `Essai gratuit jusqu'au ${new Date(me.essai.fin).toLocaleDateString('fr-FR')}`)
              : p.abonnement?.contrat && !p.abonnement.ancienne_grille
                ? `Contrat ${contratDe(p.abonnement.contrat.contrat).nom} · agents illimités`
                : `Formule ${OFFRES[p.offre] ?? p.offre}${p.expire_le ? ` — jusqu'au ${new Date(p.expire_le).toLocaleDateString('fr-FR')}` : ''}`}
            {p.quotas.utilisateurs.max ? ` · ${p.quotas.utilisateurs.max} accès inclus` : ''}
          </p>
          <ul className="space-y-2">
            {p.agents.map((a) => (
              <li key={a.id} className="flex items-center gap-3 rounded-xl p-2">
                <span className={cx(!a.ouvert && 'opacity-50')}><Avatar prenom={a.prenom} couleur={a.couleur} photo={a.photo} taille={36} /></span>
                <div className={cx('min-w-0 flex-1', !a.ouvert && 'opacity-60')}>
                  <p className="text-sm font-medium">{a.prenom}</p>
                  <p className="truncate text-xs text-neutral-500">{a.metier}</p>
                </div>
                {a.incluse
                  ? <span className="rounded-full bg-orange-50 px-2 py-0.5 text-xs text-orange-700">Incluse, sans supplément</span>
                  : a.ouvert
                  ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">Dans votre équipe</span>
                  : proprietaire
                    ? <button type="button" disabled={envoi} onClick={() => { setMerci(''); setAjout(a.id); }}
                        className="flex items-center gap-1 rounded-full border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-800 opacity-100 hover:border-neutral-900"><Plus className="h-3 w-3" /> Ajouter</button>
                    : <span className="flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-500"><Lock className="h-3 w-3" /> Non ouvert</span>}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-neutral-500">
            {proprietaire ? 'Ajoutez un agent en un clic. Pour en retirer un, écrivez à ' : 'Le propriétaire de l\'espace peut ajouter un agent. Une question ? Écrivez à '}
            <a className="underline" href="mailto:contact@aissociate.re">contact@aissociate.re</a>.
          </p>
        </Carte>
      </div>
      {!essaiFini && carteAbonnement}
      {!essaiFini && p.recharges && (() => {
        const r = p.recharges;
        return (
          <Carte>
            <div className="flex flex-wrap items-start gap-6">
              <div className="min-w-[12rem]">
                <p className="flex items-center gap-2 font-semibold"><BatteryCharging className="h-5 w-5 text-emerald-600" />Crédits de recharge</p>
                <p className="mt-2 text-3xl font-semibold">{r.solde}<span className="text-base font-normal text-neutral-400"> crédits</span></p>
                <p className="mt-1 text-xs text-neutral-500">Reportés de mois en mois, sans date limite.{r.consommes_mois ? ` ${r.consommes_mois} utilisés ce mois-ci.` : ''}</p>
              </div>
              <div className="min-w-0 flex-1 text-sm text-neutral-600">
                <p>Utilisés seulement quand un quota du mois est atteint, pour continuer sans attendre le mois suivant :</p>
                <p className="mt-1 text-neutral-500">1 demande = {r.couts.demande} crédit{r.couts.demande > 1 ? 's' : ''} · 1 visuel = {r.couts.image} · 1 vidéo = {r.couts.video}</p>
                {proprietaire && r.achat_libre ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {r.packs.map((pk, i) => (
                      <Bouton key={i} variante={i === 0 ? 'clair' : 'noir'} disabled={envoi} onClick={() => { setMerci(''); setAchat(i); }}>
                        +{pk.credits} crédits · {eur(pk.prix)} HT
                      </Bouton>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-neutral-500">
                    {r.achat_libre ? "Le propriétaire de l'espace peut ajouter des crédits." : <>Pour ajouter des crédits, écrivez à <a className="underline" href="mailto:contact@aissociate.re">contact@aissociate.re</a>.</>}
                  </p>
                )}
              </div>
            </div>
            {r.historique.length > 0 && (
              <ul className="mt-4 divide-y divide-neutral-100 border-t border-neutral-100 text-sm">
                {r.historique.map((h, i) => (
                  <li key={i} className="flex justify-between gap-3 py-2">
                    <span className="text-neutral-600">{new Date(h.created_at).toLocaleDateString('fr-FR')} · {h.note || (h.nature === 'offert' ? 'Crédits offerts' : 'Ajustement')}</span>
                    <span className="whitespace-nowrap font-medium">{h.credits > 0 ? '+' : ''}{h.credits}{h.prix_ht ? ` · ${eur(Number(h.prix_ht))} HT` : h.nature === 'offert' ? ' · offerts' : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </Carte>
        );
      })()}
      {!essaiFini && p.prospection && (() => {
        const o = p.prospection;
        const active = o.solde > 0;
        return (
          <Carte>
            <div className="flex flex-wrap items-start gap-6">
              <div className="min-w-[12rem]">
                <p className="flex items-center gap-2 font-semibold"><MapPin className="h-5 w-5 text-orange-600" />Option Prospection
                  <span className={cx('rounded-full px-2 py-0.5 text-xs font-normal', active ? 'bg-emerald-50 text-emerald-700' : 'bg-neutral-100 text-neutral-500')}>{active ? 'Activée' : 'Non activée'}</span></p>
                <p className="mt-2 text-3xl font-semibold">{nb(o.solde)}<span className="text-base font-normal text-neutral-400"> contact{o.solde > 1 ? 's' : ''}</span></p>
                <p className="mt-1 text-xs text-neutral-500">Reportés de mois en mois, sans date limite.{o.utilises_mois ? ` ${nb(o.utilises_mois)} utilisés ce mois-ci.` : ''}</p>
              </div>
              <div className="min-w-0 flex-1 text-sm text-neutral-600">
                <p>Sam trouve pour vous des entreprises à contacter sur Google Maps : nom, activité, commune, téléphone, site, note et e-mail de contact quand le site en affiche un, avec l'approche pour chacune.</p>
                <p className="mt-1 text-neutral-500">1 entreprise trouvée = 1 contact. Une recherche sans résultat ne coûte rien, et relire une recherche déjà faite non plus. Option facturée à part de votre contrat.</p>
                {proprietaire ? (
                  o.paiement_en_ligne ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Bouton variante="noir" disabled={envoi} onClick={() => { setMerci(''); setAchatProspection(true); }}>
                        {active ? '+' : 'Activer : '}{nb(o.pack.contacts)} contacts · {eur(o.pack.prix)} HT
                      </Bouton>
                    </div>
                  ) : <p className="mt-3 text-xs text-neutral-500">Pour activer l'option, écrivez à <a className="underline" href="mailto:contact@aissociate.re">contact@aissociate.re</a>.</p>
                ) : <p className="mt-3 text-xs text-neutral-500">Le propriétaire de l'espace peut activer l'option.</p>}
              </div>
            </div>
            {o.historique.length > 0 && (
              <ul className="mt-4 divide-y divide-neutral-100 border-t border-neutral-100 text-sm">
                {o.historique.map((h, i) => (
                  <li key={i} className="flex justify-between gap-3 py-2">
                    <span className="text-neutral-600">{new Date(h.created_at).toLocaleDateString('fr-FR')} · {h.note || (h.nature === 'offert' ? 'Contacts offerts' : 'Ajustement')}</span>
                    <span className="whitespace-nowrap font-medium">{h.contacts > 0 ? '+' : ''}{nb(h.contacts)}{h.prix_ht ? ` · ${eur(Number(h.prix_ht))} HT` : h.nature === 'offert' || h.nature === 'decouverte' ? ' · offerts' : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </Carte>
        );
      })()}
      {erreur && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{erreur}</p>}
      <Confirmation
        ouvert={achatProspection}
        titre={p.prospection ? `Ajouter ${nb(p.prospection.pack.contacts)} contacts de prospection ?` : ''}
        message={p.prospection ? `${eur(p.prospection.pack.prix)} HT (${tvaTexte(p.abonnement?.tva_pourcent ?? null)}), réglés sur la page de paiement sécurisée de Stripe. Les contacts sont ajoutés dès le paiement confirmé et se reportent de mois en mois.` : ''}
        confirmer={{ label: 'Payer', onClick: acheterProspection }}
        annuler={{ onClick: () => setAchatProspection(false) }}
        enCours={envoi}
      />
      <Confirmation
        ouvert={achat !== null}
        titre={achat !== null && p.recharges ? `Ajouter ${p.recharges.packs[achat].credits} crédits ?` : ''}
        message={achat !== null && p.recharges ? (p.recharges.paiement_en_ligne
          ? `${eur(p.recharges.packs[achat].prix)} HT (${tvaTexte(p.abonnement?.tva_pourcent ?? null)}), réglés sur la page de paiement sécurisée de Stripe. Les crédits sont ajoutés dès le paiement confirmé et se reportent de mois en mois.`
          : `${eur(p.recharges.packs[achat].prix)} HT, ajoutés à votre prochaine facture. Les crédits sont disponibles tout de suite et se reportent de mois en mois.`) : ''}
        confirmer={{ label: p.recharges?.paiement_en_ligne ? 'Payer' : 'Ajouter les crédits', onClick: acheter }}
        annuler={{ onClick: () => setAchat(null) }}
        enCours={envoi}
      />
      <Confirmation
        ouvert={ajout !== null}
        titre={ajout ? `Ajouter ${p.agents.find((x) => x.id === ajout)?.prenom ?? 'cet agent'} à votre équipe ?` : ''}
        message={(() => {
          const a = p.abonnement;
          if (a && !a.ancienne_grille) return "L'agent rejoint votre équipe tout de suite, sans supplément : votre contrat comprend des agents illimités.";
          const plus = a?.agent_suivant_ht != null ? eur(a.agent_suivant_ht) : null;
          if (a?.statut && EN_COURS.includes(a.statut)) return `Votre abonnement augmente${plus ? ` de ${plus} HT par mois` : ''} ; la différence pour le mois en cours est calculée au prorata sur votre prochaine facture.`;
          if (me.essai && !essaiFini) return `L'agent est disponible tout de suite, sans frais pendant l'essai.${plus ? ` Il ajoutera ${plus} HT par mois à votre abonnement si vous vous abonnez.` : ''}`;
          return `L'agent rejoint votre équipe.${plus ? ` Il ajoute ${plus} HT par mois à votre abonnement.` : ''}`;
        })()}
        confirmer={{ label: 'Ajouter', onClick: ajouterAgent }}
        annuler={{ onClick: () => setAjout(null) }}
        enCours={envoi}
      />
      <Confirmation
        ouvert={majAbo}
        titre="Mettre à jour votre abonnement ?"
        message={p.abonnement ? `Nouveau montant : ${eur(p.abonnement.estimation_ht)} HT par mois. La différence pour le mois en cours est calculée au prorata sur votre prochaine facture.` : ''}
        confirmer={{ label: 'Mettre à jour', onClick: () => versStripe('abonnement_synchroniser') }}
        annuler={{ onClick: () => setMajAbo(false) }}
        enCours={envoi}
      />
      <Confirmation
        ouvert={demandeSuspension}
        titre="Suspendre tous les agents ?"
        message="Plus aucune mission ne sera traitée tant que vous n'aurez pas relancé l'espace. Les conversations en cours seront interrompues."
        confirmer={{ label: 'Suspendre', danger: true, onClick: appliquerBascule }}
        annuler={{ onClick: () => setDemandeSuspension(false) }}
        enCours={envoi}
      />
      {proprietaire && p.abonnement?.statut && EN_COURS.includes(p.abonnement.statut) && (
        <p className="pt-6 text-center text-xs text-neutral-400">
          <button type="button" disabled={envoi} onClick={() => versStripe('abonnement_resilier')} className="underline decoration-neutral-300 hover:text-neutral-600">
            Résilier mon abonnement
          </button>
        </p>
      )}
    </div>
  );
}
