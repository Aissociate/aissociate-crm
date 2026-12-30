// Nouveautés du Studio, lues par le client dans « Nouveautés » (pages/Nouveautes.tsx).
//
// RÈGLE : toute évolution du Studio visible par le client ajoute une entrée EN TÊTE de
// cette liste, dans le même changement que la fonctionnalité (elle part donc en ligne
// avec elle). Écrire pour un dirigeant, pas pour un développeur : ce qui change pour lui,
// puis comment s'en servir. Pas de nom de fichier, de table ni de sigle technique.
// Un correctif invisible ou un changement interne n'a pas d'entrée.

export type Nouveaute = {
  /** Identifiant stable, jamais réutilisé : c'est lui qui mémorise « vu jusqu'ici ». */
  id: string;
  /** Jour de mise en ligne, AAAA-MM-JJ. */
  date: string;
  titre: string;
  /** Explication, un paragraphe par élément. */
  texte: string[];
  /** Page du Studio où essayer la nouveauté. */
  lien?: { to: string; label: string };
  /** Vrai quand l'évolution répond à une demande remontée par des clients. */
  demande?: boolean;
};

/** De la plus récente à la plus ancienne. */
export const NOUVEAUTES: Nouveaute[] = [
  {
    id: '2026-12-images-reseaux',
    date: '2026-12-17',
    titre: 'Vos images partent toujours dans un format accepté par le réseau',
    texte: [
      "Instagram, Threads et LinkedIn refusent certains formats d'image, dont le WebP souvent utilisé pour les visuels créés par vos agents. Ces images sont maintenant converties en JPG au moment de publier, y compris vos visuels déjà enregistrés et les publications à plusieurs images.",
      "Si une image ne peut pas être convertie (image animée, fichier abîmé…), vous en êtes prévenu avant que la publication soit validée, avec la marche à suivre.",
      "Une publication a échoué pour cette raison ? Ouvrez « Tous les livrables », filtre « Validé », dépliez la publication puis cliquez sur « Réessayer le dépôt ».",
    ],
    lien: { to: '/studio/aujourdhui/livrables', label: 'Voir tous les livrables' },
  },
  {
    id: '2026-12-stage-30-jours-missions',
    date: '2026-12-14',
    titre: 'Le stage dure 30 jours, et le travail de vos agents se compte en missions',
    texte: [
      "Le temps de travail de vos agents s'affiche désormais en missions : une mission, c'est une demande traitée par un agent. Une heure de travail vaut 20 missions. Le stage en donne 200 par mois, le temps partiel 1 500, le temps plein 3 033.",
      "Le stage gratuit dure maintenant 30 jours. Ensuite, vos agents se mettent en sommeil : vos conversations, documents et réglages restent conservés, et un contrat les réveille aussitôt. Si vous étiez déjà en stage, vos 30 jours commencent aujourd'hui.",
      "L'outil que vous pouvez relier gratuitement pendant le stage reste ouvert 7 jours à partir du moment où vous le reliez, et non plus à partir de la création de votre espace. Les visuels et vidéos sont réservés aux contrats.",
    ],
    lien: { to: '/studio/reglages/perimetre', label: 'Voir mon périmètre' },
  },
  {
    id: '2026-12-premiere-mission',
    date: '2026-12-14',
    titre: 'Une première mission prête à lancer, dès votre arrivée',
    texte: [
      "Quand vous ouvrez votre Studio pour la première fois, l'accueil n'est plus vide : une première mission vous attend, écrite à partir de vos réponses au questionnaire d'inscription, avec le nom de votre entreprise et votre activité.",
      "Elle s'adresse à l'un des agents que vous avez choisis : trois publications pour Hugo, un e-mail de prospection pour Sam, des relances de facture pour Théo… Cliquez sur « Lancer la mission » et vous avez un premier résultat en quelques minutes, sans rien avoir à relier ni à régler.",
      "Rien n'est envoyé ni publié : l'agent prépare, vous relisez. La proposition disparaît dès que vous avez confié une première demande.",
    ],
    lien: { to: '/studio', label: "Ouvrir l'accueil" },
  },
  {
    id: '2026-12-factures-pieces-jointes',
    date: '2026-12-07',
    titre: 'Vos agents lisent les factures reçues par e-mail',
    texte: [
      "Un agent relié à votre messagerie peut maintenant ouvrir les pièces jointes des e-mails reçus : factures, devis, relevés, bons de commande, en PDF, Word, Excel ou CSV. Jusqu'ici, il voyait seulement qu'un e-mail avait une pièce jointe.",
      "Demandez par exemple : « liste les factures reçues ce mois-ci avec leur montant et leur échéance ». L'agent retrouve les e-mails concernés, lit chaque facture et vous rend un tableau, que vous pouvez récupérer en Excel.",
      "Une facture scannée ou photographiée n'a pas de texte à lire : l'agent vous le signale au lieu de deviner un montant. Et si une demande est trop large pour être traitée d'un coup, il vous dit ce qu'il a déjà fait et vous propose de continuer.",
    ],
    lien: { to: '/studio/equipe', label: 'Demander à un agent' },
    demande: true,
  },
  {
    id: '2026-12-fichiers-tableur',
    date: '2026-12-07',
    titre: 'Vos agents fabriquent de vrais fichiers Excel et CSV',
    texte: [
      "Jusqu'ici, un agent vous donnait un tableau à télécharger vous-même. Il peut maintenant fabriquer le fichier Excel ou CSV, le ranger dans « Mes ressources », puis vous proposer de l'envoyer en pièce jointe d'un e-mail ou de le déposer dans votre Google Drive ou votre OneDrive.",
      "Demandez-le simplement : « fais-moi le suivi des mails de la semaine en Excel et dépose-le dans le Drive ». L'envoi et le dépôt attendent votre accord, comme d'habitude.",
      "Pour compléter un tableau qui existe déjà dans votre Drive, l'agent le lit, ajoute les lignes et dépose une nouvelle version à côté : le fichier d'origine n'est pas modifié.",
    ],
    lien: { to: '/studio/equipe', label: 'Demander un fichier à un agent' },
    demande: true,
  },
  {
    id: '2026-12-mode-autonome',
    date: '2026-12-07',
    titre: 'Mode autonome : choisissez ce que vos agents font sans vous demander',
    texte: [
      "Jusqu'ici, chaque e-mail, publication ou document attendait votre clic sur « Valider ». Vous pouvez maintenant rendre certaines actions autonomes, une par une : créer un document dans votre Drive, poser un rendez-vous sans invité, vous écrire, répondre à un e-mail, publier sur vos réseaux… Tout est éteint par défaut.",
      "Dans « Réglages et connecteurs », onglet « Autonomie », activez les actions de votre choix, pour toute l'équipe ou pour certains agents seulement, et fixez un nombre d'actions par jour. Les mailings, les e-mails avec pièce jointe et tout ce qui touche à un virement ou à un IBAN restent toujours soumis à votre accord, comme le travail des routines.",
      "Autre nouveauté : quand un agent vous a préparé un envoi dans une conversation, répondre « c'est ok, envoie » le valide, sans chercher le bouton. Chaque action faite ainsi reste visible dans « Tous les livrables » et dans le journal.",
    ],
    lien: { to: '/studio/reglages/autonomie', label: "Régler l'autonomie" },
    demande: true,
  },
  {
    id: '2026-12-export-csv',
    date: '2026-12-04',
    titre: 'Vos tableaux en fichier CSV',
    texte: [
      "Quand un agent vous répond par un tableau (liste de prospects, budget, planning…), un bouton « CSV » s'ajoute à côté de « Word », « PDF » et « Excel ». Le fichier s'ouvre directement dans Excel en français et s'importe dans la plupart des logiciels.",
      "S'il y a plusieurs tableaux, vous recevez un fichier par tableau. Pour des colonnes de codes postaux ou de numéros commençant par zéro, préférez le bouton « Excel », qui garde le zéro.",
    ],
    lien: { to: '/studio/aujourdhui/livrables', label: 'Voir mes livrables' },
    demande: true,
  },
  {
    id: '2026-12-plusieurs-agendas',
    date: '2026-12-02',
    titre: 'Plusieurs agendas pour un même compte',
    texte: [
      "Vos agents ne regardaient que l'agenda principal du compte connecté. Vous pouvez maintenant leur en ouvrir plusieurs : agendas secondaires ou partagés, jusqu'à dix.",
      "Dans « Réglages et connecteurs », sous votre agenda, cliquez sur « Choisir les agendas » : cochez ceux à consulter et indiquez celui où créer les nouveaux rendez-vous. Un rendez-vous reste soumis à votre accord avant d'être créé.",
    ],
    lien: { to: '/studio/reglages', label: 'Choisir mes agendas' },
  },
  {
    id: '2026-12-prospection-email',
    date: '2026-12-02',
    titre: "L'e-mail de contact dans les fiches de prospection de Sam",
    texte: [
      "Quand Sam recherche des prospects locaux, chaque fiche indique désormais l'e-mail de contact de l'entreprise lorsqu'il est affiché sur son site. Les adresses qui appartiennent à un tiers (prestataire du site, annuaire) sont écartées.",
      "Ces fiches décrivent des entreprises : rien n'est ajouté à vos contacts de mailing.",
    ],
    lien: { to: '/studio/equipe', label: 'Voir mon équipe' },
  },
  {
    id: '2026-11-export-excel',
    date: '2026-11-30',
    titre: 'Export Excel et une seule validation par document',
    texte: [
      "Un bouton « Excel » apparaît sous toute réponse ou tout livrable qui contient un tableau : une feuille par tableau, avec de vrais nombres pour les montants et les pourcentages.",
      "Autre changement : quand un agent corrige un document que vous n'avez pas encore validé, il en fait une nouvelle version au lieu d'un second document. Vous ne validez qu'une fois, la dernière version.",
    ],
    lien: { to: '/studio/aujourdhui/livrables', label: 'Voir mes livrables' },
  },
  {
    id: '2026-11-calendrier',
    date: '2026-11-25',
    titre: 'Un calendrier de ce que prévoit votre équipe',
    texte: [
      "L'onglet « Calendrier » d'« Aujourd'hui » montre, sur trente jours, les prochains passages de vos routines, les publications programmées et les rappels.",
      "Vous pouvez ajouter un rappel vous-même, ou demander à un agent de le noter pour vous (« rappelle-moi de relancer le devis jeudi »). Un rappel n'envoie rien à personne : il s'affiche dans votre calendrier.",
    ],
    lien: { to: '/studio/aujourdhui/calendrier', label: 'Ouvrir le calendrier' },
  },
];

/** Sans repère (premier passage), on ne présente comme nouvelles que les entrées récentes. */
export const JOURS_RECENTS = 30;

/**
 * Nouveautés pas encore vues, de la plus récente à la plus ancienne.
 * `vue` est l'identifiant de la dernière nouveauté vue : tout ce qui la précède dans la
 * liste est nouveau. Sans repère, ou si l'entrée a disparu : celles des 30 derniers jours.
 */
export function nouveautesNonLues(liste: Nouveaute[], vue: string | null | undefined, aujourdhui: Date): Nouveaute[] {
  const rang = vue ? liste.findIndex((n) => n.id === vue) : -1;
  if (rang >= 0) return liste.slice(0, rang);
  const seuil = new Date(aujourdhui.getTime() - JOURS_RECENTS * 86_400_000).toISOString().slice(0, 10);
  return liste.filter((n) => n.date >= seuil);
}

/** « 4 décembre 2026 ». */
export function dateNouveaute(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
