/*
  # Dossier créé seul : uniquement à l'inscription d'un participant à une session

  Règle : un dossier s'ouvre automatiquement quand un participant est positionné
  sur une session du calendrier, quel que soit le statut de la session (envisagé,
  validé, réalisé, non réalisé). Jamais avant : ni devis, ni plan, ni document,
  ni session encore sans participant.

  - Dossier client : `participant_lier_dossier` (déclencheur existant) crée le
    dossier quand le contact n'en a aucun ; un dossier existant est réutilisé, et
    plusieurs dossiers laissent toujours le choix à la main. Les devis et plans du
    contact restés sans dossier y sont rattachés.
  - Dossier Qualiopi : plus de liste de pièces à la création d'une session vide ;
    elle arrive avec le premier participant (déclencheur existant, inchangé).

  Rien n'est supprimé ni créé pour l'existant.
*/

create or replace function public.participant_lier_dossier()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_nb integer;
  v_dossier uuid;
  v_formation uuid;
  c public.contacts%rowtype;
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

  -- Deux inscriptions simultanées du même contact n'ouvrent qu'un dossier.
  perform pg_advisory_xact_lock(hashtextextended(new.contact_id::text, 0));

  select count(*), (array_agg(d.id))[1] into v_nb, v_dossier
  from public.dossiers d where d.contact_id = new.contact_id;

  if v_nb = 0 then
    select * into c from public.contacts where id = new.contact_id;
    if not found then return new; end if;
    select s.formation_id into v_formation from public.sessions_formation s where s.id = new.session_id;

    insert into public.dossiers (reference, intitule, contact_id, formation_id, entreprise_id, financeur_id, statut, owner_id)
    values (
      'DOS-' || to_char(now() at time zone 'Indian/Reunion', 'YYMMDDHH24MISS') || '-' || substr(md5(gen_random_uuid()::text), 1, 4),
      coalesce(
        (select btrim(concat_ws(' ', c.prenom, c.nom)) || ' — ' || f.intitule from public.formations f where f.id = v_formation),
        'Dossier ' || btrim(concat_ws(' ', c.prenom, c.nom))),
      c.id, v_formation, c.entreprise_id, c.financeur_id, 'brouillon', coalesce(c.owner_id, auth.uid()))
    returning id into v_dossier;

    -- Même liste que DEFAULT_PIECES (src/lib/dossierClient.ts).
    insert into public.dossier_pieces (dossier_id, libelle, obligatoire, statut)
    select v_dossier, p, true, 'manquante'
    from unnest(array[
      'Devis signé', 'Programme de formation', 'Convention / contrat de formation',
      'Pièce d''identité du bénéficiaire', 'Justificatif d''éligibilité', 'Demande de prise en charge',
      'Feuille d''émargement', 'Attestation d''assiduité',
      'Attestation CPF', 'RIB', 'Avis Sirene']) as p;

    update public.devis set dossier_id = v_dossier where contact_id = c.id and dossier_id is null;
    update public.plans_formation set dossier_id = v_dossier where contact_id = c.id and dossier_id is null;

    new.dossier_id := v_dossier;
  elsif v_nb = 1 then
    new.dossier_id := v_dossier;
  end if;
  return new;
end $$;

comment on column public.session_participants.dossier_id is
  'Dossier de ce participant pour cette session. Créé à l''inscription si son contact n''en a aucun, repris s''il n''en a qu''un, sinon choisi à la main.';

-- Une session vide n'a plus de dossier Qualiopi.
drop trigger if exists trg_q_prepare_session on public.sessions_formation;
drop function if exists public.trg_qualiopi_on_session();
