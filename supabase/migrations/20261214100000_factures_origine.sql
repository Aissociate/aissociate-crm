/*
  # Factures émises hors du CRM (reprise pour le bilan pédagogique et financier)

  Depuis novembre 2026, les factures sont émises dans un outil externe
  (numéros AA-MM-rang). Elles sont reprises dans `factures` par saisie ou par
  import (page « Factures émises »), sans lignes de prestation ni PDF.

  - `origine` : 'crm' (facture générée autrefois par le CRM) ou 'hors_crm'
    (reprise d'une facture émise ailleurs).
  - `client_nom` : nom du client tel qu'il figure sur la facture, quand aucune
    fiche du CRM n'y est rattachée.
  - `financement_type` : origine du financement pour le cadre C du bilan,
    quand la facture n'est rattachée à aucun financeur du CRM.

  Les factures déjà reprises à la main (numéro AA-MM-rang) passent en 'hors_crm'.
*/
alter table public.factures
  add column if not exists origine text not null default 'crm',
  add column if not exists client_nom text,
  add column if not exists financement_type text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'factures_origine_check') then
    alter table public.factures add constraint factures_origine_check
      check (origine in ('crm', 'hors_crm'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'factures_financement_type_check') then
    alter table public.factures add constraint factures_financement_type_check
      check (financement_type is null or financement_type in (
        'cpf', 'opco', 'france_travail', 'pole_emploi', 'conseil_regional',
        'transition_pro', 'agefice', 'entreprise', 'particulier', 'autre'));
  end if;
end $$;

update public.factures set origine = 'hors_crm'
  where origine = 'crm' and numero ~ '^\d{2}-\d{2}-\d+$';

create index if not exists idx_factures_date_emission on public.factures(date_emission);

notify pgrst, 'reload schema';
