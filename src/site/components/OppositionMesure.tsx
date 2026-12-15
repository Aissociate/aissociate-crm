import { useState } from 'react';
import { mesureRefusee, refuserMesure } from '@/lib/track';

/** Opposition à la mesure d'audience maison (cf. lib/track.ts), condition de sa dispense de consentement. */
export default function OppositionMesure() {
  const [refusee, setRefusee] = useState(mesureRefusee);

  const basculer = () => {
    refuserMesure(!refusee);
    setRefusee(!refusee);
  };

  return (
    <div className="mb-6">
      <button type="button" onClick={basculer} className="bg-neutral-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-neutral-700">
        {refusee ? 'Réactiver la mesure d\'audience' : 'M\'opposer à la mesure d\'audience'}
      </button>
      <p role="status" className="mt-2 text-sm text-neutral-600">
        {refusee ? 'Mesure désactivée : vos visites ne sont plus comptées et l\'identifiant a été effacé.' : 'Mesure active.'}
      </p>
    </div>
  );
}
