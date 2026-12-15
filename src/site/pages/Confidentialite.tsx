// @ts-nocheck
import LegalLayout, { H2, P, UL } from '../components/LegalLayout';
import OppositionMesure from '../components/OppositionMesure';
import { ouvrirGestionCookies } from '@/lib/consentement';

export default function Confidentialite() {
  return (
    <LegalLayout
      title="Politique de confidentialité"
      description="Politique de confidentialité et protection des données (RGPD) d'Aissociate : données collectées, finalités, durée de conservation et exercice de vos droits."
      path="/confidentialite"
      updated="15/12/2026"
    >
      <H2>Responsable du traitement</H2>
      <P>Le responsable du traitement des données est Aissociate (SARL), 36 chemin de l'État Major, 97417 Saint-Denis. Contact : contact@aissociate.re.</P>

      <H2>Données collectées</H2>
      <P>Nous collectons les données que vous nous transmettez volontairement via nos formulaires de contact et de demande de devis :</P>
      <UL>
        <li>Identité : nom, prénom</li>
        <li>Coordonnées : adresse e-mail, numéro de téléphone, entreprise</li>
        <li>Contenu de votre demande (message, besoin de formation)</li>
      </UL>

      <H2>Finalités et base légale</H2>
      <UL>
        <li>Répondre à vos demandes d'information et établir des devis — base légale : mesures précontractuelles / consentement</li>
        <li>Gérer la relation commerciale et le suivi des inscriptions — base légale : exécution du contrat</li>
        <li>Respecter nos obligations en tant qu'organisme de formation (Qualiopi) — base légale : obligation légale</li>
      </UL>

      <H2>Destinataires</H2>
      <P>Les données que vous nous transmettez sont destinées exclusivement aux équipes d'Aissociate et sont gérées dans notre outil interne (CRM). Elles ne sont ni vendues ni cédées à des tiers à des fins commerciales. Les données de navigation envoyées à Meta avec votre accord sont décrites dans la section « Cookies et traceurs ».</P>

      <H2>Durée de conservation</H2>
      <P>Les données des prospects sont conservées 3 ans à compter du dernier contact. Les données liées à une formation sont conservées conformément à nos obligations légales et Qualiopi.</P>

      <H2>Vos droits</H2>
      <P>Conformément au RGPD, vous disposez d'un droit d'accès, de rectification, d'effacement, de limitation, d'opposition et de portabilité de vos données. Pour les exercer, écrivez à contact@aissociate.re. Vous pouvez également introduire une réclamation auprès de la CNIL (www.cnil.fr).</P>

      <div id="cookies" className="scroll-mt-24">
        <H2>Cookies et traceurs</H2>
        <P><strong>Publicité : pixel Meta, uniquement avec votre accord.</strong> Si vous cliquez sur « Accepter », les pages publiques du site chargent le pixel de Meta Platforms Ireland Limited (Facebook, Instagram). Tant que vous n'avez pas accepté, ou si vous refusez, rien n'est chargé et aucune donnée n'est envoyée à Meta.</P>
        <UL>
          <li>Finalité : mesurer l'efficacité de nos publicités sur Facebook et Instagram, et les adresser aux personnes susceptibles d'être intéressées</li>
          <li>Données transmises : pages du site consultées, page de provenance, adresse IP, informations sur votre navigateur et identifiants contenus dans les cookies ci-dessous. Le contenu de nos formulaires n'est pas transmis par ce pixel</li>
          <li>Cookies déposés : « _fbp » et, si vous arrivez d'une publicité Meta, « _fbc », conservés 90 jours. Le pixel garde aussi votre page de provenance dans le stockage de votre navigateur (« lastExternalReferrer »)</li>
          <li>Base légale : votre consentement</li>
          <li>Meta peut traiter ces données hors de l'Union européenne, notamment aux États-Unis, selon sa <a href="https://www.facebook.com/privacy/policy/" target="_blank" rel="noopener noreferrer" className="text-orange-600 underline underline-offset-2">politique de confidentialité</a></li>
        </UL>
        <P><strong>Votre choix.</strong> Votre accord ou votre refus est gardé 6 mois dans votre navigateur, puis la question vous est reposée. Vous pouvez changer d'avis à tout moment ici ou par le lien « Gérer les cookies » en bas de page : en cas de retrait, la page se recharge sans le pixel et tout ce qu'il a déposé est supprimé.</P>
        <button type="button" onClick={() => ouvrirGestionCookies()} className="mb-6 bg-neutral-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-neutral-700">Gérer les cookies</button>
        <P><strong>Mesure d'audience interne.</strong> Nous comptons les pages vues, ainsi que les clics sur le téléphone, WhatsApp et notre assistant Sam, à l'aide d'un identifiant aléatoire enregistré dans votre navigateur. Cette mesure sert à nos statistiques de fréquentation et n'est ni partagée, ni recoupée avec les données que vous nous transmettez. L'identifiant est renouvelé au bout de 13 mois au plus et les statistiques sont effacées après 24 mois. Cette mesure ne demande pas votre accord, mais vous pouvez vous y opposer ici, pour ce navigateur :</P>
        <OppositionMesure />
        <P><strong>Fonctionnement du site.</strong> Votre navigateur garde aussi les informations nécessaires aux services que vous utilisez : session de connexion, conversation avec Sam, brouillons de questionnaires, préférences d'affichage.</P>
      </div>
    </LegalLayout>
  );
}
