/*
  # Rattacher chaque participant d'une session à son dossier

  Une session réunit plusieurs personnes, et chacune a son propre dossier. Le
  lien « session → dossier » ne peut donc pas tenir sur la session : il tient
  sur le participant.

  - `session_participants.dossier_id` : le dossier de ce participant pour cette
    session. Vide tant qu'on ne sait pas lequel choisir.
  - Reprise de l'existant : le lien est posé quand le contact du participant
    n'a qu'un seul dossier. S'il en a plusieurs, on ne devine pas : le lien
    reste vide et se choisit dans la fiche de la session ou dans le dossier.
  - Déclencheur : même règle à l'inscription d'un participant (et quand on
    change le contact d'un participant déjà inscrit).

  `sessions_formation.dossier_id` (un seul dossier par session) N'EST PAS
  supprimée, mais les écrans du CRM ne s'y fient plus : aucune session ne la
  renseigne en production (constat du 14/12/2026). Elle est marquée obsolète
  ci-dessous. Certaines fonctions serveur la lisent encore en premier choix
  (generate-agefice, generate-fifpl, pièces jointes de l'assistant) avant de
  retomber sur les inscriptions du contact : à reprendre séparément.

  À savoir : la reprise modifie des lignes de `session_participants`, ce qui
  lance — comme tout changement de statut d'un participant — la
  synchronisation existante des preuves Qualiopi (`trg_q_sync`). Elle ne lit
  pas la nouvelle colonne ; rien d'autre du module Qualiopi n'est touché.
*/

alter table public.session_participants
  add column if not exists dossier_id uuid references public.dossiers(id) on delete set null;

create index if not exists idx_participants_dossier on public.session_participants(dossier_id);

comment on column public.session_participants.dossier_id is
  'Dossier de ce participant pour cette session. Posé automatiquement quand son contact n''a qu''un seul dossier, sinon choisi à la main.';

comment on column public.sessions_formation.dossier_id is
  'OBSOLÈTE — ne plus s''y fier : une session réunit plusieurs dossiers. Le lien est porté par session_participants.dossier_id.';

-- ── Déclencheur : pose le lien quand il n'y a qu'un dossier possible ─────────
-- « security definer » : le compte doit voir TOUS les dossiers du contact pour
-- savoir s'il n'y en a qu'un, même si l'utilisateur n'en voit qu'une partie.
create or replace function public.participant_lier_dossier()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_nb integer;
  v_dossier uuid;
begin
  if tg_op = 'UPDATE' then
    -- Seul un changement de contact relance le rattachement automatique ;
    -- un dossier choisi (ou retiré) à la main n'est jamais écrasé.
    if new.contact_id is not distinct from old.contact_id then
      return new;
    end if;
    -- Le dossier de l'ancien contact ne vaut plus, sauf s'il vient d'être choisi.
    if new.dossier_id is not distinct from old.dossier_id then
      new.dossier_id := null;
    end if;
  end if;

  if new.dossier_id is not null or new.contact_id is null then
    return new;
  end if;

  select count(*), (array_agg(d.id))[1] into v_nb, v_dossier
  from public.dossiers d where d.contact_id = new.contact_id;

  if v_nb = 1 then
    new.dossier_id := v_dossier;
  end if;
  return new;
end $$;

drop trigger if exists trg_participant_lier_dossier on public.session_participants;
create trigger trg_participant_lier_dossier
  before insert or update on public.session_participants
  for each row execute function public.participant_lier_dossier();

-- ── Reprise de l'existant ────────────────────────────────────────────────────
do $$
declare
  v_lies integer;
  v_restants integer;
begin
  update public.session_participants sp
  set dossier_id = d.id
  from public.dossiers d
  where sp.dossier_id is null
    and sp.contact_id is not null
    and d.contact_id = sp.contact_id
    and (select count(*) from public.dossiers d2 where d2.contact_id = sp.contact_id) = 1;
  get diagnostics v_lies = row_count;

  select count(*) into v_restants from public.session_participants where dossier_id is null;
  raise notice 'Participants rattachés à leur dossier : % ; restés sans dossier : %', v_lies, v_restants;
end $$;
