/*
  # Messagerie : section « Spams »

  La relève IMAP ne lisait que la boîte de réception : un message classé par
  erreur en indésirable restait invisible dans le CRM (ticket « problème
  réception mail »). Le dossier spam est désormais relevé lui aussi, dans une
  table À PART : `emails` alimente le tableau de bord, les fiches contacts, la
  recherche, les badges et les agents IA, où un spam n'a rien à faire.

    emails_spam            copie des messages du dossier spam (lecture seule de la boîte)
    emails_spam_recuperer  « Ce n'est pas un spam » : déplace vers `emails`, non lu

  Droits : mêmes règles que `emails`. Un expéditeur inconnu n'est visible que de
  l'administrateur ; un spam venant de l'adresse d'un contact suit ce contact.

  Prod (hors Supabase) :
    ssh root@76.13.37.71 'docker exec -i aissociate-db psql -U postgres -d aissociate -v ON_ERROR_STOP=1 --single-transaction' < supabase/migrations/20261219100000_emails_spam.sql
  puis recharger le cache de schéma de l'API (GET sur une table inexistante après 10 s).
*/

create table if not exists public.emails_spam (
  id            uuid primary key default gen_random_uuid(),
  message_id    text not null unique,
  expediteur    text,
  destinataires text[] not null default '{}',
  sujet         text not null,
  corps         text,
  attachments   jsonb not null default '[]'::jsonb,
  contact_id    uuid references public.contacts(id) on delete set null,
  owner_id      uuid references public.profiles(id) on delete set null,
  sent_at       timestamptz,
  created_at    timestamptz not null default now()
);

create index if not exists idx_emails_spam_contact on public.emails_spam (contact_id);
create index if not exists idx_emails_spam_owner on public.emails_spam (owner_id);

alter table public.emails_spam enable row level security;

-- Insertion réservée à la relève (service_role).
revoke all on public.emails_spam from anon, authenticated;
grant select, delete on public.emails_spam to authenticated;
grant all on public.emails_spam to service_role;

drop policy if exists emails_spam_select on public.emails_spam;
create policy emails_spam_select on public.emails_spam for select to authenticated
  using (public.is_admin() or owner_id = auth.uid() or contact_id is not null);

drop policy if exists emails_spam_delete on public.emails_spam;
create policy emails_spam_delete on public.emails_spam for delete to authenticated
  using (
    public.is_admin() or owner_id = auth.uid()
    or (public.is_manager() and (contact_id is not null or owner_id is not null))
  );

-- SECURITY INVOKER : la RLS des deux tables décide de ce que l'appelant peut déplacer.
create or replace function public.emails_spam_recuperer(p_ids uuid[])
returns integer
language sql
security invoker
set search_path to 'public', 'pg_temp'
as $$
  with retires as (
    delete from public.emails_spam where id = any(p_ids) returning *
  ), remis as (
    insert into public.emails
      (direction, message_id, expediteur, destinataires, contact_id, owner_id, sujet, corps, statut, lu, sent_at, attachments)
    select 'entrant', message_id, expediteur, destinataires, contact_id, owner_id, sujet, corps, 'recu', false, sent_at, attachments
      from retires
    on conflict (message_id) do nothing
  )
  select count(*)::integer from retires;
$$;

revoke all on function public.emails_spam_recuperer(uuid[]) from public, anon;
grant execute on function public.emails_spam_recuperer(uuid[]) to authenticated, service_role;

-- Temps réel (prod hors Supabase) : même déclencheur que `emails`.
do $$ begin
  if to_regprocedure('realtime.notify_change()') is not null then
    drop trigger if exists realtime_notify on public.emails_spam;
    create trigger realtime_notify after insert or update or delete on public.emails_spam
      for each row execute function realtime.notify_change();
  end if;
end $$;
