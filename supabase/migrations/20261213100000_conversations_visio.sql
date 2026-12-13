/*
  # Visios enregistrées et transcrites

  Une visio (séance de formation à distance ou démonstration à un prospect)
  peut être enregistrée depuis le CRM : le son de l'onglet de visio et le micro
  du conseiller ou du formateur sont captés, puis suivent le circuit des
  conversations enregistrées (segments audio, transcription, compte-rendu IA).

  - conversations.source accepte « visio » ;
  - conversations.session_id rattache l'enregistrement à une session : le
    compte-rendu est alors déposé sur la fiche de chaque participant ;
  - conversations.lien_visio garde l'adresse de la salle utilisée ;
  - contacts.lien_visio : salle de visio du contact (démonstration, rendez-vous).
*/
alter table public.conversations drop constraint if exists conversations_source_check;
alter table public.conversations add constraint conversations_source_check
  check (source in ('micro', 'import', 'visio'));

alter table public.conversations
  add column if not exists session_id uuid references public.sessions_formation(id) on delete set null,
  add column if not exists lien_visio text;
create index if not exists conversations_session_idx on public.conversations (session_id);

alter table public.contacts add column if not exists lien_visio text;

-- Même portée qu'avant, étendue aux visios de session : un conseiller voit la
-- visio d'une session à laquelle participe l'un de ses contacts.
drop policy if exists conversations_all on public.conversations;
create policy conversations_all on public.conversations
  for all to authenticated
  using (
    public.is_manager()
    or auteur_id = auth.uid()
    or exists (
      select 1 from public.contacts c
      where c.id = conversations.contact_id
        and (c.owner_id = auth.uid() or c.responsable_id = auth.uid())
    )
    or exists (
      select 1 from public.session_participants p
      join public.contacts c on c.id = p.contact_id
      where p.session_id = conversations.session_id
        and (c.owner_id = auth.uid() or c.responsable_id = auth.uid())
    )
  )
  with check (
    public.is_manager()
    or auteur_id = auth.uid()
    or exists (
      select 1 from public.contacts c
      where c.id = conversations.contact_id
        and (c.owner_id = auth.uid() or c.responsable_id = auth.uid())
    )
  );
