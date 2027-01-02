import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Check, Play, RotateCcw } from 'lucide-react';
import { EQUIPE, planifier, type AgentId, type Etape } from '../bureau/analyse';

/**
 * Bureau virtuel de la page d'accueil : le visiteur écrit une demande et regarde
 * l'équipe la traiter (Léa prend la commande, les spécialistes se passent le travail,
 * réunion, résultat). C'est une mise en scène : aucun appel à l'IA, le parcours vient
 * de `planifier` (mots-clés de la demande).
 *
 * Images (public/agents-ia/bureau) : décor `bureau.webp` 1344 × 768 et une planche par
 * agent, 6 poses de 150 × 240 côte à côte (repos, marche 1, marche 2, travail, parole,
 * bravo), personnage tourné vers la droite, pieds en bas au centre de la case.
 * Toutes les coordonnées ci-dessous sont en pixels du décor.
 */

const L = 1344;
const H = 768;
type Pt = [number, number];
const POSE = { repos: 0, travail: 3, parle: 4, bravo: 5 } as const;

// Couloir de circulation autour de la table de réunion : on ne traverse pas les meubles.
const ANNEAU: Pt[] = [[545, 430], [610, 490], [700, 510], [790, 470], [820, 410], [760, 360], [660, 345], [585, 370]];

// maison : place de l'agent à son poste ; visite : où se tient celui qui vient le voir ;
// noeud : son accès au couloir (et sa place en réunion) ; miroir : tourné vers la gauche à son poste.
const POSTES: Record<AgentId, { maison: Pt; visite: Pt; noeud: number; miroir: boolean }> = {
  lea: { maison: [612, 335], visite: [655, 362], noeud: 7, miroir: true },
  hugo: { maison: [392, 452], visite: [452, 456], noeud: 0, miroir: true },
  sam: { maison: [636, 546], visite: [684, 560], noeud: 1, miroir: true },
  ines: { maison: [706, 336], visite: [748, 366], noeud: 6, miroir: false },
  mael: { maison: [908, 516], visite: [866, 488], noeud: 3, miroir: false },
  theo: { maison: [738, 600], visite: [696, 576], noeud: 2, miroir: false },
  nora: { maison: [872, 412], visite: [830, 432], noeud: 4, miroir: false },
};
const IDS = Object.keys(POSTES) as AgentId[];

const EXEMPLES = [
  'Prépare-moi un brief sur les posts réseaux sociaux',
  'Trouve des prospects et prépare un devis',
  'Rédige une annonce de recrutement',
  'Un article de blog et mes CGV',
];

class Arret extends Error {}
type Etat = { x: number; y: number; pose: number; miroir: boolean; noeud: number; bulle: string };

const etatInitial = (): Record<AgentId, Etat> =>
  Object.fromEntries(IDS.map((id) => {
    const p = POSTES[id];
    return [id, { x: p.maison[0], y: p.maison[1], pose: POSE.repos, miroir: p.miroir, noeud: p.noeud, bulle: '' }];
  })) as Record<AgentId, Etat>;

/** Noeuds du couloir à parcourir de `de` à `vers`, par le côté le plus court. */
function couloir(de: number, vers: number): Pt[] {
  const n = ANNEAU.length;
  const avant = (vers - de + n) % n;
  const pas = avant <= n - avant ? 1 : -1;
  const points: Pt[] = [ANNEAU[de]];
  for (let i = de; i !== vers;) { i = (i + pas + n) % n; points.push(ANNEAU[i]); }
  return points;
}

export default function BureauVirtuel({ lienEssai }: { lienEssai: string }) {
  const [demande, setDemande] = useState(EXEMPLES[0]);
  const [phase, setPhase] = useState<'repos' | 'travail' | 'fini'>('repos');
  const [etapes, setEtapes] = useState<Etape[]>([]);
  const [actif, setActif] = useState<AgentId | 'reunion' | null>(null);
  const [legende, setLegende] = useState('Écrivez une demande : l’équipe se met au travail sous vos yeux.');

  const scene = useRef<HTMLDivElement>(null);
  const persos = useRef<Partial<Record<AgentId, HTMLDivElement | null>>>({});
  const bulles = useRef<Partial<Record<AgentId, HTMLDivElement | null>>>({});
  const etat = useRef(etatInitial());
  const tour = useRef(0);
  const dejaJoue = useRef(false);

  const dessiner = useCallback((id: AgentId) => {
    const e = etat.current[id];
    const el = persos.current[id];
    if (el) {
      el.style.left = `${(e.x / L) * 100}%`;
      el.style.top = `${(e.y / H) * 100}%`;
      el.style.zIndex = String(Math.round(e.y));
      const planche = el.firstElementChild as HTMLElement;
      planche.style.backgroundPositionX = `${e.pose * 20}%`;
      planche.style.transform = e.miroir ? 'scaleX(-1)' : '';
    }
    const b = bulles.current[id];
    if (b) {
      b.style.left = `${(e.x / L) * 100}%`;
      b.style.top = `${((e.y - 98) / H) * 100}%`;
      b.style.opacity = e.bulle ? '1' : '0';
      if (e.bulle) b.firstElementChild!.textContent = e.bulle;
    }
  }, []);

  const remettre = useCallback(() => {
    etat.current = etatInitial();
    IDS.forEach(dessiner);
  }, [dessiner]);

  useEffect(() => {
    remettre();
    const tours = tour;
    return () => { tours.current++; };
  }, [remettre]);

  const lancer = useCallback(async (texte: string) => {
    const n = ++tour.current;
    const vivant = () => { if (tour.current !== n) throw new Arret(); };
    const calme = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const plan = planifier(texte);
    const nom = (id: AgentId) => EQUIPE[id].prenom;

    const attendre = (ms: number) => new Promise<void>((ok, ko) => {
      setTimeout(() => { try { vivant(); ok(); } catch (e) { ko(e); } }, ms);
    });
    const poser = (id: AgentId, pose: number, miroir?: boolean) => {
      const e = etat.current[id];
      e.pose = pose;
      if (miroir !== undefined) e.miroir = miroir;
      dessiner(id);
    };
    const dire = async (id: AgentId, bulle: string, ms: number, pose: number = POSE.parle) => {
      const e = etat.current[id];
      e.bulle = bulle; e.pose = pose; dessiner(id);
      setLegende(`${nom(id)} : ${bulle}`);
      await attendre(ms);
      e.bulle = ''; e.pose = POSE.repos; dessiner(id);
    };
    const avancer = (id: AgentId, vers: Pt) => new Promise<void>((ok, ko) => {
      const e = etat.current[id];
      const [x0, y0] = [e.x, e.y];
      const distance = Math.hypot(vers[0] - x0, vers[1] - y0);
      if (distance < 2 || calme) { e.x = vers[0]; e.y = vers[1]; dessiner(id); ok(); return; }
      if (Math.abs(vers[0] - x0) > 6) e.miroir = vers[0] < x0;
      const duree = (distance / 210) * 1000;
      const debut = performance.now();
      const image = (t: number) => {
        try { vivant(); } catch (err) { ko(err); return; }
        const k = Math.min(1, (t - debut) / duree);
        e.x = x0 + (vers[0] - x0) * k;
        e.y = y0 + (vers[1] - y0) * k;
        e.pose = 1 + (Math.floor((t - debut) / 170) % 2);
        dessiner(id);
        if (k < 1) requestAnimationFrame(image); else ok();
      };
      requestAnimationFrame(image);
    });
    /** Emprunte le couloir jusqu'au noeud voulu, puis rejoint le point d'arrivée. */
    const aller = async (id: AgentId, noeud: number, arrivee: Pt) => {
      const e = etat.current[id];
      for (const p of [...couloir(e.noeud, noeud), arrivee]) await avancer(id, p);
      e.noeud = noeud; e.pose = POSE.repos; dessiner(id);
    };
    const visiter = (id: AgentId, hote: AgentId) => aller(id, POSTES[hote].noeud, POSTES[hote].visite);
    const rentrer = async (id: AgentId) => {
      await aller(id, POSTES[id].noeud, POSTES[id].maison);
      poser(id, POSE.repos, POSTES[id].miroir);
    };
    // Un retour au poste se fait pendant que la suite continue : son arrêt ne doit rien casser.
    // On attend qu'il soit arrivé (`arrive`) avant de redéplacer le même agent.
    const retours = new Map<AgentId, Promise<void>>();
    const enFond = (id: AgentId) => { retours.set(id, rentrer(id).catch(() => undefined)); };
    const arrive = async (id: AgentId) => { await retours.get(id); vivant(); };
    const regarder = (id: AgentId, cible: AgentId) => poser(id, etat.current[id].pose, etat.current[cible].x < etat.current[id].x);

    setEtapes(plan);
    setPhase('travail');
    remettre();
    try {
      // 1. Léa prend la commande au grand tableau et rédige le brief.
      setActif('lea');
      await dire('lea', 'Une commande arrive !', 1500);
      await dire('lea', plan.length ? 'Je rédige le brief' : 'Je m’en occupe', 2400, POSE.travail);

      // 2. Le travail passe de spécialiste en spécialiste.
      let porteur: AgentId = 'lea';
      for (const etape of plan) {
        const s = etape.agent;
        setLegende(`${nom(porteur)} va voir ${nom(s)}`);
        await visiter(porteur, s);
        regarder(porteur, s); regarder(s, porteur);
        await dire(porteur, porteur === 'lea' ? `${nom(s)}, voici le brief` : `À toi, ${nom(s)} !`, 1700);
        await dire(s, 'Je m’en occupe', 1200);
        enFond(porteur);
        setActif(s);
        poser(s, POSE.repos, POSTES[s].miroir);
        await dire(s, etape.action, 2800, POSE.travail);
        porteur = s;
      }

      // 3. Le dernier rapporte le travail à Léa.
      if (porteur !== 'lea') {
        setLegende(`${nom(porteur)} retourne voir Léa`);
        await arrive('lea');
        await visiter(porteur, 'lea');
        regarder(porteur, 'lea'); regarder('lea', porteur);
        await dire(porteur, 'C’est prêt, Léa', 1500);
        await dire('lea', 'On fait le point !', 1500);
      }

      // 4. Réunion autour de la table, puis livraison.
      const presents: AgentId[] = ['lea', ...plan.map((e) => e.agent)];
      if (presents.length > 1) {
        setActif('reunion');
        setLegende('Réunion : l’équipe relit le travail ensemble');
        await Promise.all(presents.map((id) => arrive(id)));
        await Promise.all(presents.map((id) => aller(id, POSTES[id].noeud, ANNEAU[POSTES[id].noeud])));
        presents.forEach((id) => poser(id, POSE.repos, etat.current[id].x > 675));
        await dire('lea', 'On relit ensemble', 1500);
        for (const id of presents.slice(1)) await dire(id, 'Validé de mon côté', 1100);
      }
      presents.forEach((id) => { etat.current[id].bulle = ''; poser(id, POSE.bravo); });
      etat.current.lea.bulle = 'Prêt, à vous de valider !';
      dessiner('lea');
      setLegende('Léa : Prêt, à vous de valider !');
      setPhase('fini');
      await attendre(2600);
      etat.current.lea.bulle = '';
      presents.forEach(enFond);
      setActif(null);
    } catch (e) {
      if (!(e instanceof Arret)) throw e;
    }
  }, [dessiner, remettre]);

  // Premier passage à l'écran : l'exemple se joue seul, une fois (sauf mouvement réduit).
  useEffect(() => {
    const el = scene.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const obs = new IntersectionObserver(([entree]) => {
      if (entree.isIntersecting && !dejaJoue.current) { dejaJoue.current = true; void lancer(EXEMPLES[0]); }
    }, { threshold: 0.5 });
    obs.observe(el);
    return () => obs.disconnect();
  }, [lancer]);

  const envoyer = (e: FormEvent) => {
    e.preventDefault();
    const texte = demande.trim();
    if (!texte) return;
    dejaJoue.current = true;
    void lancer(texte);
    scene.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const parcours: (AgentId | 'reunion')[] = ['lea', ...etapes.map((e) => e.agent), ...(etapes.length ? ['reunion' as const] : [])];

  return (
    <div>
      <form onSubmit={envoyer} className="flex flex-col gap-2 sm:flex-row">
        <label className="flex-1">
          <span className="sr-only">Votre demande à l’équipe</span>
          <input value={demande} onChange={(e) => setDemande(e.target.value)} maxLength={160}
            placeholder="Demandez quelque chose à l’équipe…"
            className="w-full border border-white/20 bg-white/5 px-4 py-3 text-sm text-white outline-none placeholder:text-neutral-500 focus:border-orange-400" />
        </label>
        <button type="submit" className="inline-flex items-center justify-center gap-2 bg-orange-500 px-6 py-3 text-sm font-semibold text-neutral-950 hover:bg-orange-400">
          {phase === 'repos' ? <Play className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
          {phase === 'repos' ? 'Lancer la demande' : 'Relancer'}
        </button>
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {EXEMPLES.map((ex) => (
          <button key={ex} type="button" onClick={() => { setDemande(ex); dejaJoue.current = true; void lancer(ex); }}
            className="rounded-full border border-white/15 px-3 py-1 text-xs text-neutral-300 hover:border-orange-400 hover:text-white">
            {ex}
          </button>
        ))}
      </div>

      {/* La scène : décor, personnages triés par profondeur, bulles au-dessus de tout. */}
      <div ref={scene} aria-hidden="true"
        className="relative -mx-4 mt-6 select-none overflow-hidden border-y sm:mx-0 sm:border border-white/10 bg-[#2f2118] [container-type:inline-size]"
        style={{ aspectRatio: `${L} / ${H}` }}>
        {/* Sur mobile, on resserre le cadre sur la pièce (le décor a de larges marges sombres). */}
        <div className="absolute inset-0 max-sm:scale-[1.24]">
        <img src="/agents-ia/bureau/bureau.webp" alt="" width={L} height={H} loading="lazy" className="absolute inset-0 h-full w-full" />
        {IDS.map((id) => (
          <div key={id} ref={(el) => { persos.current[id] = el; }}
            className="absolute w-[8.2cqw] -translate-x-1/2 -translate-y-full" style={{ aspectRatio: '150 / 240' }}>
            <div className="h-full w-full bg-no-repeat" style={{ backgroundImage: `url(/agents-ia/bureau/${id}.webp)`, backgroundSize: '600% 100%' }} />
            <span className="absolute left-1/2 top-full -translate-x-1/2 whitespace-nowrap bg-neutral-950/80 px-1.5 font-mono text-[clamp(7px,0.95cqw,11px)] leading-[1.6] text-white"
              style={{ boxShadow: `inset 0 -2px 0 ${EQUIPE[id].couleur}` }}>
              {EQUIPE[id].prenom}
            </span>
          </div>
        ))}
        {IDS.map((id) => (
          <div key={id} ref={(el) => { bulles.current[id] = el; }}
            className="pointer-events-none absolute z-[2000] -translate-x-1/2 -translate-y-full opacity-0 transition-opacity duration-150">
            <p className="relative max-w-[26cqw] whitespace-nowrap border-2 border-neutral-950 bg-white px-[0.9cqw] py-[0.45cqw] text-[clamp(9px,1.25cqw,15px)] font-semibold leading-tight text-neutral-950" />
            <span className="mx-auto block h-0 w-0 border-x-[0.6cqw] border-t-[0.8cqw] border-x-transparent border-t-neutral-950" />
          </div>
        ))}
        </div>
      </div>

      {/* Suivi du parcours, lisible aussi par les lecteurs d'écran. */}
      <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-2 text-xs">
        {phase !== 'repos' && parcours.map((p, i) => {
          const fait = phase === 'fini' || (actif !== null && parcours.indexOf(actif) > i);
          const enCours = phase === 'travail' && actif === p;
          return (
            <span key={`${p}-${i}`} className="flex items-center gap-2">
              {i > 0 && <ArrowRight className="h-3 w-3 text-neutral-600" />}
              <span className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${enCours ? 'border-orange-400 text-white' : fait ? 'border-white/15 text-neutral-300' : 'border-white/10 text-neutral-500'}`}>
                {p === 'reunion'
                  ? 'Réunion'
                  : <><span className="h-2 w-2 rounded-full" style={{ background: EQUIPE[p].couleur }} />{EQUIPE[p].prenom} · {EQUIPE[p].metier}</>}
                {fait && <Check className="h-3 w-3 text-emerald-400" />}
              </span>
            </span>
          );
        })}
      </div>
      <p className="mt-3 min-h-[1.5rem] text-sm text-neutral-300" role="status" aria-live="polite">{legende}</p>

      {phase === 'fini' && (
        <div className="mt-4 border border-white/15 bg-white/5 p-5">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-orange-400">Prêt pour votre validation</p>
          <ul className="mt-3 space-y-1.5 text-sm text-neutral-200">
            <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /><span><b className="font-semibold text-white">Léa</b> · {etapes.length ? 'Le brief, puis la relecture d’ensemble' : 'Votre demande, traitée directement'}</span></li>
            {etapes.map((e) => (
              <li key={e.agent} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /><span><b className="font-semibold text-white">{EQUIPE[e.agent].prenom}</b> · {e.livrable}</span></li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-neutral-400">
            Ceci est une animation : elle montre comment l’équipe s’organise, sans produire le document.
            Dans votre espace, les agents font réellement le travail, avec vos prix, votre ton et vos clients.
          </p>
          <a href={lienEssai} className="mt-4 inline-flex items-center gap-2 bg-orange-500 px-5 py-2.5 text-sm font-semibold text-neutral-950 hover:bg-orange-400">
            Confier une vraie demande à mon équipe <ArrowRight className="h-4 w-4" />
          </a>
        </div>
      )}
    </div>
  );
}
