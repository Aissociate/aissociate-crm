/*
  # Rendez-vous de démo en visio (page d'accueil du site, fonction `demo-rdv`)

  Le visiteur choisit son créneau dans le formulaire ; la fonction écrit ici
  (clé service), envoie la confirmation, puis les rappels (veille et une heure
  avant). Le visiteur déplace ou annule depuis /demo/<token>.

    statut    'confirme' | 'annule' | 'honore' | 'absent'
              (les deux derniers sont posés par l'équipe après le rendez-vous)
    sequence  version de l'invitation d'agenda (.ics), +1 à chaque changement
    token     secret du lien de gestion envoyé par e-mail

  Un seul rendez-vous confirmé par créneau (index unique partiel).
  Réglages facultatifs : parametres.demo_rdv
    { "jours": [1,2,3,4,5], "plages": [["09:00","12:00"],["14:00","17:00"]],
      "pas_min": 30, "duree_min": 20, "delai_heures": 4, "horizon_jours": 14,
      "fermes": ["2026-12-24"] }   -- heures de La Réunion

  Prod (hors Supabase) :
    ssh root@76.13.37.71 'docker exec -i aissociate-db psql -U postgres -d aissociate -v ON_ERROR_STOP=1 --single-transaction' < supabase/migrations/20261214100000_demo_rdv.sql
*/

create table if not exists public.demo_rdv (
  id          uuid primary key default gen_random_uuid(),
  token       uuid not null unique default gen_random_uuid(),
  contact_id  uuid references public.contacts(id) on delete set null,
  action_id   uuid references public.contact_actions(id) on delete set null,
  nom         text not null,
  societe     text,
  email       text not null,
  telephone   text,
  debut       timestamptz not null,
  duree_min   integer not null default 20,
  statut      text not null default 'confirme' check (statut in ('confirme', 'annule', 'honore', 'absent')),
  lien_visio  text not null,
  source      text,
  sequence    integer not null default 0,
  presence_confirmee_at timestamptz,
  rappel_veille_at      timestamptz,
  rappel_heure_at       timestamptz,
  annule_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists demo_rdv_creneau_unique on public.demo_rdv (debut) where statut = 'confirme';
create index if not exists idx_demo_rdv_contact on public.demo_rdv (contact_id);
create index if not exists idx_demo_rdv_email on public.demo_rdv (lower(email));

alter table public.demo_rdv enable row level security;

-- Le public ne lit ni n'écrit ici : tout passe par la fonction (clé service).
-- L'équipe du CRM consulte ; les responsables corrigent (statut honoré / absent).
drop policy if exists demo_rdv_lecture on public.demo_rdv;
create policy demo_rdv_lecture on public.demo_rdv for select to authenticated using (true);

drop policy if exists demo_rdv_maj on public.demo_rdv;
create policy demo_rdv_maj on public.demo_rdv for update to authenticated
  using (is_manager()) with check (is_manager());

-- Rappels : toutes les 10 minutes. La fonction ne fait rien s'il n'y a rien à envoyer.
do $$
begin
  if to_regprocedure('public.cron_appeler_fonction(text, jsonb, integer)') is null then
    raise notice 'cron_appeler_fonction absente : rappels des démos non planifiés.';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'demo-rappels';
  perform cron.schedule('demo-rappels', '*/10 * * * *',
    $c$select public.cron_appeler_fonction('demo-rdv', '{"action":"rappels"}', 60000)$c$);
exception when others then
  raise notice 'Rappels des démos non planifiés (%).', sqlerrm;
end $$;
