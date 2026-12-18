import { Quote, Star } from 'lucide-react';
import { AVIS_APPRENANTS, NOTE_APPRENANTS, NOTE_TEXTE, type CleAvis } from '../data/avisApprenants';

/** « ★ 4,8 / 5 · note moyenne de nos apprenants en fin de formation » */
export function NoteApprenants({ className = '' }: { className?: string }) {
  return (
    <p className={`flex flex-wrap items-center gap-x-2 text-sm ${className}`}>
      <Star className="h-4 w-4 shrink-0 fill-orange-500 text-orange-500" aria-hidden="true" />
      <strong className="font-semibold">{NOTE_TEXTE} / {NOTE_APPRENANTS.sur}</strong>
      <span>note moyenne de nos apprenants {NOTE_APPRENANTS.moment}</span>
    </p>
  );
}

export function CitationApprenant({ avis, className = '' }: { avis: CleAvis; className?: string }) {
  return (
    <figure className={`flex flex-col border-l-4 border-orange-500 bg-[#F2ECE4] p-6 ${className}`}>
      <Quote className="mb-3 h-5 w-5 text-orange-600" aria-hidden="true" />
      <blockquote className="flex-1 text-lg leading-relaxed text-neutral-950">« {AVIS_APPRENANTS[avis]} »</blockquote>
      <figcaption className="mt-4 text-sm text-neutral-600">Un apprenant Aissociate, {NOTE_APPRENANTS.moment}</figcaption>
    </figure>
  );
}
