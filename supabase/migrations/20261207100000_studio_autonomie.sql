-- Studio IA — mode autonome (supabase/functions/studio/autonomie_regles.ts) : actions que le propriétaire
-- laisse ses agents faire sans validation, par espace.
--   { "actions": { "<clé>": null | ["agent", …] }, "plafond_jour": 20, "accord_chat": true }
-- Clé absente de "actions" = action soumise à validation (tout est éteint par défaut).
-- Une action autonome reste un livrable décidé : decide_par = « autonome:<agent> » (la garde
-- trg_studio_livrables_garde s'applique donc telle quelle).
-- Tant que la colonne n'existe pas : mode indisponible, tout reste soumis à validation.
alter table public.studio_workspaces add column if not exists autonomie jsonb;

notify pgrst, 'reload schema';
