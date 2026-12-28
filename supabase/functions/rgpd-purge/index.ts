// Edge Function — purge / archivage RGPD hebdomadaire (cron dimanche 02:00 UTC).
// Délais configurables dans parametres (cle='rgpd') :
//   mois_candidats   (déf. 24) : candidats « refuse » non modifiés depuis N mois
//                    → suppression des CV / documents (storage) puis des lignes.
//   mois_audio       (déf. 12) : conversations mobiles plus anciennes que N mois
//                    → suppression des segments audio (bucket conversations),
//                    la transcription et le compte-rendu sont conservés.
//   mois_page_views  (déf. 24) : lignes analytics plus anciennes que N mois.
// Fichiers confiés à l'assistant IA : dépôts supprimés au bout de 30 jours (ceux qui ont
// été rangés vivent dans leur propre bucket).
// Audits blancs de clients : fichiers et textes des pièces supprimés à la date fixée à la
// validation (audits_blancs.purge_le) ; avis et historique conservés, sans les citations.
// Journalise chaque exécution dans job_runs.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.47.10";
import { enTetesCors, reponseJson } from "../_shared/http.ts";

const corsHeaders = enTetesCors("POST, GET, OPTIONS");
const json = reponseJson(corsHeaders);

async function logRun(sb: SupabaseClient, startedAt: string, ok: boolean, message: string, detail?: unknown) {
  try {
    await sb.from("job_runs").insert({
      fonction: "rgpd-purge", started_at: startedAt, finished_at: new Date().toISOString(),
      ok, message, detail: detail ?? null,
    });
  } catch { /* jamais bloquant */ }
}

const moisAvant = (mois: number) => new Date(Date.now() - mois * 30.44 * 86400_000).toISOString();

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  const startedAt = new Date().toISOString();
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    const { data: cfgRow } = await sb.from("parametres").select("valeur").eq("cle", "rgpd").maybeSingle();
    const cfg = (cfgRow?.valeur ?? {}) as Record<string, number>;
    const moisCandidats = Number(cfg.mois_candidats) || 24;
    const moisAudio = Number(cfg.mois_audio) || 12;
    const moisPageViews = Number(cfg.mois_page_views) || 24;

    // 1) Candidats refusés depuis plus de N mois : documents storage + lignes.
    const { data: candidats } = await sb.from("candidats")
      .select("id, cv_url, document_identite")
      .eq("statut", "refuse").lt("updated_at", moisAvant(moisCandidats));
    let candidatsPurges = 0;
    for (const c of candidats ?? []) {
      const { data: docs } = await sb.from("candidat_documents").select("fichier_url").eq("candidat_id", c.id);
      const fichiers = [
        ...((docs ?? []).map((d) => d.fichier_url)),
        c.cv_url, c.document_identite,
      ].filter((f): f is string => Boolean(f) && !/^https?:\/\//i.test(String(f)));
      if (fichiers.length) {
        // CV dans le bucket 'cv', autres documents dans 'recrutement'/'coffre' :
        // on tente les buckets connus (remove ignore les chemins inexistants).
        await sb.storage.from("cv").remove(fichiers);
        await sb.storage.from("recrutement").remove(fichiers);
        await sb.storage.from("coffre").remove(fichiers);
      }
      await sb.from("candidat_documents").delete().eq("candidat_id", c.id);
      const { error } = await sb.from("candidats").delete().eq("id", c.id);
      if (!error) candidatsPurges++;
    }

    // 2) Audio des conversations mobiles anciennes : on efface les segments du
    //    bucket, on garde transcription + compte-rendu (traçabilité métier).
    const { data: convs } = await sb.from("conversations")
      .select("id, segments").lt("created_at", moisAvant(moisAudio))
      .not("segments", "is", null);
    let audiosPurges = 0;
    for (const conv of convs ?? []) {
      const segments = (Array.isArray(conv.segments) ? conv.segments : []) as { path?: string }[];
      const paths = segments.map((s) => s.path).filter((p): p is string => Boolean(p));
      if (!paths.length) continue;
      const { error } = await sb.storage.from("conversations").remove(paths);
      if (!error) {
        await sb.from("conversations").update({ segments: [] }).eq("id", conv.id);
        audiosPurges++;
      }
    }

    // 3) Analytics : page_views au-delà du délai.
    const { count: pageViews } = await sb.from("page_views")
      .delete({ count: "exact" }).lt("created_at", moisAvant(moisPageViews));

    // 4) Pièces des audits blancs de clients, à l'échéance fixée à la validation.
    let auditsPurges = 0;
    const { data: audits } = await sb.from("audits_blancs").select("id")
      .eq("etat", "valide").lte("purge_le", new Date().toISOString().slice(0, 10)).is("purge_faite_le", null);
    for (const a of audits ?? []) {
      const { data: pieces, error: eLecture } = await sb.from("audit_preuves").select("chemin").eq("audit_id", a.id);
      if (eLecture) throw new Error(`Audit ${a.id} : ${eLecture.message}`);
      const chemins = (pieces ?? []).map((p) => p.chemin);
      // Les lignes ne partent qu'après les fichiers : en cas d'échec, la purge suivante reprend.
      if (chemins.length) {
        const { error: eFichiers } = await sb.storage.from("audits").remove(chemins);
        if (eFichiers) throw new Error(`Audit ${a.id} : ${eFichiers.message}`);
      }
      const { error: ePieces } = await sb.from("audit_preuves").delete().eq("audit_id", a.id);
      if (ePieces) throw new Error(`Audit ${a.id} : ${ePieces.message}`);
      const { error: eAvis } = await sb.from("audit_evaluations").update({ citations: [], declaration: null }).eq("audit_id", a.id);
      if (eAvis) throw new Error(`Audit ${a.id} : ${eAvis.message}`);
      const { error: eFin } = await sb.from("audits_blancs").update({ purge_faite_le: new Date().toISOString() }).eq("id", a.id);
      if (!eFin) auditsPurges++;
    }

    // Dépôts de l'assistant IA : le fichier d'abord, la ligne ensuite.
    let depotsPurges = 0;
    const { data: depots } = await sb.from("ai_fichiers").select("id, chemin")
      .lt("created_at", new Date(Date.now() - 30 * 86400_000).toISOString()).limit(500);
    if (depots?.length) {
      const { error: eFichiers } = await sb.storage.from("assistant").remove(depots.map((d) => String(d.chemin)));
      if (eFichiers) throw new Error(`Dépôts de l'assistant : ${eFichiers.message}`);
      const { error: eLignes } = await sb.from("ai_fichiers").delete().in("id", depots.map((d) => d.id));
      if (eLignes) throw new Error(`Dépôts de l'assistant : ${eLignes.message}`);
      depotsPurges = depots.length;
    }

    const message = `${candidatsPurges} candidat(s), ${audiosPurges} audio(s), ${pageViews ?? 0} page_view(s), ${auditsPurges} audit(s), ${depotsPurges} dépôt(s) de l'assistant purgés`;
    await logRun(sb, startedAt, true, message, {
      candidats: candidatsPurges, audios: audiosPurges, page_views: pageViews ?? 0, audits: auditsPurges, depots: depotsPurges,
      delais: { moisCandidats, moisAudio, moisPageViews },
    });
    return json({ ok: true, candidats: candidatsPurges, audios: audiosPurges, page_views: pageViews ?? 0 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logRun(sb, startedAt, false, message);
    return json({ error: message }, 500);
  }
});
