/*
  # Agenda — reclassement des fausses sessions (à lancer UNE fois, après la
  # migration 20261215100000_agenda_socle.sql)

  Par défaut : SIMULATION. Le script fait tout, affiche le résultat, puis annule.
    ssh root@76.13.37.71 'docker exec -i aissociate-db psql -U postgres -d aissociate -v ON_ERROR_STOP=1' < scripts/agenda-reclassement.sql
  Pour enregistrer : ajouter  -v appliquer=1  à la commande psql.

  Garde-fous : arrêt complet si une personne n'est pas identifiée avec certitude,
  ou si une ligne à retirer des sessions porte un participant, un document, un
  émargement signé ou tout autre rattachement (hors demi-journées vides). La ligne d'origine est conservée dans `origine`.
*/
begin;

create temp table reclasser (
  id uuid primary key, type text, qui text, statut text,
  journee boolean default false, debut timestamp, fin timestamp, contact_id uuid  -- heures de La Réunion ; vide = inchangé
) on commit drop;

insert into reclasser (id, type, qui, statut, journee, debut, fin, contact_id) values
  -- Absences. Passées : réalisées. Journées entières : de minuit à minuit.
  ('6630f32f-adec-4307-9c06-9e10f81c98c9', 'absence', 'benjamin', 'realise', true, '2026-09-16 00:00', '2026-10-01 00:00', null),
  ('11b1dfb4-2811-4820-b030-281a4d0b44c2', 'absence', 'smb',      'realise', true, '2026-09-18 00:00', '2026-09-19 00:00', null),
  ('bca10cf1-ec5b-425e-97a5-2f004bdce04d', 'absence', 'createur', 'realise', false, null, '2026-09-22 10:30', null),
  ('13c5f680-5b30-4eef-872c-5ccbb982928c', 'absence', 'benjamin', 'realise', true, '2026-10-19 00:00', '2026-11-26 00:00', null),
  ('4a5ded2a-83a0-47e1-8358-55bd307513cd', 'absence', 'smb',      'valide',  false, '2026-12-15 08:30', '2026-12-15 10:00', null),
  ('72ed834b-c0d6-43db-91ef-90beb853be7d', 'absence', 'smb',      'realise', false, null, null, null),
  ('f91eefa9-f069-4daa-9f83-e129cde96a5d', 'absence', 'benjamin', 'valide',  true, '2027-01-11 00:00', '2027-01-27 00:00', null),
  -- Rendez-vous et réunions : « validé ». Les passés arrivent dans « À qualifier ».
  ('556c40f1-24b4-4dd6-acc5-678839667190', 'suivi',      'createur', 'valide', false, null, null, 'bdc4a7ac-0a86-43a3-af45-baec3df8adb0'),
  ('82b4f222-3dae-4bb9-a3b3-8a2dd82ce412', 'decouverte', 'createur', 'valide', false, null, null, null),
  ('2511b122-0a54-4619-9675-0219a0b9ec50', 'partenaire', 'createur', 'valide', false, null, null, null),
  ('d7a39614-f103-407c-9716-9a7eeb611a0b', 'partenaire', 'createur', 'valide', false, null, null, null),
  ('e81c02be-4d6f-4714-9da6-f8f92ee666ac', 'partenaire', 'createur', 'valide', false, null, null, null),
  ('5e867666-61c9-415c-a349-5fe7507d0a3e', 'partenaire', 'createur', 'valide', false, null, null, null);

do $$
declare
  r record; fk record; v_qui uuid; v_nb integer; v_benjamin uuid; v_smb uuid;
begin
  select count(*), (array_agg(id))[1] into v_nb, v_benjamin from profiles where prenom ilike 'benjamin%' and actif;
  if v_nb <> 1 then raise exception 'Benjamin : % compte(s) actif(s) trouvé(s), 1 attendu.', v_nb; end if;
  select count(*), (array_agg(id))[1] into v_nb, v_smb from profiles where (nom || ' ' || prenom) ilike '%meralli%' and actif;
  if v_nb <> 1 then raise exception 'SMB : % compte(s) actif(s) trouvé(s), 1 attendu.', v_nb; end if;

  for r in select x.*, s.titre, s.date_debut, s.date_fin, s.lieu, s.lien_visio, s.notes, s.created_by, to_jsonb(s) as ligne
           from reclasser x join sessions_formation s on s.id = x.id loop
    v_qui := case r.qui when 'benjamin' then v_benjamin when 'smb' then v_smb else r.created_by end;
    if v_qui is null then raise exception '« % » : personne inconnue (aucun créateur enregistré).', r.titre; end if;

    -- Seuls les documents Qualiopi vides, créés automatiquement, peuvent partir avec la ligne.
    if exists (select 1 from qualiopi_dossier_docs q where q.session_id = r.id and q.fichier_url is not null) then
      raise exception '« % » porte un document Qualiopi : à vérifier à la main.', r.titre;
    end if;
    -- Demi-journées d'émargement créées par erreur : admises si personne n'y a répondu (gardées dans `origine`).
    if exists (select 1 from emargement_signatures g join emargement_creneaux c on c.id = g.creneau_id where c.session_id = r.id) then
      raise exception '« % » porte un émargement signé : à vérifier à la main.', r.titre;
    end if;
    for fk in select c.conrelid::regclass as tbl, a.attname as col
              from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
              where c.contype = 'f' and c.confrelid = 'public.sessions_formation'::regclass
                and c.conrelid not in ('public.qualiopi_dossier_docs'::regclass, 'public.emargement_creneaux'::regclass) loop
      execute format('select count(*) from %s where %I = $1', fk.tbl, fk.col) into v_nb using r.id;
      if v_nb > 0 then raise exception '« % » : % ligne(s) rattachée(s) dans %.', r.titre, v_nb, fk.tbl; end if;
    end loop;

    insert into agenda_evenements (type, titre, debut, fin, journee_entiere, profile_id, contact_id, lieu, lien_visio, notes, statut, origine, created_by)
    values (r.type, btrim(r.titre),
      coalesce(r.debut at time zone 'Indian/Reunion', r.date_debut),
      coalesce(r.fin at time zone 'Indian/Reunion', r.date_fin, r.date_debut + interval '1 hour'),
      r.journee, v_qui, r.contact_id, r.lieu, r.lien_visio, r.notes, r.statut,
      r.ligne || coalesce((select jsonb_build_object('emargement_creneaux', jsonb_agg(to_jsonb(c))) from emargement_creneaux c where c.session_id = r.id having count(*) > 0), '{}'),
      r.created_by);
    delete from sessions_formation where id = r.id;
  end loop;
end $$;

-- Statuts jusqu'ici écrits dans les titres (les titres ne sont pas modifiés).
update sessions_formation set statut = 'non_realise', motif = 'reporte'
  where id in ('a1f6d4d4-f0fa-44c9-b6e1-5d90afecf1d2', '8199f953-eba6-413e-9b6b-36a178685595');
update sessions_formation set statut = 'envisage'
  where id in ('004ac393-bbc1-4673-9b83-86beb3298229', '386b3c32-0fc8-4151-a23f-4798e89a29b1', '64316ca0-1f36-4517-ac7f-8ecc7a75f01f');

-- Formations saisies depuis un autre fuseau (16 h ou 17 h → minuit passé) : 9 h – 17 h.
-- La condition sur l'heure évite d'écraser une correction faite entre-temps.
update sessions_formation s
  set date_debut = v.debut at time zone 'Indian/Reunion', date_fin = v.fin at time zone 'Indian/Reunion'
  from (values
    ('4b7094e2-d6fd-48c1-b8f9-e9b2f45209ca'::uuid, '2026-11-05 12:00Z'::timestamptz, '2026-11-05 09:00'::timestamp, '2026-11-05 17:00'::timestamp),
    ('624a0f53-ae29-4683-9530-80834d5cafbb',       '2026-11-24 12:00Z',              '2026-11-24 09:00',            '2026-11-25 17:00'),
    ('f8c57eb9-9d59-4d4d-9e03-779ad4c9086e',       '2026-12-09 13:00Z',              '2026-12-09 09:00',            '2026-12-10 17:00')
  ) as v(id, avant, debut, fin)
  where s.id = v.id and s.date_debut = v.avant;

-- Résultat à relire.
select e.type, e.titre, p.prenom as personne, e.debut at time zone 'Indian/Reunion' as debut,
       e.fin at time zone 'Indian/Reunion' as fin, e.statut
from agenda_evenements e join profiles p on p.id = e.profile_id where e.origine is not null order by e.debut;
select titre, date_debut at time zone 'Indian/Reunion' as debut, date_fin at time zone 'Indian/Reunion' as fin, statut, motif
from sessions_formation order by date_debut;

\if :{?appliquer}
  commit;
  \echo 'ENREGISTRÉ.'
\else
  rollback;
  \echo 'SIMULATION : rien n''a été enregistré. Ajouter -v appliquer=1 pour enregistrer.'
\endif
