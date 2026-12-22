import { useEffect, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { CalendarOff, Clock, GripVertical, Phone } from 'lucide-react';
import { fullName } from '@/lib/utils';
import { aujourdhuiReunion, creneauDuJour, deReunion, enHeure, estDemoSite, repartir, versChamp, type ActionACaser } from '@/lib/agenda';
import type { AgendaLigne } from '@/lib/database.types';

/** Hauteur d'une heure, en pixels : un appel de 15 minutes doit rester lisible. */
const PX_HEURE = 76;
const PAS = 15;
const px = (min: number) => (min / 60) * PX_HEURE;
/** Appels et tâches se déplacent ; un rendez-vous convenu avec un client, non. */
const deplacable = (l: AgendaLigne) => l.source === 'action' && l.visible && l.famille !== 'rdv_client' && !estDemoSite(l) && l.statut === 'valide';

export type Colonne = { id: string | null; nom: string; deposable: boolean };

/** Zone cliquable d'un élément déplaçable : un vrai <button> empêcherait de le glisser dans Firefox. */
function Zone({ onClic, inactif, className, children }: { onClic: () => void; inactif?: boolean; className: string; children: ReactNode }) {
  return (
    <div role="button" tabIndex={inactif ? -1 : 0} aria-disabled={inactif} className={`${className} ${inactif ? '' : 'cursor-pointer'}`}
      onClick={() => { if (!inactif) onClic(); }}
      onKeyDown={(ev) => { if (!inactif && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); onClic(); } }}>
      {children}
    </div>
  );
}

/** Journée par personne : une colonne chacun, et à gauche les appels et tâches sans heure, à glisser dans un créneau. */
export default function GrilleJour({ jour, colonnes, lignes, aCaser, couleurSession, detail, statut, onOuvrir, onContexte, onCreer, onPlacer, onSortir, onChoisirHeure, onOuvrirAction, voirACaser, charge }: {
  /** AAAA-MM-JJ, à La Réunion. */
  jour: string;
  /** `id` nul : formations dont le formateur n'est relié à aucun compte. */
  colonnes: Colonne[];
  lignes: AgendaLigne[];
  aCaser: ActionACaser[];
  couleurSession: (id: string) => string | undefined;
  detail: (l: AgendaLigne) => string;
  statut: (l: AgendaLigne) => ReactNode;
  onOuvrir: (l: AgendaLigne) => void;
  onContexte: (ev: MouseEvent, l: AgendaLigne) => void;
  onCreer: (ev: MouseEvent, profil: string | null, heure: string) => void;
  onPlacer: (id: string, profil: string, heure: string) => void;
  /** Remet une action déjà placée parmi celles à caser. */
  onSortir: (id: string) => void;
  onChoisirHeure: (a: ActionACaser) => void;
  onOuvrirAction: (a: ActionACaser) => void;
  voirACaser: boolean;
  /** Personne chargée de l'action, quand plusieurs agendas sont affichés. */
  charge: (a: ActionACaser) => string;
}) {
  // Élément en cours de glissement : `placee` s'il vient de la grille.
  const [glisse, setGlisse] = useState<{ id: string; placee: boolean } | null>(null);
  const [cible, setCible] = useState<{ colonne: string; min: number } | null>(null);
  const [surListe, setSurListe] = useState(false);
  const finGlisse = () => { setGlisse(null); setCible(null); setSurListe(false); };

  // Trait de l'heure qu'il est, rafraîchi chaque minute.
  const [maintenant, setMaintenant] = useState(() => versChamp(new Date().toISOString()));
  useEffect(() => {
    const t = setInterval(() => setMaintenant(versChamp(new Date().toISOString())), 60_000);
    return () => clearInterval(t);
  }, []);
  const minMaintenant = maintenant.slice(0, 10) === jour ? Number(maintenant.slice(11, 13)) * 60 + Number(maintenant.slice(14, 16)) : null;

  const debutJour = deReunion(`${jour}T00:00`);
  const finJour = new Date(new Date(debutJour).getTime() + 86400_000).toISOString();
  const duJour = lignes
    .filter((l) => new Date(l.debut) < new Date(finJour) && new Date(l.fin) > new Date(debutJour) && (l.source !== 'action' || l.heure_fixe))
    .map((l) => ({ l, c: creneauDuJour(l, jour) }));
  const entieres = duJour.filter((x) => !x.c);
  const blocs = duJour.flatMap((x) => (x.c ? [{ l: x.l, ...x.c }] : []));

  // 7 h – 20 h, élargi si quelque chose commence plus tôt ou finit plus tard.
  const h0 = Math.floor(Math.min(7 * 60, ...blocs.map((b) => b.debut)) / 60);
  const h1 = Math.ceil(Math.max(20 * 60, ...blocs.map((b) => b.fin)) / 60);
  const heures = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);
  const dans = (l: AgendaLigne, c: Colonne) => (c.id ? l.profils.includes(c.id) : l.profils.length === 0);

  const minuteSous = (ev: { clientY: number; currentTarget: Element }, arrondi: (n: number) => number) => {
    const y = ev.clientY - ev.currentTarget.getBoundingClientRect().top;
    const min = h0 * 60 + arrondi(((y / PX_HEURE) * 60) / PAS) * PAS;
    return Math.max(h0 * 60, Math.min(min, h1 * 60 - PAS));
  };
  const prendre = (ev: DragEvent, id: string, placee: boolean) => {
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', id); // requis par Firefox
    // Après le départ du glissement : modifier la page pendant dragstart l'annule dans Chrome.
    setTimeout(() => setGlisse({ id, placee }), 0);
  };

  const bloc = (b: { l: AgendaLigne; debut: number; fin: number; rang: number; rangs: number }) => {
    const { l } = b;
    const haut = Math.max(px(b.fin - b.debut), px(PAS)) - 2;
    const couleur = l.source === 'session' ? couleurSession(l.id) ?? '#7a6f64' : undefined;
    const ton = couleur ? 'border-transparent text-white'
      : l.source === 'action' && l.famille !== 'rdv_client' ? 'border-sky-500/50 bg-sky-500/15 text-sky-800 dark:text-sky-200'
        : l.famille === 'personnel' ? 'border-neutral-500/50 bg-neutral-500/15 text-fg'
          : 'border-violet-500/50 bg-violet-500/15 text-violet-800 dark:text-violet-200';
    const bouge = deplacable(l);
    const titre = l.contact_nom ?? l.titre;
    const info = detail(l);
    return (
      <div key={`${l.source}-${l.id}`} draggable={bouge} onDragStart={(ev) => prendre(ev, l.id, true)} onDragEnd={finGlisse}
        onClick={(ev) => ev.stopPropagation()} onContextMenu={(ev) => onContexte(ev, l)}
        className={`absolute flex items-start overflow-hidden rounded border text-xs ${ton} ${bouge ? 'cursor-grab' : ''} ${l.statut === 'envisage' ? 'border-dashed !border-current opacity-75' : l.statut === 'non_realise' || l.statut === 'realise' ? 'opacity-60' : ''} ${glisse && glisse.id !== l.id ? 'pointer-events-none' : ''}`}
        style={{ top: px(b.debut - h0 * 60) + 1, height: haut, left: `calc(${(b.rang / b.rangs) * 100}% + 2px)`, width: `calc(${100 / b.rangs}% - 4px)`, backgroundColor: couleur }}
        title={[`${enHeure(b.debut)} – ${enHeure(b.fin % 1440)}`, l.contact_nom, l.titre, info].filter(Boolean).join(' — ')}>
        {statut(l)}
        <Zone onClic={() => onOuvrir(l)} inactif={!l.visible}
          className={`flex h-full min-w-0 flex-1 flex-col items-stretch justify-start overflow-hidden px-1 text-left leading-[17px] ${l.statut === 'non_realise' ? 'line-through' : ''}`}>
          <span className="block truncate font-medium"><span className="tabular-nums">{enHeure(b.debut)}</span> {titre}</span>
          {haut > 34 && l.contact_nom && <span className="block truncate opacity-80">{l.titre}</span>}
          {haut > 50 && info && <span className="block truncate opacity-80">{info}</span>}
        </Zone>
      </div>
    );
  };

  const enRetard = aCaser.filter((a) => a.date_action < jour);
  const duJourACaser = aCaser.filter((a) => a.date_action === jour);
  const carte = (a: ActionACaser) => (
    <li key={a.id} draggable onDragStart={(ev) => prendre(ev, a.id, false)} onDragEnd={finGlisse}
      className={`flex cursor-grab items-start gap-1.5 rounded border border-sky-500/30 bg-surface p-2 text-sm ${glisse?.id === a.id ? 'opacity-40' : ''}`}>
      <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
      <Zone onClic={() => onOuvrirAction(a)} className="min-w-0 flex-1 text-left">
        <span className="flex items-center gap-1 font-medium text-fg">
          {a.type === 'appel' && <Phone className="h-3 w-3 shrink-0 text-sky-600" />}
          <span className="truncate">{a.contacts ? fullName(a.contacts.prenom, a.contacts.nom) : 'Contact'}</span>
        </span>
        <span className="line-clamp-2 text-xs text-muted">{a.description}</span>
        {charge(a) && <span className="block text-[11px] text-muted">Pour {charge(a)}</span>}
        {a.date_action < jour && <span className="text-[11px] text-amber-700 dark:text-amber-400">Prévu le {a.date_action.slice(8)}/{a.date_action.slice(5, 7)}</span>}
      </Zone>
      <button type="button" onClick={() => onChoisirHeure(a)} title="Choisir l'heure" aria-label="Choisir l'heure"
        className="rounded p-1 text-muted hover:bg-surface-2 hover:text-fg"><Clock className="h-3.5 w-3.5" /></button>
    </li>
  );

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      {voirACaser && (
        <aside
          onDragOver={(ev) => { if (glisse?.placee) { ev.preventDefault(); setSurListe(true); } }}
          onDragLeave={() => setSurListe(false)}
          onDrop={(ev) => { ev.preventDefault(); if (glisse?.placee) onSortir(glisse.id); finGlisse(); }}
          className={`shrink-0 rounded-lg border p-3 lg:sticky lg:top-4 lg:max-h-[85vh] lg:w-64 lg:overflow-y-auto ${surListe ? 'border-brand-500 bg-brand-500/10' : 'border-line bg-surface-2'}`}>
          <h3 className="text-sm font-semibold text-fg">{jour === aujourdhuiReunion() ? "À caser aujourd'hui" : 'À caser ce jour'} ({duJourACaser.length})</h3>
          <p className="mb-2 mt-0.5 text-xs text-muted">Appels et tâches sans heure convenue. Glissez-les dans un créneau, ou choisissez l'heure.</p>
          <ul className="max-h-72 space-y-1.5 overflow-y-auto lg:max-h-none">{duJourACaser.map(carte)}</ul>
          {duJourACaser.length === 0 && <p className="text-xs text-muted">Rien à caser.</p>}
          {enRetard.length > 0 && (
            <details className="mt-3 border-t border-line pt-2">
              <summary className="cursor-pointer text-sm font-medium text-amber-700 dark:text-amber-400">En retard ({enRetard.length})</summary>
              <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto lg:max-h-none">{enRetard.map(carte)}</ul>
            </details>
          )}
        </aside>
      )}

      <div className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-line">
        <div className="grid" style={{ gridTemplateColumns: `48px repeat(${colonnes.length}, minmax(150px, 1fr))` }}>
          <div className="sticky left-0 z-20 border-b border-line bg-surface" />
          {colonnes.map((c) => (
            <div key={c.id ?? 'sans'} className="border-b border-l border-line bg-surface px-2 py-1.5">
              <p className="truncate text-sm font-semibold text-fg" title={c.id ? c.nom : "Le formateur n'est pas choisi, ou n'est relié à aucun compte (page Formateurs)"}>{c.nom}</p>
              <div className="mt-1 space-y-1 empty:hidden">
                {entieres.filter(({ l }) => dans(l, c)).map(({ l }) => (
                  <div key={l.id} onContextMenu={(ev) => onContexte(ev, l)}
                    className={`flex items-center rounded border border-neutral-500/50 bg-neutral-500/15 text-xs text-fg ${l.statut === 'envisage' ? 'border-dashed opacity-75' : ''}`}>
                    {statut(l)}
                    <button type="button" onClick={() => onOuvrir(l)} disabled={!l.visible} title={l.titre} className={`flex min-w-0 flex-1 items-center gap-1 px-1 py-0.5 text-left ${l.statut === 'non_realise' ? 'line-through opacity-60' : ''}`}>
                      <CalendarOff className="h-3 w-3 shrink-0" /><span className="truncate">{l.titre}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div className="sticky left-0 z-20 bg-surface">
            {heures.map((h) => <div key={h} className="pr-1.5 text-right text-[11px] tabular-nums text-muted" style={{ height: PX_HEURE }}>{h} h</div>)}
          </div>
          {colonnes.map((c) => {
            const cle = c.id ?? 'sans';
            const accepte = !!glisse && c.deposable;
            const absent = entieres.some(({ l }) => dans(l, c) && l.bloquant);
            return (
              <div key={cle} data-colonne={cle}
                className={`relative cursor-pointer border-l border-line ${absent ? 'bg-neutral-500/10' : ''} ${glisse && !c.deposable ? 'opacity-40' : ''}`}
                style={{
                  height: heures.length * PX_HEURE,
                  backgroundImage: 'linear-gradient(to bottom, rgb(128 128 128 / .28) 1px, transparent 1px)', backgroundSize: `100% ${PX_HEURE}px`,
                }}
                title={glisse ? undefined : 'Cliquez pour ajouter à cette heure'}
                onClick={(ev) => onCreer(ev, c.id, enHeure(minuteSous(ev, (n) => Math.floor(n / 2) * 2)))}
                onDragOver={(ev) => {
                  if (!accepte) return;
                  ev.preventDefault();
                  const min = minuteSous(ev, Math.floor);
                  setCible((p) => (p?.colonne === cle && p.min === min ? p : { colonne: cle, min }));
                }}
                onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setCible(null); }}
                onDrop={(ev) => {
                  ev.preventDefault();
                  if (accepte && c.id) onPlacer(glisse.id, c.id, enHeure(minuteSous(ev, Math.floor)));
                  finGlisse();
                }}>
                {repartir(blocs.filter(({ l }) => dans(l, c))).map(bloc)}
                {cible?.colonne === cle && (
                  <div className="pointer-events-none absolute inset-x-0.5 z-10 rounded border-2 border-brand-500 bg-brand-500/20 px-1 text-[11px] font-semibold leading-[14px] text-fg"
                    style={{ top: px(cible.min - h0 * 60), height: px(PAS) }}>{enHeure(cible.min)}</div>
                )}
                {minMaintenant !== null && minMaintenant >= h0 * 60 && minMaintenant < h1 * 60 && (
                  <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-red-500" style={{ top: px(minMaintenant - h0 * 60) }} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
