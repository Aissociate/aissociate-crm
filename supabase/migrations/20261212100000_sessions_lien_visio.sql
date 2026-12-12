/*
  # Visioformation : lien de la salle (Jitsi Meet) sur la session

  Le lien est généré par le CRM (calendrier ou assistant) pour les sessions à
  distance ou mixtes, puis repris dans la convocation, le livret d'accueil et
  l'espace client du stagiaire. Champ libre : un autre outil de visio peut y
  être collé à la place.
*/
alter table public.sessions_formation add column if not exists lien_visio text;
