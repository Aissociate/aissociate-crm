-- Studio : Stage de 30 jours, badge de découverte compté dès le premier outil relié,
-- budget IA du mois par contrat (décisions du 14/12/2026, contrats.ts).
--
-- À appliquer AVANT de déployer la fonction studio : la session lit stage_fin et
-- decouverte_debut (SELECT_WS, socle.ts).

alter table public.studio_workspaces add column if not exists stage_fin timestamptz;
alter table public.studio_workspaces add column if not exists decouverte_debut timestamptz;
alter table public.studio_workspaces add column if not exists budget_ia_mois_eur numeric;

comment on column public.studio_workspaces.stage_fin is 'Fin du Stage gratuit : ensuite, agents en sommeil jusqu''à un contrat payant (essai.ts).';
comment on column public.studio_workspaces.decouverte_debut is 'Premier outil relié en Stage : départ des 7 jours du badge de découverte (contrats.ts).';
comment on column public.studio_workspaces.budget_ia_mois_eur is 'Plafond du coût IA réel du mois, en euros (contrats.budgetIaMois) ; null = sans plafond.';

-- Espaces déjà en Stage : 30 jours à partir d'aujourd'hui, plus de visuels ni de vidéos,
-- budget du Stage. Le badge de découverte repart de leur prochain outil relié.
update public.studio_workspaces
   set stage_fin = now() + interval '30 days',
       quota_images_mois = 0,
       quota_videos_mois = 0,
       budget_ia_mois_eur = 2
 where contrat = 'stage' and stage_fin is null;

-- Contrats payants déjà souscrits : budget = 30 % du prix HT du contrat (avenants recalculés
-- au prochain événement Stripe).
update public.studio_workspaces
   set budget_ia_mois_eur = case contrat when 'partiel' then 17.7 when 'plein' then 44.7 when 'equipe' then 86.1 end
 where contrat in ('partiel', 'plein', 'equipe') and budget_ia_mois_eur is null;

-- Dépense IA (USD, coût réel OpenRouter) d'un espace depuis une date : réponses et médias.
-- Sommée par la base : l'API ne renvoie jamais plus de 1 000 lignes par lecture.
create or replace function public.studio_depense(p_workspace uuid, p_depuis timestamptz)
returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(cout) from public.studio_messages where workspace_id = p_workspace and created_at >= p_depuis and cout is not null), 0)
       + coalesce((select sum(cout) from public.studio_medias where workspace_id = p_workspace and created_at >= p_depuis and cout is not null), 0);
$$;
revoke all on function public.studio_depense(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.studio_depense(uuid, timestamptz) to service_role;

-- Plafond global d'ouvertures automatiques d'espaces gratuits par 24 h (gouvernance.ts).
insert into public.studio_config (cle, valeur) values ('inscriptions_max_jour', '50')
on conflict (cle) do nothing;
