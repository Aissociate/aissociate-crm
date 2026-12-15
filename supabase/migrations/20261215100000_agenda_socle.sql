/*
  # Agenda unifié — lot 1 : le socle

  Le calendrier ne savait créer que des sessions de formation : les absences et
  les rendez-vous y étaient donc saisis comme de fausses sessions.

  - `agenda_evenements` (nouvelle) : rendez-vous client, réunions, absences et
    rendez-vous personnels. Une personne en est titulaire, d'autres y participent.
  - `sessions_formation` : reste réservée aux vraies formations, avec un statut.
  - `contact_actions` : appels, relances et e-mails ; personne assignée et durée.
  - `formateurs.profile_id` : relie un formateur à son compte du CRM.
  - `agenda_periode()` : LA lecture de l'agenda. Elle réunit les trois sources
    sans rien recopier et masque ce que l'appelant n'a pas à voir.

  Statuts (événements et sessions) :
    envisage → valide → realise | non_realise (motif obligatoire)
  Un report passe par `agenda_reporter()` : l'ancien devient « non réalisé /
  reporté », un nouvel événement envisagé lui est relié.

  Chacun pose et valide ses propres événements ; les responsables gèrent ceux de
  tous. Les collègues voient « Indisponible » ou « Occupé », jamais le détail.

  Aucune donnée existante n'est reclassée ici : voir scripts/agenda-reclassement.sql.

  Prod (hors Supabase) :
    ssh root@76.13.37.71 'docker exec -i aissociate-db psql -U postgres -d aissociate -v ON_ERROR_STOP=1 --single-transaction' < supabase/migrations/20261215100000_agenda_socle.sql
  puis recharger le cache de schéma de l'API (GET sur une table inexistante après 10 s).
*/

-- ── Événements d'agenda ──────────────────────────────────────────────────────
create table if not exists public.agenda_evenements (
  id              uuid primary key default gen_random_uuid(),
  type            text not null check (type in (
                    'decouverte', 'presentation', 'signature', 'suivi',  -- rendez-vous client
                    'reunion', 'partenaire',                             -- interne
                    'absence', 'rdv_perso')),                            -- personnel
  titre           text not null check (btrim(titre) <> ''),
  debut           timestamptz not null,
  fin             timestamptz not null,
  journee_entiere boolean not null default false,
  profile_id      uuid not null references public.profiles(id) on delete cascade,
  participants    uuid[] not null default '{}',
  contact_id      uuid references public.contacts(id) on delete set null,
  canal           text check (canal in ('sur_place', 'visio', 'telephone')),
  lieu            text,
  lien_visio      text,
  statut          text not null default 'envisage' check (statut in ('envisage', 'valide', 'realise', 'non_realise')),
  motif           text check (motif in ('client_absent', 'annule_client', 'annule_nous', 'reporte', 'empechement', 'autre')),
  motif_detail    text,
  confirme_client_at timestamptz,
  reporte_de      uuid references public.agenda_evenements(id) on delete set null,
  notes           text,
  -- Ligne de `sessions_formation` d'origine, quand l'événement y avait été saisi à tort.
  origine         jsonb,
  created_by      uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint agenda_evenements_periode check (fin > debut),
  constraint agenda_evenements_motif check ((statut = 'non_realise') = (motif is not null))
);

comment on table public.agenda_evenements is
  'Rendez-vous, réunions et absences. Les formations restent dans sessions_formation. Lecture : agenda_periode().';

create index if not exists idx_agenda_periode on public.agenda_evenements (debut, fin);
create index if not exists idx_agenda_profil on public.agenda_evenements (profile_id, debut);
create index if not exists idx_agenda_contact on public.agenda_evenements (contact_id);

drop trigger if exists trg_agenda_updated on public.agenda_evenements;
create trigger trg_agenda_updated before update on public.agenda_evenements
  for each row execute function public.set_updated_at();

alter table public.agenda_evenements enable row level security;
grant select, insert, update, delete on public.agenda_evenements to authenticated, service_role;
revoke all on public.agenda_evenements from anon;

-- Détail complet : titulaire, participants, responsables ; et, pour un rendez-vous
-- client seulement, le conseiller à qui le contact est attribué.
drop policy if exists agenda_select on public.agenda_evenements;
create policy agenda_select on public.agenda_evenements for select to authenticated using (
  public.is_manager() or profile_id = auth.uid() or auth.uid() = any (participants)
  or (type in ('decouverte', 'presentation', 'signature', 'suivi') and public.peut_gerer_contact(contact_id))
);

drop policy if exists agenda_insert on public.agenda_evenements;
create policy agenda_insert on public.agenda_evenements for insert to authenticated with check (
  public.is_manager()
  or (profile_id = auth.uid() and (contact_id is null or public.peut_gerer_contact(contact_id)))
);

drop policy if exists agenda_update on public.agenda_evenements;
create policy agenda_update on public.agenda_evenements for update to authenticated
  using (public.is_manager() or profile_id = auth.uid())
  with check (
    public.is_manager()
    or (profile_id = auth.uid() and (contact_id is null or public.peut_gerer_contact(contact_id)))
  );

drop policy if exists agenda_delete on public.agenda_evenements;
create policy agenda_delete on public.agenda_evenements for delete to authenticated
  using (public.is_manager() or profile_id = auth.uid());

-- ── Sessions, formateurs, actions : ce qui manquait ──────────────────────────
alter table public.sessions_formation
  add column if not exists statut text not null default 'valide',
  add column if not exists motif text,
  add column if not exists motif_detail text;

alter table public.sessions_formation drop constraint if exists sessions_statut_check;
alter table public.sessions_formation add constraint sessions_statut_check check (
  statut in ('envisage', 'valide', 'realise', 'non_realise')
  and (motif is null or motif in ('client_absent', 'annule_client', 'annule_nous', 'reporte', 'empechement', 'autre'))
  and (statut = 'non_realise') = (motif is not null)
);

alter table public.formateurs
  add column if not exists profile_id uuid references public.profiles(id) on delete set null;
create unique index if not exists formateurs_profile_unique on public.formateurs (profile_id) where profile_id is not null;
comment on column public.formateurs.profile_id is
  'Compte CRM du formateur, s''il en a un : ses sessions apparaissent alors dans son agenda.';

alter table public.contact_actions
  add column if not exists assigne_a uuid references public.profiles(id) on delete set null,
  add column if not exists duree_min integer check (duree_min between 5 and 720),
  add column if not exists heure_ferme boolean not null default false;
comment on column public.contact_actions.assigne_a is
  'Personne chargée de l''action. Vide : responsable du contact, sinon son propriétaire.';
comment on column public.contact_actions.heure_ferme is
  'Heure convenue avec le contact : l''action bloque le créneau. Sinon, elle est à faire dans la journée.';

-- ── Lecture unifiée ──────────────────────────────────────────────────────────
-- « security definer » : il faut lire l'agenda des collègues pour savoir s'ils
-- sont libres. Le masquage est donc fait ICI : toute colonne de détail ajoutée
-- doit passer par `visible`.
create or replace function public.agenda_periode(
  p_debut timestamptz, p_fin timestamptz, p_profil uuid default null
)
returns table (
  source text, id uuid, profils uuid[], famille text, type text, titre text,
  debut timestamptz, fin timestamptz, journee_entiere boolean, heure_fixe boolean,
  statut text, motif text, bloquant boolean, a_qualifier boolean, visible boolean,
  contact_id uuid, contact_nom text, canal text, lieu text, lien_visio text
)
language sql stable security definer set search_path = public as $$
  with lignes as (
    select 'evenement'::text as source, e.id, array_prepend(e.profile_id, array_remove(e.participants, e.profile_id)) as profils,
      case when e.type in ('absence', 'rdv_perso') then 'personnel'
           when e.type in ('reunion', 'partenaire') then 'interne' else 'rdv_client' end as famille,
      e.type, e.titre, e.debut, e.fin, e.journee_entiere, true as heure_fixe,
      e.statut, e.motif, true as occupe, e.contact_id, e.canal, e.lieu, e.lien_visio
    from agenda_evenements e
    where e.debut < p_fin and e.fin > p_debut

    union all

    select 'session', s.id, case when f.profile_id is null then '{}'::uuid[] else array[f.profile_id] end,
      'formation', 'session', s.titre, s.date_debut,
      greatest(coalesce(s.date_fin, s.date_debut + interval '1 hour'), s.date_debut + interval '5 minutes'),
      false, true, s.statut, s.motif, true, null::uuid,
      case when s.modalite = 'distanciel' then 'visio' else 'sur_place' end, s.lieu, s.lien_visio
    from sessions_formation s left join formateurs f on f.id = s.formateur_id
    where s.date_debut < p_fin
      and greatest(coalesce(s.date_fin, s.date_debut + interval '1 hour'), s.date_debut + interval '5 minutes') > p_debut

    union all

    -- Actions des fiches contacts : ce qui reste à faire, et les rendez-vous même passés.
    -- L'heure est celle de La Réunion. « Session — … » double une session déjà listée.
    select 'action', a.id,
      case when coalesce(a.assigne_a, c.responsable_id, c.owner_id, a.auteur_id) is null then '{}'::uuid[]
           else array[coalesce(a.assigne_a, c.responsable_id, c.owner_id, a.auteur_id)] end,
      case a.type when 'rdv' then 'rdv_client' when 'appel' then 'telephone' else 'tache' end,
      case when d.id is not null then 'presentation' else a.type end, a.description, h.debut,
      h.debut + make_interval(mins => coalesce(a.duree_min, d.duree_min, case when a.type = 'rdv' then 60 else 15 end)),
      a.heure_action is null, a.heure_action is not null and (a.type = 'rdv' or a.heure_ferme),
      case when d.statut in ('annule', 'absent') then 'non_realise'
           when d.statut = 'honore' or (d.id is null and a.faite) then 'realise' else 'valide' end,
      case d.statut when 'annule' then 'annule_client' when 'absent' then 'client_absent' end,
      a.heure_action is not null and (a.type = 'rdv' or a.heure_ferme), a.contact_id,
      case when d.id is not null then 'visio' when a.type = 'appel' then 'telephone' end, null, d.lien_visio
    from contact_actions a
    join contacts c on c.id = a.contact_id
    left join demo_rdv d on d.action_id = a.id
    cross join lateral (
      select (a.date_action + coalesce(a.heure_action, time '00:00')) at time zone 'Indian/Reunion' as debut
    ) h
    where a.date_action between (p_debut at time zone 'Indian/Reunion')::date - 1 and (p_fin at time zone 'Indian/Reunion')::date
      and h.debut < p_fin
      and h.debut + make_interval(mins => coalesce(a.duree_min, d.duree_min, case when a.type = 'rdv' then 60 else 15 end)) > p_debut
      and (not a.faite or a.type = 'rdv')
      and not (a.type = 'rdv' and a.description like 'Session — %')
  ), droits as (
    select l.*, coalesce(
      is_manager() or l.source = 'session' or auth.uid() = any (l.profils)
      or (l.famille <> 'personnel' and l.contact_id is not null and peut_gerer_contact(l.contact_id)), false) as visible
    from lignes l
    where p_profil is null or p_profil = any (l.profils)
  )
  select d.source, d.id, d.profils, d.famille,
    case when d.visible then d.type end,
    case when d.visible then d.titre when d.famille = 'personnel' then 'Indisponible' else 'Occupé' end,
    d.debut, d.fin, d.journee_entiere, d.heure_fixe, d.statut,
    case when d.visible then d.motif end,
    d.occupe and d.statut in ('envisage', 'valide'),
    d.heure_fixe and d.statut in ('envisage', 'valide') and d.fin < now(),
    d.visible,
    case when d.visible then d.contact_id end,
    case when d.visible then nullif(btrim(concat_ws(' ', c.prenom, c.nom)), '') end,
    case when d.visible then d.canal end, case when d.visible then d.lieu end, case when d.visible then d.lien_visio end
  from droits d left join contacts c on c.id = d.contact_id
  -- Un collègue n'a besoin de connaître que ce qui occupe réellement le créneau.
  where d.visible or (d.occupe and d.statut in ('envisage', 'valide'))
  order by d.debut, d.source, d.id;
$$;

/** Ce qui occupe déjà l'une de ces personnes sur ce créneau (vide = tout le monde est libre). */
create or replace function public.agenda_conflits(
  p_profils uuid[], p_debut timestamptz, p_fin timestamptz, p_sauf uuid default null
)
returns table (id uuid, source text, profils uuid[], titre text, debut timestamptz, fin timestamptz, statut text)
language sql stable security definer set search_path = public as $$
  select a.id, a.source, a.profils, a.titre, a.debut, a.fin, a.statut
  from agenda_periode(p_debut, p_fin) a
  where a.bloquant and a.profils && p_profils and a.id is distinct from p_sauf;
$$;

/** Reporte un événement ; les droits de l'appelant s'appliquent (RLS). */
create or replace function public.agenda_reporter(
  p_id uuid, p_debut timestamptz, p_fin timestamptz, p_detail text default null
)
returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_nouveau uuid;
begin
  update agenda_evenements
    set statut = 'non_realise', motif = 'reporte', motif_detail = nullif(btrim(p_detail), '')
    where id = p_id and statut in ('envisage', 'valide');
  if not found then
    raise exception 'Événement introuvable, déjà clos, ou qui ne vous appartient pas.';
  end if;

  insert into agenda_evenements (type, titre, debut, fin, journee_entiere, profile_id, participants, contact_id, canal, lieu, lien_visio, notes, reporte_de)
  select type, titre, p_debut, p_fin, journee_entiere, profile_id, participants, contact_id, canal, lieu, lien_visio, notes, id
  from agenda_evenements where id = p_id
  returning id into v_nouveau;
  return v_nouveau;
end $$;

revoke execute on function public.agenda_periode(timestamptz, timestamptz, uuid) from public, anon;
revoke execute on function public.agenda_conflits(uuid[], timestamptz, timestamptz, uuid) from public, anon;
revoke execute on function public.agenda_reporter(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.agenda_periode(timestamptz, timestamptz, uuid) to authenticated, service_role;
grant execute on function public.agenda_conflits(uuid[], timestamptz, timestamptz, uuid) to authenticated, service_role;
grant execute on function public.agenda_reporter(uuid, timestamptz, timestamptz, text) to authenticated, service_role;

notify pgrst, 'reload schema';
