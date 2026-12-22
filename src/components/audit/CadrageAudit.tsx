import type { ReactNode } from 'react';
import { Field } from '@/components/ui';
import {
  CATEGORIES, TYPES_AUDIT, type Cadrage, type Categorie, type TypeAudit,
} from '../../../supabase/functions/_shared/qualiopi_referentiel';

function Case({ coche, onChange, label, aide }: { coche: boolean; onChange: (v: boolean) => void; label: string; aide?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 py-1 text-sm text-fg">
      <input type="checkbox" checked={coche} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-brand-500" />
      <span>
        {label}
        {aide && <span className="block text-xs text-muted">{aide}</span>}
      </span>
    </label>
  );
}

function Bloc({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <fieldset className="border-t border-line pt-4 first:border-0 first:pt-0">
      <legend className="float-left mb-2 w-full text-sm font-semibold text-fg">{titre}</legend>
      <div className="clear-both space-y-1">{children}</div>
    </fieldset>
  );
}

/** Questionnaire de cadrage : ses réponses décident des indicateurs applicables. */
export function CadrageAudit({ cadrage, onChange }: { cadrage: Cadrage; onChange: (c: Cadrage) => void }) {
  const maj = (p: Partial<Cadrage>) => onChange({ ...cadrage, ...p });
  const basculer = (liste: Categorie[], id: Categorie, v: boolean) =>
    CATEGORIES.map((c) => c.id).filter((c) => (c === id ? v : liste.includes(c)));
  const formation = cadrage.categories.includes('formation');

  return (
    <div className="space-y-5">
      <Bloc titre="Catégories d'actions à certifier">
        {CATEGORIES.map((c) => (
          <Case
            key={c.id} label={c.label} aide={c.aide} coche={cadrage.categories.includes(c.id)}
            onChange={(v) => maj({
              categories: basculer(cadrage.categories, c.id, v),
              nouvelles_categories: v ? cadrage.nouvelles_categories : cadrage.nouvelles_categories.filter((x) => x !== c.id),
            })}
          />
        ))}
      </Bloc>

      <Bloc titre="Type d'audit">
        <Field label="Audit préparé">
          <select className="input" aria-label="Audit préparé" value={cadrage.type_audit} onChange={(e) => maj({ type_audit: e.target.value as TypeAudit })}>
            {TYPES_AUDIT.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </Field>
        {cadrage.type_audit === 'initial' && (
          <>
            <Case label="Première année d'activité" aide="Certaines exigences sont allégées à l'audit initial" coche={cadrage.premiere_annee} onChange={(v) => maj({ premiere_annee: v })} />
            {!cadrage.premiere_annee && cadrage.categories.map((id) => (
              <Case
                key={id} label={`Activité nouvelle : ${CATEGORIES.find((c) => c.id === id)?.label}`}
                coche={cadrage.nouvelles_categories.includes(id)}
                onChange={(v) => maj({ nouvelles_categories: basculer(cadrage.nouvelles_categories, id, v) })}
              />
            ))}
          </>
        )}
      </Bloc>

      {formation && (
        <Bloc titre="Actions de formation">
          <Case label="Prépare à une certification (RNCP ou RS)" coche={cadrage.certifiante} onChange={(v) => maj({ certifiante: v })} />
          <Case label="Au moins une formation de plus de 2 jours" coche={cadrage.plus_de_deux_jours} onChange={(v) => maj({ plus_de_deux_jours: v })} />
          <Case label="Formations en alternance" aide="Contrat de professionnalisation, hors apprentissage" coche={cadrage.alternance} onChange={(v) => maj({ alternance: v })} />
          <Case label="Stage en entreprise ou formation en situation de travail (AFEST)" coche={cadrage.periode_entreprise} onChange={(v) => maj({ periode_entreprise: v })} />
        </Bloc>
      )}

      <Bloc titre="Organisation">
        <Case label="Fait appel à des sous-traitants ou au portage salarial" coche={cadrage.recours_sous_traitance} onChange={(v) => maj({ recours_sous_traitance: v })} />
        <Case label="Accueille des personnes en situation de handicap" coche={cadrage.accueil_handicap} onChange={(v) => maj({ accueil_handicap: v })} />
        <Field label="Intervient pour le compte d'un autre organisme">
          <select className="input" aria-label="Intervient pour le compte d'un autre organisme" value={cadrage.pour_donneur_ordre} onChange={(e) => maj({ pour_donneur_ordre: e.target.value as Cadrage['pour_donneur_ordre'] })}>
            <option value="non">Non</option>
            <option value="en_partie">En partie</option>
            <option value="exclusivement">Exclusivement</option>
          </select>
        </Field>
      </Bloc>

      <Bloc titre="Modalités">
        <Case label="Présentiel" coche={cadrage.presentiel} onChange={(v) => maj({ presentiel: v })} />
        <Case label="Distance en direct (classe virtuelle)" coche={cadrage.distanciel_synchrone} onChange={(v) => maj({ distanciel_synchrone: v })} />
        <Case label="Distance en autonomie (plateforme)" coche={cadrage.distanciel_asynchrone} onChange={(v) => maj({ distanciel_asynchrone: v })} />
      </Bloc>

      <Bloc titre="Échantillon">
        <Field label="Sessions ou dossiers à contrôler" hint="Prévoir au moins un dossier par catégorie visée. Évitez les noms de stagiaires.">
          <textarea className="input min-h-[80px]" aria-label="Sessions ou dossiers à contrôler" value={cadrage.echantillon} onChange={(e) => maj({ echantillon: e.target.value })} />
        </Field>
      </Bloc>
    </div>
  );
}
