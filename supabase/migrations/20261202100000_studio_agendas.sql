-- Studio › Connecteurs › « Choisir les agendas » : agendas d'un compte connecté (Google,
-- Microsoft via Zernio) que les agents consultent, et celui où ils créent par défaut.
-- Une ligne par compte et par espace. Sans ligne : l'agenda principal seul, comme avant.
-- Aucune donnée existante n'est modifiée.

create table if not exists public.studio_agendas (
  workspace_id uuid not null references public.studio_workspaces(id) on delete cascade,
  compte_id    text not null,                 -- identifiant du compte Zernio (messagerie connectée)
  lus          jsonb not null default '[]',   -- [{ id, nom, lecture_seule }] : agendas consultés
  creation     text,                          -- id de l'agenda des nouveaux rendez-vous (null = principal)
  choisi_par   text,
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, compte_id)
);

-- Seul le service role (Edge Function studio) y écrit ; les managers du CRM la lisent.
alter table public.studio_agendas enable row level security;
drop policy if exists studio_agendas_manager on public.studio_agendas;
create policy studio_agendas_manager on public.studio_agendas for select to authenticated using (public.is_manager());

notify pgrst, 'reload schema';
