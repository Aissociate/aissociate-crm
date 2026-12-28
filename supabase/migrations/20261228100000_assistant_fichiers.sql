-- Fichiers confiés à l'assistant IA pour être rangés dans le CRM.
--
-- Zone de dépôt PRIVÉE : chaque utilisateur ne voit que ses propres dépôts. Le
-- fichier n'entre dans une fiche, un dossier ou l'espace documentaire qu'après
-- validation de la proposition de rangement (copie vers le bucket de destination).
-- Les dépôts sont supprimés au bout de 30 jours par la fonction rgpd-purge.
create table if not exists public.ai_fichiers (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  nom             text not null,
  chemin          text not null unique,
  taille          integer,
  statut          text not null default 'recu' check (statut in ('recu', 'lu', 'erreur')),
  analyse         jsonb,
  texte           text,
  erreur          text,
  created_at      timestamptz not null default now()
);
create index if not exists idx_ai_fichiers_conversation on public.ai_fichiers(conversation_id);
create index if not exists idx_ai_fichiers_user on public.ai_fichiers(user_id, created_at desc);

alter table public.ai_fichiers enable row level security;
drop policy if exists ai_fichiers_own on public.ai_fichiers;
create policy ai_fichiers_own on public.ai_fichiers
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and split_part(chemin, '/', 1) = auth.uid()::text);
revoke all on public.ai_fichiers from anon;
grant select, insert, update, delete on public.ai_fichiers to authenticated;
grant all on public.ai_fichiers to service_role;

insert into storage.buckets (id, name, public, file_size_limit) values ('assistant', 'assistant', false, 15728640)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
drop policy if exists "assistant_own" on storage.objects;
create policy "assistant_own" on storage.objects for all to authenticated
  using (bucket_id = 'assistant' and split_part(name, '/', 1) = auth.uid()::text)
  with check (bucket_id = 'assistant' and split_part(name, '/', 1) = auth.uid()::text);

notify pgrst, 'reload schema';
