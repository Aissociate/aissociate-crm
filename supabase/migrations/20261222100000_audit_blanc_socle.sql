/*
  # Audit blanc Qualiopi, lot 1 : référentiel V10 et cadrage des audits

  1. `qualiopi_indicateurs` passe du référentiel à 32 indicateurs à celui du guide
     de lecture V10 (novembre 2026, 33 indicateurs) : intitulés, preuves attendues,
     indicateurs aménagés pour les nouveaux entrants, ajout du 33 (apprentissage).
     Le 29 passe au critère 6 et devient non applicable (réservé aux CFA) ; le 16
     dépend du caractère certifiant.
     Les commentaires et les statuts saisis ne sont pas touchés, sauf « à compléter »
     sur un indicateur non applicable, qui faussait le taux de conformité.
     Lignes générées depuis supabase/functions/_shared/qualiopi_referentiel.ts.

  2. Tables de la rubrique « Audit blanc » :
       audit_organismes  organismes audités (Aissociate et clients)
       audits_blancs     un audit : périmètre (cadrage), version du référentiel, état

  Droits : direction seulement (is_manager), car les audits portent sur des clients.

  Prod (hors Supabase) :
    ssh root@76.13.37.71 'docker exec -i aissociate-db psql -U postgres -d aissociate -v ON_ERROR_STOP=1 --single-transaction' < supabase/migrations/20261222100000_audit_blanc_socle.sql
  puis recharger le cache de schéma de l'API (GET sur une table inexistante après 10 s).
*/

insert into public.qualiopi_indicateurs
  (numero, critere, intitule, applicable, niveau, nouvel_entrant, preuves_attendues) values
  (1, 1, 'Information du public sur les prestations', 'oui', 'organisme', false, 'Site internet, plaquettes, réseaux sociaux, conditions générales, propositions commerciales.'),
  (2, 1, 'Diffusion des indicateurs de résultats', 'oui', 'organisme', true, 'Taux de satisfaction, d''abandon, de réalisation des heures, de retour des enquêtes, publiés avec leur mode de calcul.'),
  (3, 1, 'Information sur les certifications préparées', 'si_certifiante', 'organisme', true, 'Taux d''obtention et de présentation à l''examen, taux d''insertion, supports d''information.'),
  (4, 2, 'Analyse du besoin du bénéficiaire', 'oui', 'dossier', false, 'Grille d''analyse, diagnostic préalable, compte rendu d''entretien, dossier d''admission.'),
  (5, 2, 'Objectifs opérationnels et évaluables', 'oui', 'dossier', false, 'Programme, convention, compétences visées, indicateurs de suivi.'),
  (6, 2, 'Contenus et modalités adaptés aux objectifs et aux publics', 'oui', 'mixte', false, 'Déroulé pédagogique, séquences, grilles d''évaluation, modalités d''accompagnement.'),
  (7, 2, 'Adéquation des contenus à la certification visée', 'si_certifiante', 'organisme', false, 'Tableau croisé contenus et référentiel, habilitation ou convention avec le certificateur.'),
  (8, 2, 'Positionnement et évaluation des acquis à l''entrée', 'oui', 'dossier', false, 'Test, questionnaire, entretien, auto-positionnement, vérification des prérequis.'),
  (9, 3, 'Information sur les conditions de déroulement', 'oui', 'dossier', false, 'Règlement intérieur, livret d''accueil, convocation, noms des référents, modalités d''accès à la plateforme.'),
  (10, 3, 'Adaptation de la prestation et du suivi', 'oui', 'dossier', false, 'Livret de suivi, groupes de niveaux, entretiens, aménagements, emplois du temps.'),
  (11, 3, 'Évaluation de l''atteinte des objectifs', 'oui', 'dossier', true, 'Évaluations en cours et en fin de prestation, bilans, comptes rendus, livret de compétences.'),
  (12, 3, 'Engagement, prévention des ruptures et des violences', 'oui', 'dossier', false, 'Procédure d''abandon et de relance, procédure de signalement portée à la connaissance de tous, référent désigné, suivi des signalements.'),
  (13, 3, 'Coordination de l''alternance avec l''entreprise', 'non_applicable', 'organisme', true, 'Carnet de liaison, comptes rendus de visite, plannings, référent identifié.'),
  (14, 3, 'Accompagnement socio-professionnel et citoyen', 'non_applicable', 'organisme', true, 'Projets, aides, intervenants sociaux, procédure de traitement des ruptures.'),
  (15, 3, 'Information sur les droits et devoirs des apprentis', 'non_applicable', 'organisme', false, 'Règlement intérieur du CFA, livret d''accueil, réunions d''information, coordonnées du médiateur.'),
  (16, 3, 'Conditions de présentation à la certification', 'si_certifiante', 'organisme', false, 'Inscriptions aux sessions, règlement d''examen, convention avec le certificateur, procès-verbaux.'),
  (17, 4, 'Moyens humains, techniques et environnement', 'oui', 'organisme', false, 'Bail, registre d''accessibilité, document unique, matériel, CV, compte observateur sur la plateforme.'),
  (18, 4, 'Mobilisation et coordination des intervenants', 'oui', 'organisme', false, 'Organigramme, liste des intervenants, contrats, fiches de poste, comptes rendus de réunion.'),
  (19, 4, 'Ressources pédagogiques et appropriation', 'oui', 'organisme', true, 'Supports, modalités d''accès, assistance, statistiques de connexion, relances, liste des référents.'),
  (20, 4, 'Référents, conseil de perfectionnement et gouvernance', 'non_applicable', 'organisme', false, 'Composition et procès-verbal du conseil, noms des référents, actions menées, plan de supervision.'),
  (21, 5, 'Compétences des intervenants', 'oui', 'organisme', false, 'CV, diplômes, modalités de recrutement, entretiens, évaluation des intervenants.'),
  (22, 5, 'Développement des compétences du personnel', 'oui', 'organisme', true, 'Plan de développement des compétences, attestations de formation, échanges de pratiques.'),
  (23, 6, 'Veille légale et réglementaire', 'oui', 'organisme', false, 'Registre de veille, abonnements, actualisation des supports, diffusion interne, preuve de dépôt des comptes.'),
  (24, 6, 'Veille sur les métiers et les compétences', 'oui', 'organisme', true, 'Registre de veille, salons, réseau professionnel, évolutions apportées aux contenus.'),
  (25, 6, 'Veille pédagogique et technologique', 'oui', 'organisme', true, 'Registre de veille, conférences, évolutions des modalités ou outils.'),
  (26, 6, 'Réseau et accompagnement handicap', 'oui', 'organisme', true, 'Liste de partenaires (Agefiph, Cap emploi, MDPH), échanges, référent handicap, Ressource Handicap Formation.'),
  (27, 6, 'Conformité des sous-traitants et salariés portés', 'oui', 'organisme', false, 'Contrats de sous-traitance, processus de sélection et de pilotage, justificatifs reçus.'),
  (28, 6, 'Réseau de partenaires pour les périodes en entreprise', 'oui', 'organisme', false, 'Conventions, liste d''entreprises partenaires, comités de pilotage, livret d''alternance.'),
  (29, 6, 'Insertion professionnelle et poursuite d''études', 'non_applicable', 'mixte', false, 'Salons, visites d''entreprise, ateliers, partenariats, réseau d''anciens.'),
  (30, 7, 'Recueil des appréciations', 'oui', 'mixte', false, 'Questionnaires à chaud et à froid, sollicitation annuelle des financeurs, comptes rendus, analyse.'),
  (31, 7, 'Traitement des difficultés, réclamations et aléas', 'oui', 'organisme', false, 'Procédure, accusés de réception, réponses, tableau de suivi des réclamations.'),
  (32, 7, 'Amélioration continue et analyse des risques', 'oui', 'organisme', true, 'Plan d''amélioration, suivi des mesures, causes d''abandon, analyse des risques, audit interne.'),
  (33, 7, 'Évaluation des enseignements par les apprenants', 'non_applicable', 'organisme', false, 'Dispositif de recueil, transmission aux équipes, plans d''actions, mesure de l''efficacité.')
on conflict (numero) do update set
  critere = excluded.critere,
  intitule = excluded.intitule,
  nouvel_entrant = excluded.nouvel_entrant,
  preuves_attendues = excluded.preuves_attendues;

-- Corrections d'application, seulement si la valeur d'origine n'a pas été modifiée.
update public.qualiopi_indicateurs set applicable = 'non_applicable' where numero = 29 and applicable = 'oui';
update public.qualiopi_indicateurs set applicable = 'si_certifiante' where numero = 16 and applicable = 'non_applicable';
update public.qualiopi_indicateurs set statut = 'non_applicable'
 where applicable = 'non_applicable' and statut = 'a_completer';

create table if not exists public.audit_organismes (
  id            uuid primary key default gen_random_uuid(),
  nom           text not null check (btrim(nom) <> ''),
  -- Aissociate : seul organisme dont les pièces du CRM pourront être rattachées à un audit.
  interne       boolean not null default false,
  entreprise_id uuid references public.entreprises(id) on delete set null,
  site_web      text,
  created_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists uq_audit_organisme_interne on public.audit_organismes (interne) where interne;
create unique index if not exists uq_audit_organisme_entreprise on public.audit_organismes (entreprise_id) where entreprise_id is not null;

create table if not exists public.audits_blancs (
  id                  uuid primary key default gen_random_uuid(),
  organisme_id        uuid not null references public.audit_organismes(id) on delete restrict,
  titre               text not null check (btrim(titre) <> ''),
  referentiel_version text not null default 'V10',
  cadrage             jsonb not null default '{}'::jsonb check (jsonb_typeof(cadrage) = 'object'),
  etat                text not null default 'cadrage' check (etat in ('cadrage', 'en_cours', 'valide')),
  responsable_id      uuid references public.profiles(id) on delete set null,
  date_audit          date,
  created_by          uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists idx_audits_blancs_organisme on public.audits_blancs (organisme_id);

drop trigger if exists trg_audit_organismes_updated on public.audit_organismes;
create trigger trg_audit_organismes_updated before update on public.audit_organismes
  for each row execute function public.set_updated_at();
drop trigger if exists trg_audits_blancs_updated on public.audits_blancs;
create trigger trg_audits_blancs_updated before update on public.audits_blancs
  for each row execute function public.set_updated_at();

alter table public.audit_organismes enable row level security;
alter table public.audits_blancs enable row level security;
revoke all on public.audit_organismes, public.audits_blancs from anon, authenticated;
grant select, insert, update, delete on public.audit_organismes, public.audits_blancs to authenticated;
grant all on public.audit_organismes, public.audits_blancs to service_role;

drop policy if exists audit_organismes_direction on public.audit_organismes;
create policy audit_organismes_direction on public.audit_organismes for all to authenticated
  using (public.is_manager()) with check (public.is_manager());
drop policy if exists audits_blancs_direction on public.audits_blancs;
create policy audits_blancs_direction on public.audits_blancs for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

insert into public.audit_organismes (nom, interne, site_web)
select 'Aissociate', true, 'https://aissociate.re'
 where not exists (select 1 from public.audit_organismes where interne);
