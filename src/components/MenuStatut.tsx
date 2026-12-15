import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';

export type OptionMenu = {
  v: string; label: string;
  /** Motif d'indisponibilité : l'option reste visible, grisée. */
  bloque?: string | null;
  /** Second niveau (ex. pourquoi l'événement n'a pas eu lieu). */
  suite?: { titre: string; options: { v: string; label: string }[] };
};

/** Petit menu flottant ouvert au point cliqué ; se ferme au clic dehors, au défilement ou avec Échap. */
export default function MenuStatut({ x, y, titre, options, actuel, sousActuel, onChoix, onClose }: {
  x: number; y: number; titre: string;
  options: OptionMenu[]; actuel: string; sousActuel?: string | null;
  onChoix: (v: string, sous?: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [niveau, setNiveau] = useState<OptionMenu | null>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  // Toujours entier à l'écran, y compris quand le second niveau l'agrandit.
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)),
    });
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [x, y, niveau]);

  useEffect(() => {
    const dehors = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const clavier = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const b = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
      const i = b.indexOf(document.activeElement as HTMLButtonElement);
      b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus();
    };
    document.addEventListener('pointerdown', dehors);
    document.addEventListener('scroll', dehors, true);
    document.addEventListener('keydown', clavier);
    return () => {
      document.removeEventListener('pointerdown', dehors);
      document.removeEventListener('scroll', dehors, true);
      document.removeEventListener('keydown', clavier);
    };
  }, [onClose]);

  const ligne = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-fg enabled:hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50';
  return createPortal(
    <div ref={ref} role="menu" aria-label={`Statut : ${titre}`} style={pos}
      className="card fixed z-50 w-60 p-1.5 shadow-lg">
      <p className="truncate px-2 pb-1 pt-0.5 text-xs font-semibold text-muted">{niveau?.suite?.titre ?? titre}</p>
      {niveau?.suite ? (
        <>
          {niveau.suite.options.map((o) => (
            <button key={o.v} type="button" role="menuitemradio" aria-checked={actuel === niveau.v && sousActuel === o.v}
              className={ligne} onClick={() => onChoix(niveau.v, o.v)}>
              <span className="flex-1">{o.label}</span>
              {actuel === niveau.v && sousActuel === o.v && <Check className="h-4 w-4 text-brand-600" />}
            </button>
          ))}
          <button type="button" role="menuitem" className={`${ligne} text-muted`} onClick={() => setNiveau(null)}>
            <ChevronLeft className="h-4 w-4" /> Retour
          </button>
        </>
      ) : options.map((o) => (
        <button key={o.v} type="button" role="menuitemradio" aria-checked={actuel === o.v} disabled={!!o.bloque} title={o.bloque ?? undefined}
          className={ligne} onClick={() => (o.suite ? setNiveau(o) : onChoix(o.v))}>
          <span className="flex-1">{o.label}{o.bloque && <span className="block text-xs text-muted">{o.bloque}</span>}</span>
          {actuel === o.v && <Check className="h-4 w-4 text-brand-600" />}
          {o.suite && <ChevronRight className="h-4 w-4 text-muted" />}
        </button>
      ))}
    </div>,
    document.body,
  );
}
