# CGV du Studio : Option Prospection et badge de découverte du Stage

Modifications apportées aux CGV « Agents virtuels IA » le 2 décembre 2026 (version 1.1). Les CGV ne sont pas dans le dépôt : ce sont des livrables de l'espace Aissociate, en base de production, désignés par `studio_config.cgv_livrables`. Toute modification change leur empreinte et redemande l'acceptation à chaque utilisateur du Studio à sa prochaine connexion.

Trois points sont des choix, pas des reprises de l'existant, et méritent la relecture d'un conseil : Contacts non remboursables, non cessibles et perdus à la clôture de l'espace ; interdiction de revente ; absence de garantie sur l'exactitude des fiches.

## Article 2 : deux définitions ajoutées

Ajouté avant « **Données du Client** : » :

> **Option Prospection** : service facultatif, distinct du Contrat et des Avenants, par lequel un Agent recherche des entreprises répondant aux critères du Client parmi les fiches d'établissement publiées sur Google Maps.
>
> **Contact** : fiche d'établissement restituée au Client par l'Option Prospection (dénomination, activité, adresse, téléphone, site internet, note et nombre d'avis, lorsqu'ils sont publiés).

## Article 4.6 : badge de découverte et cadeau du Stage

Remplace « **sans badge d'accès** à un service tiers. » :

> avec **un (1) badge d'accès offert pendant les sept (7) jours** qui suivent l'ouverture de l'espace, puis sans badge d'accès à un service tiers : passé ce délai, la connexion établie reste en place mais les Agents ne l'utilisent plus tant qu'aucun Contrat ou Avenant ne comprend de badge. Il comprend, à titre de découverte et une seule fois par espace, **dix (10) Contacts** de l'Option Prospection.

## Article 5.1 : ligne du Stage

Remplace « 10 h de travail par mois, aucun badge d'accès, 1 responsable, 1 Go | » :

> 10 h de travail par mois, 1 badge d'accès offert les 7 premiers jours puis aucun, 1 responsable, 1 Go |

## Article 5.1 : ligne de prix de l'option

Ajouté avant « | Parcours d'intégration (facultatif) | » :

> | Option Prospection (facultative) | **15 € HT les 1 000 Contacts**, réglés en une fois, sans abonnement ; 10 Contacts offerts une fois en Stage |

## Article 5.6 : nouveau

Ajouté avant « ## Article 6 — Facturation et paiement » :

> **5.6. Option Prospection.** L'Option Prospection est facultative et facturée à part du Contrat et de ses Avenants. Elle s'achète en ligne depuis l'espace du Client, par lot de Contacts prépayés, au prix affiché au moment de l'achat, réglé comptant en une fois par carte bancaire, sans abonnement ni reconduction. Un (1) Contact est décompté du solde pour chaque fiche d'établissement effectivement restituée ; une recherche qui échoue ou ne restitue aucune fiche n'est pas décomptée. Les Contacts non utilisés se reportent sans limite de durée tant que l'espace du Client est ouvert ; ils ne sont ni remboursables ni cessibles et sont perdus à la clôture de l'espace. Lorsque le solde est épuisé, aucune nouvelle recherche n'est lancée jusqu'à l'achat d'un nouveau lot. Les demandes adressées aux Agents pour ces recherches restent décomptées du temps de travail dans les conditions de l'article 5.2.

## Article 11.7 : nouveau

Ajouté avant « ## Article 12 — » :

> **11.7. Option Prospection.** Les Contacts proviennent de fiches d'établissement rendues publiques par leurs titulaires sur un service tiers. Le Prestataire n'en garantit ni l'exhaustivité, ni l'exactitude, ni l'actualité, et ne fournit aucune adresse électronique. Le Client est seul responsable de l'usage qu'il en fait, en particulier du respect des règles applicables à la prospection commerciale (information des personnes, droit d'opposition, opposition au démarchage téléphonique) et, lorsqu'une fiche concerne une personne physique, de la réglementation visée à l'article 9. Il s'interdit de revendre ou de céder les Contacts à des tiers.

## Article 23.3 : version

Ajouté après « **23.3.** » :

> Version 1.1 — 2 décembre 2026 (Option Prospection : articles 2, 4.6, 5.1, 5.6 et 11.7 ; badge d'accès de découverte du Stage : articles 4.6 et 5.1).

---

# Version 1.2 : adresses e-mail de contact (appliquée le 2 décembre 2026)

L'Option Prospection restitue aussi l'adresse e-mail que l'entreprise publie sur son propre site internet (branche `studio-prospection-emails`, PR 62). Les trois remplacements ci-dessous ont été appliqués au livrable CGV en base de production le 2 décembre 2026, avant la mise en production du code ; chaque utilisateur du Studio doit accepter de nouveau les CGV à sa prochaine connexion. L'ancien texte est gardé sur le serveur dans `/root/cgv-studio-avant-2026-12-02-v1.2.md`.

Un projet d'interdiction des envois groupés aux Contacts depuis le Studio a été écarté : obligation nouvelle du Client, elle aurait pu relever du préavis de soixante jours de l'article 23.2. La consigne de l'agent empêche ces envois côté produit.

Un point est un choix et mérite la relecture d'un conseil : la fourniture d'adresses électroniques, qui peuvent être des données personnelles lorsqu'elles sont nominatives (article 9). L'annexe RGPD n'a pas été modifiée.

## Article 2 : définition de « Contact »

Remplace « (dénomination, activité, adresse, téléphone, site internet, note et nombre d'avis, lorsqu'ils sont publiés). » :

> (dénomination, activité, adresse, téléphone, site internet, note et nombre d'avis, lorsqu'ils sont publiés, ainsi que, le cas échéant, l'adresse électronique de contact que l'établissement publie sur son propre site internet).

## Article 11.7 : remplacé

Remplace l'article 11.7 en entier :

> **11.7. Option Prospection.** Les Contacts proviennent de fiches d'établissement rendues publiques par leurs titulaires sur un service tiers et, pour l'adresse électronique de contact, du site internet que l'établissement y désigne. Le Prestataire n'en garantit ni l'exhaustivité, ni l'exactitude, ni l'actualité ; en particulier, il ne garantit pas qu'une adresse électronique soit restituée pour chaque Contact, un Contact étant décompté qu'il en comporte une ou non. Le Client est seul responsable de l'usage qu'il en fait, en particulier du respect des règles applicables à la prospection commerciale (information des personnes, droit d'opposition, opposition au démarchage téléphonique, prospection par courrier électronique limitée à un objet en rapport avec l'activité professionnelle du destinataire et assortie d'un moyen simple de s'y opposer) et, lorsqu'une fiche ou une adresse électronique concerne une personne physique, de la réglementation visée à l'article 9. Il s'interdit de revendre ou de céder les Contacts à des tiers.

## Article 23.3 : version

Ajouté après « **23.3.** » :

> Version 1.2 — 2 décembre 2026 (Option Prospection : adresse électronique de contact, articles 2 et 11.7).
