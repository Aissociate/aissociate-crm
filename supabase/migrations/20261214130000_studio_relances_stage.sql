-- Relance des espaces du Studio en Stage (supabase/functions/studio/relance_stage.ts).
--
-- Une ligne par relance envoyée. La clé unique (espace, motif, mois) garantit « au plus une
-- relance par motif et par mois » même si deux passages se chevauchent : la ligne est posée
-- avant l'e-mail. Sans cette table, la relance ne peut rien envoyer.
--
-- L'interrupteur est dans `parametres` (cle = 'studio_relance_stage') : posé ici ÉTEINT et
-- en passage à blanc. Pour lister les destinataires sans rien envoyer : actif = true.
-- Pour envoyer réellement : actif = true ET a_blanc = false.

create table if not exists public.studio_relances_stage (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.studio_workspaces(id) on delete cascade,
  motif        text not null check (motif in ('heures', 'inactif')),
  mois         text not null,                       -- « 2026-12 » (UTC, comme le quota du mois)
  email        text not null,
  contact_id   uuid references public.contacts(id) on delete set null,
  action_id    uuid references public.contact_actions(id) on delete set null,
  envoyee_le   timestamptz not null default now(),
  unique (workspace_id, motif, mois)
);
alter table public.studio_relances_stage enable row level security;

drop policy if exists studio_relances_stage_select on public.studio_relances_stage;
create policy studio_relances_stage_select on public.studio_relances_stage for select to authenticated using (is_manager());

insert into public.parametres (cle, valeur, description)
values ('studio_relance_stage', '{"actif": false, "a_blanc": true, "exclus": []}'::jsonb,
        'Relance des espaces Studio en stage : actif (interrupteur), a_blanc (liste sans envoi), exclus (adresses à ne plus relancer)')
on conflict (cle) do nothing;
