/*
  # Démos en visio : relance des prospects absents

  Après le rendez-vous, l'équipe indique « venu » (honore) ou « absent » depuis la
  fiche contact. « Absent » peut envoyer l'e-mail « nous nous sommes manqués » ;
  `relance_absent_at` évite de l'envoyer deux fois pour le même rendez-vous.

  Prod (hors Supabase) :
    ssh root@76.13.37.71 'docker exec -i aissociate-db psql -U postgres -d aissociate -v ON_ERROR_STOP=1 --single-transaction' < supabase/migrations/20261214110000_demo_rdv_relance_absent.sql
  puis recharger le cache de schéma de l'API (GET sur une table inexistante après 10 s).
*/

alter table public.demo_rdv add column if not exists relance_absent_at timestamptz;

-- Tableau de bord : rendez-vous par date.
create index if not exists idx_demo_rdv_debut on public.demo_rdv (debut desc);
