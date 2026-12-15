# CRM Formation — AIssociate

CRM métier de gestion des dossiers de formation (organisme Qualiopi), conçu pour
être **100 % compatible Bolt** (WebContainer) avec **Supabase** comme base de données.

## Stack

- **Vite + React 18 + TypeScript** (tourne intégralement en WebContainer / Bolt)
- **Tailwind CSS 3**
- **Supabase** — Postgres + Auth + Row Level Security, via `@supabase/supabase-js`
- `react-router-dom`, `recharts`, `lucide-react`, `date-fns`

Aucune dépendance native, aucun serveur Node persistant : toute la persistance passe par Supabase.

## Démarrage dans Bolt

1. Importer/ouvrir le projet dans [bolt.new](https://bolt.new).
2. Cliquer sur **« Connect to Supabase »** (en haut à droite). Bolt crée/lie un projet
   Supabase, renseigne `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` et applique
   les migrations de `supabase/migrations/`.
3. L'application démarre. Créer un compte depuis l'écran de connexion.
4. Promouvoir le premier compte en **admin** : table `profiles`, colonne `role` → `admin`
   (SQL editor Supabase). Les comptes suivants peuvent ensuite être gérés depuis
   **Administration**.

## Démarrage local (hors Bolt)

```bash
cp .env.example .env          # renseigner URL + clé anon Supabase
npm install
npm run dev
```

Appliquer les migrations SQL (`supabase/migrations/`) dans l'ordre via le SQL editor
de Supabase ou la CLI `supabase db push`.

## Modules (alignés sur le CDC)

| CDC | Module | Page |
|-----|--------|------|
| 4.1 | CRM — contacts, entreprises, pipeline | `/contacts`, `/entreprises`, `/pipeline` |
| 4.2 | Dossiers par financeur + workflow + pièces | `/dossiers`, `/dossiers/:id` |
| 4.3 | Génération de plans de formation | `/plans`, `/formations` |
| 4.4 | Recrutement (offres + candidats) | `/recrutement` *(manager)* |
| 4.5 | Espace documentaire versionné | `/documents` |
| 4.6 | Kanban paramétrable | `/kanban` |
| 4.7 | Messagerie | `/messagerie` |
| 4.8 | Statistiques & reporting | `/statistiques` |
| 4.9 | Administration & RBAC, paramètres | `/administration`, `/parametres` *(admin)* |

## Droits (RBAC — CDC 2.1)

Appliqués **côté base via RLS** *et* côté UI :

- **admin** : accès total, gestion des utilisateurs et paramètres.
- **directeur_commercial** : tous les dossiers, catalogue, plans, recrutement, stats collectives.
- **conseiller** : ses propres dossiers/contacts, catalogue en lecture seule,
  pas de recrutement ni d'export RGPD.

## Schéma Supabase

Voir `supabase/migrations/` (7 fichiers ordonnés) : enums + socle, CRM, formations/dossiers,
documents/kanban/mail/recrutement, audit/paramètres, **policies RLS**, et **seed** des
financeurs, workflows, formations et tableau Kanban par défaut.

## Stockage de fichiers (Supabase Storage)

Migration `supabase/migrations/20250101000008_storage.sql` : buckets `documents` (public),
`pieces` (privé), `cv` (privé) + policies pour utilisateurs authentifiés. L'upload est câblé
dans **Dossiers › pièces justificatives**, **Espace documentaire** et **Recrutement › CV**.
Les buckets privés sont ouverts via des **URL signées** (`createSignedUrl`).

## Envoi d'e-mails (Edge Function SMTP)

`supabase/functions/send-email/index.ts` (Deno + denomailer). La page **Messagerie** l'appelle
via `supabase.functions.invoke('send-email', …)`.

```bash
supabase functions deploy send-email
supabase secrets set SMTP_HOST=… SMTP_PORT=587 SMTP_USERNAME=… SMTP_PASSWORD=… SMTP_FROM=…
```

Sans déploiement/secrets, l'envoi échoue proprement et le message est conservé en brouillon.

### Réception IMAP

`supabase/functions/fetch-emails/index.ts` (imapflow + mailparser). Le bouton **Synchroniser**
de la Messagerie (onglet **Reçus**) appelle cette fonction ; elle relève les messages non lus de
la boîte INBOX, les insère (`direction = 'entrant'`, dédoublonnés sur `message_id`) et les marque
lus côté serveur.

```bash
supabase functions deploy fetch-emails
supabase secrets set IMAP_HOST=… IMAP_PORT=993 IMAP_USERNAME=… IMAP_PASSWORD=…
```

**Relève automatique** : la migration `…195603_cron_imap.sql` planifie un appel à `fetch-emails`
toutes les 15 min via `pg_cron` + `pg_net`. Prérequis — créer deux secrets dans **Supabase → Vault** :
`project_url` (= `https://<ref>.supabase.co`) et `service_role_key`. Si absents, la migration ne
plante pas (NOTICE) ; rejouez-la après avoir ajouté les secrets.

## Capture mobile (`/mobile`)

Page plein écran destinée au téléphone du conseiller, derrière le login CRM et installable sur
l'écran d'accueil Android (`public/manifest.webmanifest`, icônes régénérables par
`node scripts/gen-icons.mjs`).

Déroulé : choix de l'interlocuteur (numéro composé, contact existant ou nouveau prospect) →
enregistrement au micro → transcription → compte-rendu déversé dans la fiche contact
(action « appel » réalisée + relance planifiée + champs de qualification restés vides).

- **Limite Android** : aucun navigateur n'accède au flux d'un appel téléphonique. On enregistre
  le **micro** : l'appel doit être en haut-parleur, ou l'entretien en présentiel.
- L'audio est découpé en **segments de 4 minutes** (`src/lib/audioRecorder.ts`) téléversés au fil
  de l'eau dans le bucket privé `conversations` : un onglet tué ne perd que le morceau en cours.
- `supabase/functions/conversation/index.ts` transcrit segment par segment
  (OpenRouter `/audio/transcriptions`, modèle `parametres.ai.model_stt`, défaut `openai/whisper-1`)
  puis rédige le compte-rendu avec le modèle de chat habituel. Le traitement tourne en **tâche de
  fond** ; la page suit l'avancement en relisant la ligne `conversations`.
- Réécoute et transcription complète depuis la fiche contact (`ConversationsContact.tsx`).

## Intégration continue (GitHub Actions)

`.github/workflows/ci.yml` exécute `npm ci` + `npm run build` (typecheck Vite/tsc) à chaque push
et pull request sur `main`.

## Versioning des pièces justificatives

Chaque pièce d'un dossier conserve son historique : téléverser un fichier remplaçant un fichier
existant archive l'ancien dans `piece_versions` (migration 10) et incrémente `dossier_pieces.version`.
L'historique est consultable depuis la fiche dossier (bouton `vN` à côté de la pièce).

## Import Google Sheets (candidatures & prospects)

`supabase/functions/import-sheets/index.ts` importe deux Google Sheets publiés
(« toute personne avec le lien ») dans Supabase, de façon **idempotente**
(déduplication via `external_id`) :

- **Candidatures « Chargé de formation »** (export Meta Lead Ads) → table `candidats`,
  rattachées à l'offre *Chargé de formation*. Les réponses libres (motivation,
  expérience, etc.) sont consignées en notes.
- **Prospects en cours** → table `contacts` (type *prospect*). Entreprise, ville,
  questionnaire **et commentaires** (colonnes de suivi) sont conservés en **notes**.

Déclenchement :
- **Manuel** — boutons « Importer candidatures » (Recrutement) et « Importer prospects » (Contacts).
- **Automatique** — migration `…195605_cron_import.sql` (toutes les heures via `pg_cron`).

```bash
supabase functions deploy import-sheets
# IDs surchargeables si besoin :
supabase secrets set SHEET_CANDIDATS_ID=… SHEET_PROSPECTS_ID=…
```

Les IDs des deux feuilles fournies sont les valeurs par défaut intégrées à la fonction.

## Prospects des formulaires Meta (import direct)

`supabase/functions/meta-leads/index.ts` lit les formulaires Lead Ads de la page Facebook
(Graph API `/{page}/leadgen_forms` puis `/{form}/leads`) et crée les contacts *prospect*, sans Google Sheet.

- Toutes les 5 min (tâche `meta-leads`, `deploy/data/sql/30-cron.sql`) et à la demande :
  Paramètres › Publicité Meta › « Importer maintenant ».
- Réglages dans `parametres.meta_ads` : `leads_page_token` (jeton de page, permission `leads_retrieval`),
  `leads_page_id` (défaut : page Aissociate), `leads_form_ids` (défaut : tous les formulaires sauf le recrutement).
  Sans jeton de page, le jeton du compte publicitaire sert à obtenir celui de la page (utilisateur système).
- Même clé de déduplication que l'import du Sheet (`pros:<email|tél|nom>`) : aucun doublon entre les deux.
  Contacts supprimés jamais recréés (`import_exclusions`), nouvelle soumission = note « relead » + tag.
- Tags posés : « nouveau prospect » et `meta: <nom du formulaire>` ; répartition tour à tour entre conseillers.
- Premier passage : 30 jours d'historique ; ensuite depuis la dernière synchro (`parametres.meta_leads_etat`)
  avec une heure de recouvrement. Journal des passages utiles dans `job_runs` (`meta-leads`).

## Facturation & rapprochement Qonto

Module **Factures** (`/factures`) : création libre ou depuis un devis, PDF conforme
(Edge Function `generate-facture`, bucket privé `factures`), échéances, statuts.
L'Edge Function `qonto-sync` (cron quotidien + bouton « Rapprocher Qonto ») marque
« payée » toute facture dont un virement Qonto porte le **montant ET le numéro** ;
un montant identique sans référence est listé « à vérifier ». Config :
`supabase secrets set QONTO_LOGIN=… QONTO_SECRET_KEY=…` (ou `parametres`, clé `qonto`).

## Factures émises (reprise hors CRM)

Depuis novembre 2026 les factures sont émises dans un outil externe (numéros `AA-MM-rang`).
La page `/factures` (direction) sert uniquement à les reprendre : saisie rapide, sans PDF ni
ligne de prestation. Ces lignes portent `factures.origine = 'hors_crm'` (`'crm'` pour les
anciennes factures générées par le CRM), `client_nom` et `financement_type`. Contrôles et
calcul du cadre C : `src/lib/facturesEmises.ts`. La section ci-dessus décrit l'ancien module,
dont la page a été retirée.

## BPF (Bilan Pédagogique et Financier)

Page `/bpf` (direction) : pré-remplissage du Cerfa 10443 — cadre C (produits par
type de financeur, depuis les factures émises ; la page affiche la dernière facture connue), stagiaires et heures-stagiaires (sessions
du Calendrier), export CSV par exercice.

## Espace client / apprenant

Bouton « Espace client » de la fiche contact → lien tokenisé `/espace/:token`
(page publique non indexée). Le client y retrouve sessions, devis, factures,
documents, questionnaires à répondre, signatures et émargement. Données servies
par l'Edge Function `espace-client` (service role) ; chaque consultation est
tracée dans `espace_consultations` (Qualiopi).

## Notifications & observabilité

- **Cloche de notifications** (sidebar, temps réel) + e-mail de synthèse quotidien :
  Edge Function `notifications-cron` (cron 03:00 UTC) — relances échues, devis sans
  réponse (7 j), factures échues, propositions IA en attente. Déduplication par
  `dedupe_key`.
- **Recherche globale Ctrl+K** : contacts, entreprises, dossiers, formations,
  documents, e-mails, devis, factures (RLS appliquée).
- **Doublons de contacts** : bouton « Doublons » (page Contacts) — détection
  (e-mail / téléphone / nom) et fusion (direction) via `merge_contacts()`, qui
  réaffecte dynamiquement toutes les FK et exclut l'`external_id` de l'import.
- **Santé des jobs** (Administration) : journal `job_runs` alimenté par les
  Edge Functions planifiées + erreurs front (`client_errors`, ErrorBoundary).
- **Temps réel** : Messagerie, Tickets et badge mails via Supabase Realtime.
- **RGPD** : Edge Function `rgpd-purge` (cron hebdo) — candidats refusés,
  segments audio, page_views anciens ; délais dans `parametres` (clé `rgpd`).
- **Anti-spam** : honeypot + délai minimal sur les formulaires publics, et
  trigger de rate-limit sur `contact_requests` (5/h par e-mail, 100/h global).

## Tests

`npm test` (vitest) : tests unitaires de `src/lib` (utils, jours fériés,
pipeline). Exécutés en CI avant le build.

## Points d'extension (CDC v2 / Lot 4)

- Connecteurs financeurs (EDOF…) et signature électronique → intégrations externes.
- Régénération des types : `npx supabase gen types typescript` → `src/lib/database.types.ts`.
