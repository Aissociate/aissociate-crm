-- Studio IA — « Nouveautés » (src/studio/nouveautes.ts, pages/Nouveautes.tsx) : identifiant de la
-- dernière nouveauté vue par l'utilisateur. Vide = aucune : seules celles des 30 derniers jours sont
-- signalées. Tant que la colonne n'existe pas, le Studio retient l'information dans le navigateur.
alter table public.studio_users add column if not exists nouveaute_vue text;

notify pgrst, 'reload schema';
