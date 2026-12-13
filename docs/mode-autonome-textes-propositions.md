# Mode autonome du Studio : mettre les textes en accord avec le produit

Document de propositions du 14/12/2026. Les parties A, B et D (site, agent de démonstration, écrans du Studio) ont été appliquées le même jour après accord. Les conditions générales (C et partie 3) et la production n'ont pas été modifiées.

> Les clauses contractuelles ci-dessous sont un **projet à faire relire par un professionnel du droit**. Ce n'est pas un avis juridique.

---

## 1. Ce que le mode autonome fait réellement (lu dans le code)

**En une phrase :** par défaut rien ne change (les agents préparent, le propriétaire valide). Le propriétaire de l'espace peut rendre autonomes, une par une, neuf actions précises ; elles partent alors sans validation, uniquement dans une conversation avec un agent.

### Les neuf actions qui peuvent devenir autonomes

| Famille | Action | Limite |
| --- | --- | --- |
| Fichiers | Créer un document dans le Drive ou OneDrive | Rien d'existant n'est modifié |
| Fichiers | Déposer un fichier de « Mes ressources » dans le Drive ou OneDrive | Copie telle quelle |
| Agenda | Créer un rendez-vous | Seulement sans invité |
| E-mails | Écrire au propriétaire ou à un membre de l'espace | Seulement vers les adresses des personnes qui se connectent à l'espace |
| E-mails | Répondre à un e-mail reçu | Sans pièce jointe, 3 destinataires au plus |
| E-mails | Envoyer un nouvel e-mail à l'extérieur | Sans pièce jointe, 3 destinataires au plus |
| Réseaux | Publier ou programmer une publication | Sur les comptes reliés |
| Réseaux | Répondre à un commentaire | — |
| Réseaux | Répondre à un message privé | — |

### Qui l'active, et comment

- **Seul le propriétaire** de l'espace (contrôlé côté serveur). Les autres responsables voient le réglage sans pouvoir le changer.
- Dans « Réglages › Autonomie » : **tout est éteint par défaut**, chaque action s'active séparément, avec une fenêtre de confirmation (« Vous restez responsable de ce qui part en votre nom »).
- Pour toute l'équipe ou pour certains agents seulement.
- **Plafond par jour** pour tout l'espace : 20 par défaut, 100 au plus. Au-delà, retour à la validation jusqu'au lendemain.

### Ce qui reste toujours soumis à validation

- Tout ce que préparent les **routines**, les **traitements en lot** et les **missions reçues par e-mail** : l'autonomie ne joue que dans une conversation ouverte par une personne de l'espace.
- Les mailings, les e-mails avec pièce jointe ou à plus de 3 destinataires extérieurs, les rendez-vous avec invités.
- Les messages qui parlent de virement, d'IBAN, de RIB, de coordonnées bancaires, de cartes cadeaux ou de mot de passe.
- Les actions dans les applications reliées, les API et les serveurs MCP ; la création et la mise en route des routines ; les envois Qualiopi ; tout autre type d'action.

### Ce qui est tracé

- Chaque action autonome est enregistrée comme un livrable, avec la mention « Action autonome : … », l'agent qui l'a faite et l'heure. Elle apparaît dans « Tous les livrables » et dans le journal (décision, puis exécution réussie ou échec).
- Chaque changement du réglage est noté dans le journal avec l'adresse de la personne qui l'a fait et le détail de ce qui a été activé.

### Comment il se désactive

- En éteignant l'action dans « Réglages › Autonomie » : effet immédiat pour la suite.
- L'arrêt d'urgence de « Mon périmètre » suspend tous les agents, donc aussi les actions autonomes.

### Quatre points à connaître avant d'en parler aux clients

1. **Il n'y a pas de retour en arrière sur une action partie.** Un e-mail envoyé ne se rappelle pas ; une publication ou un document se supprime à la main, dans l'outil concerné. Le « retour en arrière » porte sur le réglage, pas sur ce qui est déjà parti. Les textes proposés ne promettent donc pas d'annulation.
2. **Le filtre des sujets bancaires repose sur une liste de mots.** Il arrête les formulations courantes, pas toutes. Les textes ne doivent pas le présenter comme une garantie.
3. **Une conversation menée par un autre responsable de l'espace peut aussi déclencher une action autonome**, dès lors que le propriétaire a activé cette action. C'est le propriétaire qui décide, mais pas forcément lui qui parle à l'agent.
4. **Le mode n'a jamais servi en réel** : en production aujourd'hui, 7 espaces, aucun n'a activé d'action autonome, aucune action autonome n'a été exécutée.

À ne pas confondre : **« c'est ok, envoie »** écrit dans la conversation par le propriétaire (activé par défaut, désactivable) vaut un clic sur « Valider ». C'est une validation, pas de l'autonomie.

---

## 2. Textes à corriger : avant / après

### A. Page de vente — `src/site/pages/AgentsIA.tsx`

**A1. Question fréquente « Les agents envoient-ils des messages à ma place ? » (ligne 126)**

- Avant : « Ils préparent, vous validez. Rien ne part vers vos clients sans votre accord. Les connecteurs (Google Workspace, Outlook, Facebook, Instagram, LinkedIn, TikTok…) permettent de préparer du contenu directement adapté à vos outils. »
- Après : « Par défaut, non : ils préparent, vous validez, et rien ne part vers vos clients sans votre accord. Si vous le souhaitez, vous pouvez autoriser certaines actions précises à partir sans validation (répondre à un e-mail, publier sur vos réseaux, créer un document…). Vous les choisissez une par une, vous fixez un nombre maximum par jour, vous pouvez les désactiver à tout moment, et chaque action reste notée dans votre espace. Les mailings, les e-mails avec pièce jointe et le travail des routines attendent toujours votre accord. Les connecteurs (Google Workspace, Outlook, Facebook, Instagram, LinkedIn, TikTok…) permettent de préparer du contenu directement adapté à vos outils. »

**A2. Bloc « Vous gardez la main » (ligne 302)**

- Avant : « Ils préparent, vous validez. Rien ne part vers un client sans votre accord. Chaque réponse se garde, se note et se retrouve dans votre espace. »
- Après : « Par défaut, ils préparent et vous validez : rien ne part vers un client sans votre accord. Vous seul pouvez autoriser, action par action, ce qu'ils font sans vous demander. Tout se garde, se note et se retrouve dans votre espace. »

**A3. Accroche « Vous décidez, ils préparent. » (ligne 221)** — inchangée : elle reste exacte.

**A4. « Ce n'est pas pour vous si… Vous cherchez une IA qui publie et envoie tout sans votre accord » (ligne 593)** — inchangée : le mode autonome ne fait jamais « tout », et rien sans le choix du propriétaire.

**A5. « Vous voulez garder la main sur ce qui part vers vos clients » (ligne 587)** — inchangée.

### B. Agent de démonstration du site (Sam)

**B1. Présentation du Studio — `supabase/functions/_shared/site_aissociate.ts` (ligne 33)**

- Avant : « Les agents préparent, le client valide : rien ne part sans son accord. »
- Après : « Par défaut, les agents préparent et le client valide : rien ne part sans son accord. Le propriétaire de l'espace peut, s'il le souhaite, rendre autonomes certaines actions précises, une par une : créer un document dans son Drive, poser un rendez-vous sans invité, répondre à un e-mail ou en envoyer un simple, publier ou répondre sur ses réseaux. Il fixe un nombre maximum par jour, peut désactiver chaque action à tout moment, et tout reste noté dans son espace. Restent toujours soumis à son accord : les mailings, les e-mails avec pièce jointe ou à plus de trois destinataires, les messages qui parlent de virement ou de coordonnées bancaires, et tout ce que préparent les routines. »

**B2. Règle de Sam — `supabase/functions/studio-demo/index.ts` (ligne 58)**

- Avant : « Ne dis jamais qu'un agent agit tout seul (envoie, publie, relance, appelle) : il PRÉPARE, le client valide puis envoie. Le Studio ne fait ni SMS, ni appels téléphoniques, ni standard téléphonique. »
- Après : « Par défaut, un agent PRÉPARE et le client valide : ne dis jamais qu'un agent agit tout seul d'office. Si on te pose la question, tu peux dire que le propriétaire peut rendre autonomes certaines actions précises (celles citées plus haut), une par une, et que tout le reste attend son accord. Ne présente pas ce mode comme un pilote automatique, ne promets aucune action hors de cette liste et ne dis pas qu'une action partie peut être annulée. Les relances et travaux récurrents (routines) attendent toujours la validation. Le Studio ne fait ni SMS, ni appels téléphoniques, ni standard téléphonique. »

### C. Conditions générales en vigueur

Le texte en vigueur est la **version 1.2 du 2 décembre 2026**, enregistrée en production (ce n'est pas un fichier du dépôt ; `docs/cgv-studio-contrats-projet.md` est une version 1.0 plus ancienne). Elle ne parle pas du mode autonome, et son article 11.2 dit l'inverse de ce que le produit permet :

- Avant (11.2) : « Les sorties des Agents constituent des propositions soumises à vérification. Le Client s'engage à maintenir une supervision humaine avant toute utilisation externe (envoi à un tiers, publication, décision automatisée) et à vérifier l'exactitude, la conformité et l'absence de caractère préjudiciable des contenus. Le Prestataire ne peut être tenu responsable de l'usage fait des sorties. »

Un client qui active une action autonome se trouve donc, à la lettre, en contradiction avec ce qu'il a accepté. Les modifications proposées sont en partie 3.

### D. Écrans du Studio (non demandé au départ, même problème)

Plusieurs écrans s'adaptent déjà quand une action autonome est active (« Aujourd'hui », page d'un spécialiste). Ceux-ci ne s'adaptent pas :

| Endroit | Avant | Après proposé |
| --- | --- | --- |
| Tutoriel (`src/studio/Tutoriel.tsx`) | « Rien n'est envoyé ni publié sans vous. » | « Par défaut, rien n'est envoyé ni publié sans vous. » |
| Page de connexion (`pages/Connexion.tsx`) | « Rien n'est envoyé sans votre accord. » | « Par défaut, rien n'est envoyé sans votre accord. » |
| Connecteurs (`pages/Connecteurs.tsx`) | « Aucune action n'est jamais lancée sans votre validation. » | « Aucune action n'est lancée sans votre validation, sauf celles que vous avez rendues autonomes dans l'onglet « Autonomie ». » |
| Livrables (`pages/Livrables.tsx`) | « Vos agents préparent, vous décidez : rien n'est envoyé ni publié sans votre validation. » | Même phrase, suivie de « sauf les actions que vous avez rendues autonomes » quand il y en a (comme sur « Aujourd'hui ») |
| Invitation à relier un compte (page `ConnecterInvitation.tsx` et e-mail de `admin/ConnexionsEspace.tsx`) | « rien n'est envoyé ni publié sans validation » | « rien n'est envoyé ni publié sans la validation du propriétaire de l'espace, sauf les actions qu'il a choisi de rendre autonomes » |
| Consignes données aux agents pour les e-mails et les réseaux (`supabase/functions/studio/outils.ts`, lignes 284 et 407) | « N'annonce jamais un e-mail / une publication comme envoyé(e). » | Ajouter : « sauf si le résultat de l'outil indique que l'action a été faite (action rendue autonome par le propriétaire) : dis alors que c'est fait. » |

Restent exacts et inchangés : les textes des routines, des lots, des API, des applications reliées (jamais autonomes) et la mention « Rien ne part sans votre accord » affichée sur une décision en attente.

### E. Entrée « Nouveautés » destinée aux clients

Elle existe déjà (`src/studio/nouveautes.ts`, entrée du 07/12/2026 « Mode autonome : choisissez ce que vos agents font sans vous demander ») et elle est exacte. Proposition : ajouter une entrée le jour où la nouvelle version des conditions est publiée, pour expliquer pourquoi le Studio redemande une acceptation :

- Titre : « Conditions générales mises à jour : le mode autonome y est décrit »
- Texte : « Nos conditions générales décrivent désormais le mode autonome : ce que vous pouvez autoriser, ce qui reste toujours soumis à votre accord, et qui répond de ce qui part en votre nom. Rien ne change si vous n'activez aucune action autonome : vos agents préparent, vous validez. » / « Le Studio vous demande de relire et d'accepter cette nouvelle version à votre prochaine connexion. »

---

## 3. Projet de clauses pour les conditions générales (version 1.3)

> Projet à faire relire par un professionnel du droit avant publication. Ce n'est pas un avis juridique.

**Article 2 — ajouter la définition**

> **Mode autonome** : réglage facultatif, désactivé par défaut, par lequel le Client autorise les Agents à exécuter sans validation préalable certaines catégories d'actions qu'il a lui-même choisies dans son espace.

**Article 11.2 — nouvelle rédaction**

> **11.2. Supervision humaine.** Les sorties des Agents constituent des **propositions** soumises à vérification. Par défaut, aucune action externe (envoi à un tiers, publication, création dans un service tiers) n'est exécutée sans validation préalable du Client dans son espace. Le Client s'engage à vérifier l'exactitude, la conformité et l'absence de caractère préjudiciable des contenus avant de les valider, et à maintenir une **supervision humaine** de l'activité des Agents, y compris lorsqu'il a activé le Mode autonome dans les conditions de l'article 11.7. Le Prestataire ne peut être tenu responsable de l'usage fait des sorties.

**Article 11.7 — nouveau**

> **11.7. Mode autonome.**
>
> **a) Activation.** Le Mode autonome est désactivé par défaut. Il ne peut être activé que par le titulaire du compte propriétaire de l'espace du Client, catégorie d'action par catégorie d'action, parmi celles proposées dans la rubrique « Autonomie » de l'espace, pour tout ou partie des Agents. Chaque activation fait l'objet d'une confirmation à l'écran. Le Client garantit que la personne qui utilise le compte propriétaire est habilitée à l'engager.
>
> **b) Effet.** Une action relevant d'une catégorie activée est exécutée par l'Agent sans validation préalable, dans les conversations menées avec les Agents par le Client ou par les personnes auxquelles il a donné accès à son espace. Elle est réputée faite **sur instruction et au nom du Client**.
>
> **c) Limites.** Le Client fixe un nombre maximal d'actions autonomes par jour, dans la limite proposée par le service. Restent soumises à validation préalable, quel que soit le réglage, les actions que le service ne propose pas au Mode autonome, dont la liste à jour figure dans la rubrique « Autonomie » ; à la date des présentes : les envois groupés, les courriels comportant une pièce jointe ou adressés à plus de trois destinataires extérieurs, les rendez-vous comportant des invités, les actions préparées par les routines, les traitements en lot et les demandes reçues par courriel, ainsi que les actions dans les applications, interfaces et serveurs reliés par le Client. Le Prestataire met en œuvre un filtrage automatique des contenus évoquant un virement, des coordonnées bancaires ou un mot de passe, qui restent alors soumis à validation ; ce filtrage constitue une mesure de précaution et **non une garantie** de détection.
>
> **d) Traçabilité.** Chaque action exécutée en Mode autonome, ainsi que chaque modification du réglage, est enregistrée dans le journal de l'espace du Client, avec sa date, l'Agent concerné et, pour le réglage, l'identité de l'utilisateur qui l'a modifié. Ces enregistrements font foi entre les parties dans les conditions de l'article 20.1.
>
> **e) Désactivation.** Le Client peut désactiver à tout moment, depuis son espace, tout ou partie des catégories activées ; la désactivation vaut pour les actions postérieures. Il peut également suspendre l'ensemble des Agents. Le Client est informé qu'une action déjà exécutée (courriel envoyé, contenu publié, document créé) **ne peut pas être annulée par le service** et qu'il lui appartient, le cas échéant, d'y remédier dans le service tiers concerné. Le Prestataire peut suspendre le Mode autonome dans les conditions de l'article 11.5.
>
> **f) Responsabilité.** Le Client est seul responsable du choix d'activer le Mode autonome, des catégories retenues, et des contenus envoyés, publiés ou créés en son nom à ce titre, notamment au regard des règles applicables à la prospection, à la protection des données et à l'information des destinataires. Il lui appartient de contrôler régulièrement le journal de son espace. La responsabilité du Prestataire ne peut être recherchée que si l'action a été exécutée en dehors des catégories activées par le Client ou au-delà des limites qu'il a fixées, dans les conditions et limites de l'article 18.

**Article 18.2, point 2 — compléter**

> 2. des conséquences de l'usage des sorties des Agents par le Client ou ses préposés, de leur exploitation sans supervision humaine (article 11.2) **et des actions exécutées en Mode autonome dans les catégories et limites choisies par le Client (article 11.7)** ;

**Article 23.3 — version**

> Version 1.3 — [date] (Mode autonome : articles 2, 11.2, 11.7 et 18.2).

### Questions à poser au relecteur

1. L'article 23.2 prévoit 60 jours de préavis pour toute « modification substantielle des obligations du Client ». Le mode autonome étant facultatif, cette version peut-elle s'appliquer immédiatement ?
2. La limite de responsabilité du point f) tient-elle face à un envoi fautif dû à une erreur de l'agent dans une catégorie que le client a activée ?
3. Faut-il imposer une mention de la nature automatisée dans les e-mails et réponses envoyés en mode autonome (article 11.3, point 6, et règlement européen sur l'IA) ?
4. L'annexe sur les données (DPA) doit-elle mentionner que le réglage du mode autonome vaut « instruction documentée » du client ?

### Conséquence pratique de la publication

Les conditions sont un document enregistré en production. Dès que son texte change, **chaque utilisateur doit accepter la nouvelle version à sa connexion suivante**. La publication est donc une action à part, à faire après la relecture, et non avec la modification du site.

---

## 4. Migrations du mode autonome en production

Vérifié en lecture seule le 14/12/2026 : **il n'en reste aucune à appliquer.** La colonne du réglage (`studio_workspaces.autonomie`) existe, ainsi que celles dont le mode dépend (`studio_livrables.decide_par`, `studio_livrables.refus_raison`, `studio_users.nouveaute_vue`). Rien n'a été appliqué ni modifié pendant cette vérification.

---

## 5. Ordre proposé

1. Maintenant, après accord : site (A), agent de démonstration (B), écrans du Studio (D) — une seule PR.
2. Après relecture juridique : publication des conditions version 1.3 (C et partie 3), avec l'entrée « Nouveautés » (E).
3. Ensuite seulement : mettre le mode autonome en avant, après un premier essai réel sur un espace.
