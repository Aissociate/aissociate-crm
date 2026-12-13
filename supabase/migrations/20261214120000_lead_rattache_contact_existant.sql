/*
  # Leads du site : rattacher à la fiche existante au lieu de créer un doublon

  Jusqu'ici, chaque formulaire du site (contact_requests) créait un nouveau
  contact, même quand l'adresse e-mail était déjà connue : une personne qui
  écrivait deux fois avait deux fiches, et son conseiller n'en savait rien.

  Désormais, si un contact porte déjà cette adresse e-mail (sans tenir compte
  de la casse ; le plus ancien s'il y en a plusieurs) :
    - la demande est rattachée à sa fiche (contact_requests.contact_id) ;
    - le téléphone manquant est complété, les étiquettes sont ajoutées ;
    - une action « appel » à faire le jour même apparaît sur la fiche, avec le
      texte de la demande ;
    - le conseiller propriétaire de la fiche reçoit une notification ;
    - une opportunité n'est créée que s'il n'en a aucune en cours.
  Sans adresse e-mail, ou si elle est inconnue : comportement inchangé.

  Reprend aussi l'étiquette « Agent IA » (migration 20260923100000), absente
  de la fonction en production au 14/12/2026.

  Les doublons déjà présents ne sont pas fusionnés ici (outil « doublons » du CRM).

  Prod (hors Supabase) :
    ssh root@76.13.37.71 'docker exec -i aissociate-db psql -U postgres -d aissociate -v ON_ERROR_STOP=1 --single-transaction' < supabase/migrations/20261214120000_lead_rattache_contact_existant.sql
*/

create or replace function public.lead_to_contact()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  cid uuid;
  v_owner uuid;
  v_email text := nullif(lower(trim(new.email)), '');
  v_tags text[] := array[]::text[];
  v_type text := coalesce(nullif(trim(new.request_type), ''), 'demande de contact');
begin
  if new.request_type ~* 'assistance' then
    v_tags := array_append(v_tags, 'Assistance');
  end if;
  if new.request_type ~* 'employ[eé]s?[ -]virtuel|agents? ia' or new.source ~* 'agents-ia' then
    v_tags := array_append(v_tags, 'Agent IA');
  end if;

  if v_email is not null then
    select c.id, c.owner_id into cid, v_owner
      from public.contacts c
     where lower(trim(c.email)) = v_email
     order by c.created_at asc
     limit 1;
  end if;

  -- ── Adresse déjà connue : on complète la fiche, on prévient, on ne duplique pas ──
  if cid is not null then
    update public.contacts c
       set telephone = coalesce(nullif(trim(c.telephone), ''), nullif(trim(new.phone), '')),
           tags = (select coalesce(array_agg(distinct t), '{}'::text[]) from unnest(coalesce(c.tags, '{}'::text[]) || v_tags) as t)
     where c.id = cid;

    update public.contact_requests set contact_id = cid where id = new.id;

    -- Le suivi ne doit jamais faire échouer l'enregistrement de la demande.
    begin
      insert into public.contact_actions (contact_id, date_action, type, description, faite)
      values (
        cid, (now() at time zone 'Indian/Reunion')::date, 'appel',
        'Nouvelle demande depuis le site (' || v_type || ')' || coalesce(' : ' || left(nullif(trim(new.message), ''), 400), ''),
        false
      );

      if v_owner is not null then
        insert into public.notifications (user_id, type, titre, corps, lien, dedupe_key)
        values (
          v_owner, 'lead', 'Un de vos contacts a refait une demande',
          trim(coalesce(new.first_name, '') || ' ' || coalesce(new.last_name, '')) || ' — ' || v_type,
          '/contacts?id=' || cid, 'lead-retour-' || new.id
        )
        on conflict do nothing;
      end if;

      if not exists (select 1 from public.opportunites o where o.contact_id = cid and o.stage not in ('gagne', 'perdu')) then
        insert into public.opportunites (titre, contact_id, stage, notes)
        values ('Lead site — ' || v_type, cid, 'nouveau', coalesce(new.message, ''));
      end if;
    exception when others then
      raise warning 'lead_to_contact : suivi de la demande % non créé (%)', new.id, sqlerrm;
    end;

    return new;
  end if;

  -- ── Nouvelle personne : fiche prospect + opportunité (comportement d'origine) ──
  insert into public.contacts (type, nom, prenom, email, telephone, statut_prospect, besoin_resume, formation_envisagee, notes, tags)
  values (
    'prospect',
    coalesce(nullif(trim(new.last_name), ''), '(lead)'),
    nullif(trim(new.first_name), ''),
    new.email, new.phone, 'non assigné',
    new.message, new.request_type,
    'Lead site web' || coalesce(' — ' || new.source, '') || coalesce(' — entreprise : ' || new.company, ''),
    array['nouveau prospect'] || v_tags
  )
  returning id into cid;

  insert into public.opportunites (titre, contact_id, stage, notes)
  values ('Lead site — ' || v_type, cid, 'nouveau', coalesce(new.message, ''));

  update public.contact_requests set contact_id = cid where id = new.id;
  return new;
end $$;
