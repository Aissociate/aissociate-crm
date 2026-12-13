// Première ouverture de l'espace : au lieu d'un écran vide, une mission concrète, écrite à partir
// des réponses du questionnaire (supabase/functions/studio/premiere_mission.ts), lancée en un clic.
// La carte disparaît d'elle-même dès qu'une conversation existe dans l'espace.
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Avatar } from '../composants';
import { useStudio } from '../StudioApp';

export default function PremiereMission() {
  const { me } = useStudio();
  const navigate = useNavigate();
  const mission = me.premiere_mission;
  const agent = mission && me.agents.find((a) => a.id === mission.agent_id);
  if (!mission || !agent) return null;

  return (
    <section aria-label="Votre première mission" className="flex flex-col gap-4 border-[1.5px] border-[#17120E] bg-white p-6">
      <div className="flex items-center gap-3">
        <Avatar prenom={agent.prenom} couleur={agent.couleur} photo={agent.photo} taille={44} />
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.08em] text-[#B24A0C]">Votre première mission, prête à lancer</p>
          <h2 className="text-[21px] font-bold leading-tight">{mission.titre}</h2>
        </div>
      </div>
      <p className="text-[15px] text-[#615850]">
        Pour commencer, voici ce que nous vous proposons de demander à {agent.prenom}, d'après ce que vous nous avez dit de votre activité :
      </p>
      <blockquote className="border-l-[3px] border-[#B24A0C] bg-[#F7F2EC] px-4 py-3 text-[15px] leading-[1.5]">{mission.message}</blockquote>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" onClick={() => navigate(`/studio/assistants/${agent.id}`, { state: { message: mission.message } })}
          className="inline-flex min-h-[48px] items-center gap-2 bg-[#17120E] px-5 text-base font-semibold text-white hover:bg-[#B24A0C]">
          Lancer la mission <ArrowRight className="h-5 w-5" aria-hidden />
        </button>
        <span className="text-[13.5px] text-[#615850]">Résultat en quelques minutes. Rien n'est envoyé ni publié : {agent.prenom} prépare, vous relisez.</span>
      </div>
    </section>
  );
}
