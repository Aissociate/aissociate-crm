import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, Check, UserX, Video } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Badge, Button, Card } from '@/components/ui';
import { libelleCreneau } from '@/lib/demoRdv';

/**
 * Démos en visio réservées sur le site (table `demo_rdv`, fonction `demo-rdv`).
 *   - DemosContact : sur la fiche, les démos du contact et, une fois l'heure
 *     passée, « Venu » / « Absent » (l'absence peut relancer le prospect) ;
 *   - DemosTableauDeBord : taux de présence sur 30 jours et démos à qualifier.
 */

export type DemoRdv = {
  id: string; contact_id: string | null; nom: string; societe: string | null; debut: string;
  statut: 'confirme' | 'annule' | 'honore' | 'absent';
  presence_confirmee_at: string | null; relance_absent_at?: string | null;
};

const COLONNES = 'id, contact_id, nom, societe, debut, statut, presence_confirmee_at';
const passee = (d: DemoRdv) => new Date(d.debut).getTime() < Date.now();

/** Libellé et teinte de l'état d'une démo. */
export function etatDemo(d: DemoRdv): { libelle: string; tone: 'neutral' | 'brand' | 'success' | 'danger' | 'warning' } {
  if (d.statut === 'honore') return { libelle: 'Venu', tone: 'success' };
  if (d.statut === 'absent') return { libelle: 'Absent', tone: 'danger' };
  if (d.statut === 'annule') return { libelle: 'Annulée', tone: 'neutral' };
  if (passee(d)) return { libelle: 'À qualifier', tone: 'warning' };
  return d.presence_confirmee_at ? { libelle: 'Présence confirmée', tone: 'success' } : { libelle: 'Réservée', tone: 'brand' };
}

/** Taux de présence : venus / (venus + absents). Null tant qu'aucune démo n'est qualifiée. */
export function tauxPresence(demos: Pick<DemoRdv, 'statut'>[]): number | null {
  const venus = demos.filter((d) => d.statut === 'honore').length;
  const absents = demos.filter((d) => d.statut === 'absent').length;
  return venus + absents ? Math.round((venus / (venus + absents)) * 100) : null;
}

async function qualifier(id: string, issue: 'honore' | 'absent', relancer: boolean): Promise<{ relance?: boolean }> {
  const { data, error } = await supabase.functions.invoke('demo-rdv', { body: { action: 'issue', id, issue, relancer } });
  if (error) throw new Error('Enregistrement impossible.');
  if (data?.erreur || data?.error) throw new Error(String(data.erreur ?? data.error));
  return data;
}

export function DemosContact({ contactId, onChange }: { contactId: string; onChange?: () => void }) {
  const [demos, setDemos] = useState<DemoRdv[]>([]);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [info, setInfo] = useState('');

  const charger = useCallback(async () => {
    // Table absente (migration pas encore appliquée) : la section reste masquée.
    const { data } = await supabase.from('demo_rdv' as never).select(COLONNES).eq('contact_id', contactId).order('debut', { ascending: false }).limit(10);
    setDemos((data ?? []) as unknown as DemoRdv[]);
  }, [contactId]);
  useEffect(() => { void charger(); }, [charger]);

  const noter = async (d: DemoRdv, issue: 'honore' | 'absent') => {
    const relancer = issue === 'absent'
      && confirm('Envoyer au prospect l\'e-mail « Nous nous sommes manqués », avec un lien pour reprendre un créneau ?');
    setOccupe(d.id); setInfo('');
    try {
      const r = await qualifier(d.id, issue, relancer);
      setInfo(issue === 'honore' ? 'Démo notée « venu ».' : r.relance ? 'Absence notée, e-mail de relance envoyé.' : 'Absence notée.');
      await charger(); onChange?.();
    } catch (e) { alert(e instanceof Error ? e.message : 'Enregistrement impossible.'); }
    finally { setOccupe(null); }
  };

  if (!demos.length) return null;
  return (
    <div className="mt-3 space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">Démos réservées sur le site</p>
      {demos.map((d) => {
        const etat = etatDemo(d);
        const aQualifier = passee(d) && d.statut !== 'annule';
        return (
          <div key={d.id} className="flex flex-wrap items-center gap-2 border border-line px-3 py-2 text-sm">
            <CalendarCheck className="h-4 w-4 shrink-0 text-muted" />
            <span className="min-w-0 flex-1 text-fg first-letter:uppercase">{libelleCreneau(d.debut)}</span>
            <Badge tone={etat.tone}>{etat.libelle}</Badge>
            {aQualifier && (
              <>
                <Button variant={d.statut === 'honore' ? 'primary' : 'secondary'} disabled={occupe === d.id} onClick={() => void noter(d, 'honore')}><Check className="h-4 w-4" /> Venu</Button>
                <Button variant={d.statut === 'absent' ? 'primary' : 'secondary'} disabled={occupe === d.id} onClick={() => void noter(d, 'absent')}><UserX className="h-4 w-4" /> Absent</Button>
              </>
            )}
          </div>
        );
      })}
      {info && <p className="text-xs text-muted" role="status">{info}</p>}
    </div>
  );
}

export function DemosTableauDeBord() {
  const [demos, setDemos] = useState<DemoRdv[] | null>(null);
  useEffect(() => {
    const depuis = new Date(Date.now() - 30 * 86400_000).toISOString();
    void supabase.from('demo_rdv' as never).select(COLONNES).gte('debut', depuis).order('debut', { ascending: true }).limit(500)
      .then(({ data }) => setDemos((data ?? []) as unknown as DemoRdv[]));
  }, []);

  // Rien tant qu'aucune démo n'a été réservée (ou que la table n'existe pas encore).
  if (!demos?.length) return null;
  const aVenir = demos.filter((d) => d.statut === 'confirme' && !passee(d));
  const aQualifier = demos.filter((d) => d.statut === 'confirme' && passee(d));
  const taux = tauxPresence(demos);
  const ligne = 'flex items-baseline justify-between gap-2 py-1';

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold text-fg"><Video className="h-5 w-5 text-brand-600" /> Démos en visio</h3>
        <Badge tone={taux == null ? 'neutral' : taux >= 70 ? 'success' : 'danger'}>{taux == null ? 'Présence : —' : `Présence : ${taux} %`}</Badge>
      </div>
      <div className="divide-y divide-line">
        <div className={ligne}><span className="text-sm text-muted">À venir</span><span className="text-lg font-bold text-fg">{aVenir.length}</span></div>
        <div className={ligne}><span className="text-sm text-muted">Venus (30 j)</span><span className="text-lg font-bold text-fg">{demos.filter((d) => d.statut === 'honore').length}</span></div>
        <div className={ligne}><span className="text-sm text-muted">Absents (30 j)</span><span className="text-lg font-bold text-fg">{demos.filter((d) => d.statut === 'absent').length}</span></div>
        <div className={ligne}><span className="text-sm text-muted">Annulées (30 j)</span><span className="text-lg font-bold text-fg">{demos.filter((d) => d.statut === 'annule').length}</span></div>
      </div>
      {aQualifier.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted">À qualifier : venu ou absent ?</p>
          <ul className="space-y-1">
            {aQualifier.slice(0, 5).map((d) => (
              <li key={d.id} className="text-sm">
                {d.contact_id
                  ? <Link to={`/contacts?id=${d.contact_id}`} className="text-brand-600 hover:underline">{d.nom}{d.societe ? ` (${d.societe})` : ''}</Link>
                  : <span>{d.nom}</span>}
                <span className="text-muted"> — {libelleCreneau(d.debut)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
