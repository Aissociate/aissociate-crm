-- Charte de marque dans l'espace documentaire.
--
-- Les logos de la charte (docs/charte) et la planche de repères sont rangés
-- dans l'espace documentaire, dossier « Marque ». Le document portant
-- l'étiquette « logo-documents » est le logo posé sur tous les documents
-- produits (devis, factures, conventions, attestations, documents Qualiopi) :
-- voir supabase/functions/_shared/marque.ts. Le remplacer là-bas (même
-- étiquette) change les documents produits ensuite.
--
-- Les fichiers sont servis par le site (public/marque). Rejouable sans doublon.

insert into public.documents (titre, categorie, description, fichier_url, dossier, tags, statut)
select v.titre, 'marque', v.description, 'https://aissociate.re/marque/' || v.fichier, 'Marque', v.tags, 'actif'
from (values
  ('Logo Aissociate — documents (fond clair)',
   'Logo de la charte, fond transparent. C''est lui qui est posé en en-tête de tous les documents produits par le CRM (étiquette « logo-documents »).',
   'logo.png', array['marque', 'logo', 'logo-documents']),
  ('Logo Aissociate — fond sombre',
   'Version blanche et orange clair, pour un fond taupe ou noir.',
   'logo-fond-sombre.png', array['marque', 'logo']),
  ('Logo Aissociate — branche Formation',
   'Logo, filet orange et branche « Formation ». Pour les supports de l''activité de formation.',
   'logo-formation.png', array['marque', 'logo']),
  ('Logo Aissociate — branche Studio IA',
   'Logo, filet orange et branche « Studio IA ».',
   'logo-studio-ia.png', array['marque', 'logo']),
  ('Logo Aissociate — famille (trois branches)',
   'Version principale de la marque mère : logo, filet orange et les trois branches. Pour les couvertures et les supports institutionnels.',
   'logo-famille.png', array['marque', 'logo']),
  ('Monogramme Aissociate',
   '« AI » sur carré taupe. Pour les icônes, les avatars et les aplats orange où le logo complet ne convient pas.',
   'monogramme.png', array['marque', 'logo']),
  ('Charte de marque — repères (couleurs, typographies, règles)',
   'Planche de synthèse de la charte : couleurs avec leurs codes, typographies, règles d''usage et versions du logo.',
   'charte-reperes.png', array['marque', 'charte'])
) as v(titre, description, fichier, tags)
where not exists (select 1 from public.documents d where d.titre = v.titre);

-- Le réglage « Logo » des paramètres (encore lu par la signature des e-mails)
-- passe lui aussi au logo de la charte : l'ancien logo ne sort plus nulle part.
update public.parametres
set valeur = jsonb_set(coalesce(valeur, '{}'::jsonb), '{logo_url}', to_jsonb('https://aissociate.re/marque/logo.png'::text))
where cle = 'organisme';
