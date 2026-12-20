import { format, isSameDay, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { applyTemplateVars } from '@/lib/messageTemplates';

/** « le lundi 4 janvier 2027 de 09:00 à 17:00 » ; champs « AAAA-MM-JJTHH:MM » à l'heure de La Réunion. */
export function quandSession(debut: string, fin?: string): string {
  const d = parseISO(debut);
  const jour = (x: Date) => format(x, 'EEEE d MMMM yyyy', { locale: fr });
  if (!fin) return `le ${jour(d)} à ${format(d, 'HH:mm')}`;
  const f = parseISO(fin);
  return isSameDay(d, f)
    ? `le ${jour(d)} de ${format(d, 'HH:mm')} à ${format(f, 'HH:mm')}`
    : `du ${jour(d)} à ${format(d, 'HH:mm')} au ${jour(f)} à ${format(f, 'HH:mm')}`;
}

/** Message proposé pour envoyer le lien de visio d'une session ; {{prenom}} est remplacé à l'envoi. */
export function invitationVisio(s: { titre: string; debut: string; fin?: string; lien: string }): { sujet: string; corps: string } {
  return {
    sujet: `Lien de visio — ${s.titre}`,
    corps: [
      'Bonjour {{prenom}},',
      '',
      `Voici le lien pour rejoindre en visio la formation « ${s.titre} », ${quandSession(s.debut, s.fin)} (heure de La Réunion) :`,
      '',
      s.lien,
      '',
      "Connectez-vous quelques minutes avant le début, avec un micro et une caméra en état de marche.",
      '',
      'À bientôt,',
      "L'équipe Aissociate",
    ].join('\n'),
  };
}

/** Message d'un destinataire : sans prénom connu, « Bonjour , » devient « Bonjour, ». */
export const personnaliser = (corps: string, prenom?: string | null) =>
  applyTemplateVars(corps, { prenom }).replace(/ +,/g, ',');

/** Adresses saisies à la main, séparées par virgule, point-virgule ou espace. */
export function lireAdresses(saisie: string): { valides: string[]; invalides: string[] } {
  const toutes = [...new Set(saisie.split(/[\s,;]+/).map((a) => a.trim().toLowerCase()).filter(Boolean))];
  const ok = (a: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(a);
  return { valides: toutes.filter(ok), invalides: toutes.filter((a) => !ok(a)) };
}
