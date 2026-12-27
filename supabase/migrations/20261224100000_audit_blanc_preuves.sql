/*
  # Audit blanc Qualiopi, lot 2 : preuves, dépôt sécurisé du client, évaluation

  Tables
    audit_preuves                 pièces d'un audit (fichier privé, texte lu, indicateurs liés)
    audit_evaluations             un avis par indicateur : celui de l'agent, puis celui du responsable
    audit_evaluations_historique  chaque avis successif (agent et humain), jamais modifiable ;
                                  sans les citations, supprimées avec les pièces
    audit_depots                  accès d'un client à son dépôt : lien, code, expiration, révocation
    audit_depot_sessions          connexions ouvertes après saisie du code
    audit_journal                 accès, dépôts, retraits, ouvertures, validations

  Droits : AUCUN accès direct par l'API. Ces tables ne sont lues et écrites que par les
  fonctions serveur `audit-blanc` (direction) et `audit-depot` (client), avec la clé de
  service. Le bucket `audits` n'a volontairement aucune policy, pour la même raison.
  Les jetons et les codes ne sont enregistrés que sous forme d'empreinte.

  Prod (hors Supabase) :
    ssh root@76.13.37.71 'docker exec -i aissociate-db psql -U postgres -d aissociate -v ON_ERROR_STOP=1 --single-transaction' < supabase/migrations/20261224100000_audit_blanc_preuves.sql
  puis recharger le cache de schéma de l'API (GET sur une table inexistante après 10 s).
  À appliquer AVANT de déployer le code du lot 2.
*/

-- ── Audits : suivi du lot 2 ──────────────────────────────────────────────────
-- Accord de sous-traitance des données : exigé avant la première pièce d'un client.
alter table public.audit_organismes add column if not exists accord_donnees_le date;

alter table public.audits_blancs
  add column if not exists evaluation_commencee_le timestamptz,
  add column if not exists valide_le  timestamptz,
  add column if not exists valide_par uuid references public.profiles(id) on delete set null,
  -- Preuves d'un organisme client supprimées à cette date (rgpd-purge).
  add column if not exists purge_le   date,
  add column if not exists purge_faite_le timestamptz,
  -- Dépense d'IA de l'audit et plafond, en dollars (monnaie de facturation d'OpenRouter).
  add column if not exists cout_ia    numeric(10,4) not null default 0,
  add column if not exists plafond_ia numeric(10,2) not null default 5 check (plafond_ia >= 0 and plafond_ia <= 100);

-- ── Dépôt du client ──────────────────────────────────────────────────────────
create table if not exists public.audit_depots (
  id               uuid primary key default gen_random_uuid(),
  audit_id         uuid not null references public.audits_blancs(id) on delete cascade,
  nom              text not null check (btrim(nom) <> ''),
  email            text not null check (email like '%_@_%'),
  jeton_hash       text not null unique,
  expire_le        timestamptz not null,
  revoque_le       timestamptz,
  code_hash        text,
  code_envoye_le   timestamptz,
  code_expire_le   timestamptz,
  tentatives       integer not null default 0,
  codes_jour       date,
  codes_nombre     integer not null default 0,
  dernier_acces_le timestamptz,
  created_by       uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists idx_audit_depots_audit on public.audit_depots (audit_id);

create table if not exists public.audit_depot_sessions (
  id           uuid primary key default gen_random_uuid(),
  depot_id     uuid not null references public.audit_depots(id) on delete cascade,
  session_hash text not null unique,
  expire_le    timestamptz not null,
  created_at   timestamptz not null default now()
);
create index if not exists idx_audit_depot_sessions_depot on public.audit_depot_sessions (depot_id);

-- ── Preuves ──────────────────────────────────────────────────────────────────
create table if not exists public.audit_preuves (
  id           uuid primary key default gen_random_uuid(),
  -- restrict : supprimer un audit ne doit pas laisser ses fichiers dans le stockage.
  audit_id     uuid not null references public.audits_blancs(id) on delete restrict,
  depot_id     uuid references public.audit_depots(id) on delete set null,
  origine      text not null check (origine in ('direction', 'client', 'crm')),
  -- Pièce du CRM dont celle-ci est la copie (« document:<id> », « qualiopi:<id> »).
  source       text,
  nom          text not null,
  chemin       text not null unique,
  mime         text not null,
  taille       integer not null check (taille > 0),
  empreinte    text not null,
  indicateurs  integer[] not null default '{}' check (1 <= all (indicateurs) and 33 >= all (indicateurs)),
  lecture_etat text not null default 'en_attente' check (lecture_etat in ('en_attente', 'en_cours', 'lue', 'erreur')),
  lecture_debut timestamptz,
  lecture      jsonb not null default '{}'::jsonb,
  lecture_erreur text,
  texte        text,
  -- Renseigné par la direction : le client voit « à remplacer » et ce motif.
  a_remplacer  text,
  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (audit_id, empreinte)
);
create index if not exists idx_audit_preuves_audit on public.audit_preuves (audit_id);
create index if not exists idx_audit_preuves_depot on public.audit_preuves (depot_id);

-- ── Évaluations ──────────────────────────────────────────────────────────────
create table if not exists public.audit_evaluations (
  id             uuid primary key default gen_random_uuid(),
  audit_id       uuid not null references public.audits_blancs(id) on delete cascade,
  indicateur     integer not null check (indicateur between 1 and 33),
  etat           text not null default 'a_faire' check (etat in ('a_faire', 'en_attente', 'en_cours', 'proposee', 'erreur')),
  debut_le       timestamptz,
  erreur         text,
  -- Avis de l'agent.
  avis_agent     text check (avis_agent in ('conforme', 'mineure', 'majeure', 'preuve_manquante', 'non_applicable')),
  motif_agent    text,
  citations      jsonb not null default '[]'::jsonb,
  manques        jsonb not null default '[]'::jsonb,
  questions      jsonb not null default '[]'::jsonb,
  -- Raisons de vérifier à la main (pièce non datée, non signée, illisible…).
  alertes        jsonb not null default '[]'::jsonb,
  modele         text,
  evalue_le      timestamptz,
  -- Réponse orale de l'organisme : une déclaration, jamais une preuve.
  declaration    text,
  -- Avis du responsable : le seul qui compte.
  avis_final     text check (avis_final in ('conforme', 'mineure', 'majeure', 'preuve_manquante', 'non_applicable')),
  motif_final    text,
  valide_par     uuid references public.profiles(id) on delete set null,
  valide_le      timestamptz,
  -- Du nouveau depuis la validation : pièce ajoutée ou retirée, cadrage modifié.
  a_revoir       boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (audit_id, indicateur),
  check (avis_final is null or valide_le is not null)
);
drop trigger if exists trg_audit_evaluations_updated on public.audit_evaluations;
create trigger trg_audit_evaluations_updated before update on public.audit_evaluations
  for each row execute function public.set_updated_at();

create table if not exists public.audit_evaluations_historique (
  id         bigint generated always as identity primary key,
  audit_id   uuid not null references public.audits_blancs(id) on delete cascade,
  indicateur integer not null,
  auteur     uuid references public.profiles(id) on delete set null,
  par_agent  boolean not null,
  avis       text not null,
  motif      text,
  modele     text,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_eval_histo on public.audit_evaluations_historique (audit_id, indicateur, id desc);

create or replace function public.audit_evaluations_tracer() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.avis_agent is not null and (tg_op = 'INSERT' or new.evalue_le is distinct from old.evalue_le) then
    insert into audit_evaluations_historique (audit_id, indicateur, par_agent, avis, motif, modele)
    values (new.audit_id, new.indicateur, true, new.avis_agent, new.motif_agent, new.modele);
  end if;
  if new.avis_final is not null and (tg_op = 'INSERT' or new.valide_le is distinct from old.valide_le) then
    insert into audit_evaluations_historique (audit_id, indicateur, auteur, par_agent, avis, motif)
    values (new.audit_id, new.indicateur, new.valide_par, false, new.avis_final, new.motif_final);
  end if;
  return null;
end $$;
drop trigger if exists trg_audit_evaluations_tracer on public.audit_evaluations;
create trigger trg_audit_evaluations_tracer after insert or update on public.audit_evaluations
  for each row execute function public.audit_evaluations_tracer();

-- ── Journal ──────────────────────────────────────────────────────────────────
create table if not exists public.audit_journal (
  id         bigint generated always as identity primary key,
  audit_id   uuid not null references public.audits_blancs(id) on delete cascade,
  depot_id   uuid references public.audit_depots(id) on delete set null,
  user_id    uuid references public.profiles(id) on delete set null,
  action     text not null,
  detail     text,
  ip         text,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_journal_audit on public.audit_journal (audit_id, id desc);

-- ── Garde-fous sur l'audit lui-même (modifiable par la direction depuis le lot 1) ──
create or replace function public.audits_blancs_garde() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if old.etat = 'valide' then raise exception 'Cet audit est validé : il ne peut plus être modifié.'; end if;
  -- L'état, la validation et la dépense suivent les règles des fonctions serveur.
  new.etat := old.etat; new.valide_le := old.valide_le; new.valide_par := old.valide_par;
  new.purge_le := old.purge_le; new.purge_faite_le := old.purge_faite_le;
  new.cout_ia := old.cout_ia; new.evaluation_commencee_le := old.evaluation_commencee_le;
  new.organisme_id := old.organisme_id; new.referentiel_version := old.referentiel_version;
  return new;
end $$;
drop trigger if exists trg_audits_blancs_garde on public.audits_blancs;
create trigger trg_audits_blancs_garde before update on public.audits_blancs
  for each row execute function public.audits_blancs_garde();

-- Un cadrage modifié change les exigences : les avis déjà rendus sont à revoir, et une
-- évaluation en cours, partie avec l'ancien cadrage, est refaite.
create or replace function public.audits_blancs_cadrage_modifie() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update audit_evaluations set a_revoir = true
   where audit_id = new.id and (avis_agent is not null or avis_final is not null);
  update audit_evaluations set etat = 'en_attente' where audit_id = new.id and etat = 'en_cours';
  return null;
end $$;
revoke all on function public.audits_blancs_cadrage_modifie() from public, anon, authenticated;
drop trigger if exists trg_audits_blancs_cadrage on public.audits_blancs;
create trigger trg_audits_blancs_cadrage after update on public.audits_blancs
  for each row when (old.cadrage is distinct from new.cadrage)
  execute function public.audits_blancs_cadrage_modifie();

-- Addition atomique : plusieurs lectures et évaluations tournent en même temps.
create or replace function public.audit_ajouter_cout(p_audit uuid, p_cout numeric) returns void
language sql set search_path = public as $$
  update audits_blancs set cout_ia = cout_ia + greatest(p_cout, 0) where id = p_audit
$$;
revoke all on function public.audit_ajouter_cout(uuid, numeric) from public, anon, authenticated;
grant execute on function public.audit_ajouter_cout(uuid, numeric) to service_role;

-- ── Droits ───────────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['audit_depots', 'audit_depot_sessions', 'audit_preuves', 'audit_evaluations',
                           'audit_evaluations_historique', 'audit_journal'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
-- Trace : ni le journal ni l'historique ne se réécrivent, même par les fonctions serveur.
revoke update, truncate on public.audit_journal, public.audit_evaluations_historique from service_role;
-- La suppression d'un audit laisserait ses fichiers : elle ne passe plus par l'API.
revoke delete on public.audits_blancs from authenticated;

insert into storage.buckets (id, name, public, file_size_limit) values ('audits', 'audits', false, 15728640)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
