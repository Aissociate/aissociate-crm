import { useState, useEffect, useCallback, useRef, type MouseEvent } from 'react';
import {
  startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval,
  addMonths, addWeeks, addDays, isSameMonth, isSameDay, format, parseISO,
  startOfDay, endOfDay, isWithinInterval, differenceInCalendarDays,
} from 'date-fns';
import { fr } from 'date-fns/locale';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ChevronLeft, ChevronRight, Plus, Trash2, Users, MapPin, Clock, CalendarDays, User, CircleHelp,
  Phone, Mail, CalendarClock, CalendarOff, ListTodo, Check, Video, Copy, ExternalLink, RefreshCw, FolderOpen,
  CircleDashed, Circle, CircleCheck, CircleX,
} from 'lucide-react';
import { useCollection } from '@/hooks/useCollection';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { PageHeader, Button, Modal, Field, Spinner } from '@/components/ui';
import { MODALITES } from '@/lib/constants';
import { fullName } from '@/lib/utils';
import { genererLienVisio, lienVisioValide, modaliteAvecVisio } from '@/lib/visio';
import EvenementAgenda, { type DefautEvenement } from '@/components/EvenementAgenda';
import GrilleJour, { type Colonne } from '@/components/GrilleJour';
import AQualifier from '@/components/AQualifier';
import PlacerAction from '@/components/PlacerAction';
import MenuStatut, { type OptionMenu } from '@/components/MenuStatut';
import {
  FAMILLES, MOTIFS, STATUTS, TYPE_LABELS, aujourdhuiReunion, chargeDe, choixStatuts, deReunion, enReunion, estACaser,
  estDemoSite, jourFerie, jourPlus, libelleStatut, versChamp, vraiConflit, type ActionACaser,
} from '@/lib/agenda';
import EnvoiVisioMail from '@/components/EnvoiVisioMail';
import EnregistrementVisio from '@/components/EnregistrementVisio';
import ConversationsContact from '@/components/ConversationsContact';
import type {
  SessionFormation, SessionParticipant, ParticipantStatut, Formation, Contact, Formateur, ContactAction, Dossier,
  AgendaEvenement, AgendaLigne, AgendaMotif, AgendaStatut, AgendaType, Profile,
} from '@/lib/database.types';

const COULEURS = ['#ea6a1e', '#10b981', '#6366f1', '#ef4444', '#0ea5e9', '#a855f7', '#7a6f64'];
const PART_STATUTS: { v: ParticipantStatut; label: string }[] = [
  { v: 'inscrit', label: 'Inscrit' }, { v: 'present', label: 'Présent' },
  { v: 'absent', label: 'Absent' }, { v: 'annule', label: 'Annulé' },
];
const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

type Vue = 'mois' | 'semaine' | 'jour';
const VUES: { v: Vue; label: string }[] = [
  { v: 'mois', label: 'Mois' }, { v: 'semaine', label: 'Semaine' }, { v: 'jour', label: 'Jour' },
];
const CLE_VUE = 'calendrier:vue';
const CLE_ACTIONS = 'calendrier:actions';
const CLE_EQUIPE = 'calendrier:equipe';

/** Rendez-vous et relances des fiches contacts affichés à côté des sessions. */
type ActionCal = Pick<ContactAction, 'id' | 'contact_id' | 'date_action' | 'heure_action' | 'type' | 'description' | 'faite'>
  & { contacts: { nom: string; prenom: string | null } | null };
const ICONE_ACTION: Record<string, typeof Phone> = { appel: Phone, email: Mail, rdv: CalendarClock };
const ICONE_STATUT: Record<AgendaStatut, typeof Phone> = {
  envisage: CircleDashed, valide: Circle, realise: CircleCheck, non_realise: CircleX,
};
/** Les actions des fiches contacts n'ont que deux états. */
const STATUTS_ACTION: OptionMenu[] = [{ v: 'a_faire', label: 'À faire' }, { v: 'fait', label: 'Fait' }];

/** « Ajouter » demande d'abord le type ; les sessions sont réservées aux responsables (même règle qu'en base). */
const choixAjout = (isManager: boolean): OptionMenu[] => [
  ...(isManager ? [{ v: 'session', label: 'Session de formation' }] : []),
  ...FAMILLES.map((f) => ({ v: f.label, label: f.label, suite: { titre: f.label, options: f.types } })),
];

/** Objet du calendrier dont on change le statut. */
type Cible = { genre: 'session'; o: SessionFormation } | { genre: 'evenement'; o: AgendaLigne } | { genre: 'action'; o: ActionCal };
const heureAction = (a: ActionCal) => (a.heure_action ? a.heure_action.slice(0, 5) : '');
const vueInitiale = (): Vue => {
  try { const v = localStorage.getItem(CLE_VUE); return v === 'semaine' || v === 'mois' ? v : 'jour'; } catch { return 'jour'; }
};

type Form = {
  id?: string; titre: string; formation_id: string | null; formateur_id: string | null;
  debut: string; fin: string; lieu: string; modalite: string; formateur: string;
  couleur: string; notes: string; lien_visio: string;
  statut: AgendaStatut; motif: AgendaMotif | '';
};
const emptyForm = (day?: Date, heure = '09:00'): Form => ({
  titre: '', formation_id: null, formateur_id: null,
  debut: day ? `${format(day, 'yyyy-MM-dd')}T${heure}` : '',
  fin: day ? `${format(day, 'yyyy-MM-dd')}T${heure < '17:00' ? '17:00' : '20:00'}` : '',
  lieu: '', modalite: 'presentiel', formateur: '', couleur: COULEURS[0], notes: '', lien_visio: '',
  statut: 'valide', motif: '',
});

export default function Calendrier() {
  const { session, isManager } = useAuth();
  const [searchParams] = useSearchParams();
  // Ouverture sur le mois d'une session via ?date=YYYY-MM-DD (lien depuis la fiche contact).
  const navigate = useNavigate();
  const [vue, setVueEtat] = useState<Vue>(() => (searchParams.get('date') ? 'mois' : vueInitiale()));
  // Rendez-vous et relances des contacts : affichés par défaut, masquables.
  const [voirActions, setVoirActionsEtat] = useState(() => {
    try { return localStorage.getItem(CLE_ACTIONS) !== '0'; } catch { return true; }
  });
  const setVoirActions = (v: boolean) => {
    setVoirActionsEtat(v);
    try { localStorage.setItem(CLE_ACTIONS, v ? '1' : '0'); } catch { /* stockage indisponible */ }
  };
  const setVue = (v: Vue) => { setVueEtat(v); try { localStorage.setItem(CLE_VUE, v); } catch { /* stockage indisponible */ } };
  const [month, setMonth] = useState<Date>(() => {
    const d = searchParams.get('date');
    const parsed = d ? parseISO(d) : null;
    return parsed && !isNaN(parsed.getTime()) ? parsed : new Date();
  });
  const { data: sessions, loading, refresh, setData: setSessions } = useCollection<SessionFormation>('sessions_formation', {
    orderBy: { column: 'date_debut' },
  });
  const formations = useCollection<Formation>('formations');
  const contacts = useCollection<Contact>('contacts');
  const formateurs = useCollection<Formateur>('formateurs', { orderBy: { column: 'nom' } });
  // Dossiers : chaque participant est rattaché au sien (une session en réunit plusieurs).
  const dossiers = useCollection<Dossier>('dossiers');

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Form>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [participants, setParticipants] = useState<SessionParticipant[]>([]);
  const [part, setPart] = useState({ contact_id: '', nom: '', prenom: '', email: '', statut: 'inscrit' as ParticipantStatut });

  const set = (k: keyof Form, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  // Visioformation : la salle Jitsi existe dès que son lien est ouvert, il suffit donc de le générer.
  const [lienCopie, setLienCopie] = useState(false);
  const [versionVisios, setVersionVisios] = useState(0);
  const lienVisio = lienVisioValide(form.lien_visio);
  const genererVisio = () => set('lien_visio', genererLienVisio(form.titre));
  /** Passer en distanciel ou mixte prépare le lien, sans écraser celui déjà saisi. */
  const changerModalite = (modalite: string) => setForm((f) => ({
    ...f, modalite,
    lien_visio: !f.lien_visio.trim() && modaliteAvecVisio(modalite) ? genererLienVisio(f.titre) : f.lien_visio,
  }));
  const copierVisio = async () => {
    if (!lienVisio) return;
    try { await navigator.clipboard.writeText(lienVisio); setLienCopie(true); setTimeout(() => setLienCopie(false), 1500); }
    catch { alert(lienVisio); }
  };
  const [mailVisio, setMailVisio] = useState(false);
  /** Le mail annonce le lien et l'horaire : ils doivent être ceux enregistrés, pas une saisie en cours. */
  const envoyerVisio = () => {
    const s = sessions.find((x) => x.id === form.id);
    if (!s || (s.lien_visio ?? '') !== form.lien_visio.trim() || s.titre !== form.titre
      || versChamp(s.date_debut) !== form.debut || versChamp(s.date_fin) !== form.fin) {
      alert("Enregistrez d'abord la session : le mail reprend son titre, ses horaires et son lien.");
      return;
    }
    setMailVisio(true);
  };

  // `month` sert de date de référence pour les trois vues.
  const days = vue === 'mois'
    ? eachDayOfInterval({
      start: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }),
      end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
    })
    : vue === 'semaine'
      ? eachDayOfInterval({ start: startOfWeek(month, { weekStartsOn: 1 }), end: endOfWeek(month, { weekStartsOn: 1 }) })
      : [month];
  const decaler = (sens: 1 | -1) => setMonth((m) => (
    vue === 'mois' ? addMonths(m, sens) : vue === 'semaine' ? addWeeks(m, sens) : addDays(m, sens)));
  const titrePeriode = vue === 'mois'
    ? format(month, 'MMMM yyyy', { locale: fr })
    : vue === 'semaine'
      ? `${format(days[0], 'd MMM', { locale: fr })} – ${format(days[6], 'd MMM yyyy', { locale: fr })}`
      : format(month, 'EEEE d MMMM yyyy', { locale: fr });
  const ouvrirJour = (day: Date) => { setMonth(day); setVue('jour'); };

  // Actions des fiches contacts sur la période affichée : tout ce qui reste à
  // faire (appels, relances…) et les rendez-vous, même faits. Les centaines
  // d'appels et d'e-mails déjà faits n'y sont pas : ils noieraient le planning.
  const [actions, setActions] = useState<ActionCal[]>([]);
  const debutPeriode = format(days[0], 'yyyy-MM-dd');
  const finPeriode = format(days[days.length - 1], 'yyyy-MM-dd');
  const chargerActions = useCallback(async () => {
    const { data } = await supabase.from('contact_actions')
      .select('id, contact_id, date_action, heure_action, type, description, faite, contacts(nom, prenom)')
      .gte('date_action', debutPeriode).lte('date_action', finPeriode)
      .or('faite.eq.false,type.eq.rdv')
      .order('heure_action', { ascending: true, nullsFirst: false })
      .limit(1000);
    setActions((data ?? []) as unknown as ActionCal[]);
  }, [debutPeriode, finPeriode]);
  useEffect(() => { if (voirActions) void chargerActions(); }, [voirActions, chargerActions]);
  const actionsOfDay = (day: Date) => (voirActions ? actions.filter((a) => a.date_action === format(day, 'yyyy-MM-dd')) : []);
  const ouvrirContact = (a: ActionCal) => navigate(`/contacts?id=${a.contact_id}`);
  const marquerFaite = async (a: ActionCal, faite = true) => {
    setActions((prev) => prev.map((x) => (x.id === a.id ? { ...x, faite } : x)));
    const { data, error } = await supabase.from('contact_actions').update({ faite }).eq('id', a.id).select('id');
    if (error || !data?.length) alert(`Statut non enregistré : ${error?.message ?? 'ce contact ne vous est pas attribué.'}`);
    rafraichir();
  };

  // Rendez-vous, réunions et absences. `null` : migration de l'agenda pas encore appliquée.
  const profils = useCollection<Profile>('profiles', { orderBy: { column: 'nom' } });
  // `lignes` réunit tout (grille du jour) ; mois et semaine ont déjà sessions et actions par ailleurs.
  const [lignes, setLignes] = useState<AgendaLigne[] | null>([]);
  const evenements = lignes && lignes.filter((x) => x.source === 'evenement');
  const demande = useRef(0);
  const [evt, setEvt] = useState<{ initial: AgendaEvenement | null; jour: string; reporter?: boolean; defaut?: DefautEvenement } | null>(null);
  const chargerEvenements = useCallback(async () => {
    const n = ++demande.current;
    const { data, error } = await supabase.rpc('agenda_periode', {
      p_debut: deReunion(`${debutPeriode}T00:00`), p_fin: deReunion(`${jourPlus(finPeriode, 1)}T00:00`),
    });
    // Jours feuilletés vite : seule la dernière demande compte.
    if (n === demande.current) setLignes(error ? null : data ?? []);
  }, [debutPeriode, finPeriode]);
  useEffect(() => { void chargerEvenements(); }, [chargerEvenements]);

  // Appels et tâches sans heure convenue, jusqu'au jour affiché ; les retards ne sont rappelés qu'aujourd'hui.
  const [equipe, setEquipeEtat] = useState(() => { try { return localStorage.getItem(CLE_EQUIPE) === '1'; } catch { return false; } });
  const setEquipe = (v: boolean) => { setEquipeEtat(v); try { localStorage.setItem(CLE_EQUIPE, v ? '1' : '0'); } catch { /* stockage indisponible */ } };
  const moi = session?.user.id ?? '';
  const [tousACaser, setTousACaser] = useState<ActionACaser[]>([]);
  const chargerACaser = useCallback(async () => {
    const auj = aujourdhuiReunion();
    let q = supabase.from('contact_actions')
      .select('id, contact_id, date_action, heure_action, type, description, auteur_id, assigne_a, duree_min, heure_ferme, contacts(nom, prenom, telephone, responsable_id, owner_id)')
      .eq('faite', false);
    q = debutPeriode === auj ? q.lte('date_action', auj) : q.eq('date_action', debutPeriode);
    const { data } = await q.order('date_action', { ascending: false }).limit(1000);
    setTousACaser(((data ?? []) as unknown as ActionACaser[]).filter(estACaser));
  }, [debutPeriode]);
  useEffect(() => { if (vue === 'jour') void chargerACaser(); }, [vue, chargerACaser]);
  const aCaser = tousACaser.filter((a) => equipe || chargeDe(a) === moi);

  // Ce dont l'heure est passée sans issue connue, et que l'utilisateur peut qualifier.
  const [passes, setPasses] = useState<AgendaLigne[]>([]);
  const [voirAQualifier, setVoirAQualifier] = useState(false);
  const chargerPasses = useCallback(async () => {
    const { data } = await supabase.rpc('agenda_periode', {
      p_debut: new Date(Date.now() - 183 * 86400_000).toISOString(), p_fin: new Date().toISOString(),
    });
    setPasses((data ?? []).filter((l) => l.a_qualifier && l.visible && l.famille !== 'personnel').reverse());
  }, []);
  useEffect(() => { void chargerPasses(); }, [chargerPasses]);
  const aQualifier = passes.filter((l) => isManager || (l.source !== 'session' && l.profils[0] === moi));

  const rafraichir = () => {
    void chargerEvenements(); void chargerPasses();
    if (vue === 'jour') void chargerACaser();
    if (voirActions) void chargerActions();
  };

  const evenementsOfDay = (day: Date) => (evenements ?? []).filter((e) =>
    enReunion(e.debut) <= endOfDay(day) && enReunion(e.fin) > startOfDay(day));
  const nomsProfils = (ids: string[]) => profils.data.filter((p) => ids.includes(p.id)).map((p) => p.prenom || p.nom).join(', ');
  const ouvrirEvenement = async (e: AgendaLigne, reporter = false) => {
    if (!e.visible) return;
    const { data, error } = await supabase.from('agenda_evenements').select('*').eq('id', e.id).maybeSingle();
    if (error || !data) { alert(error?.message ?? "Cet événement n'existe plus."); rafraichir(); return; }
    setEvt({ initial: data, jour: versChamp(data.debut).slice(0, 10), reporter });
  };

  // ── Statut changé sur place : pastille de statut, ou clic droit sur l'objet ──
  const [menu, setMenu] = useState<{ x: number; y: number; cible: Cible } | null>(null);
  const fermerMenu = useCallback(() => setMenu(null), []);
  /** Un événement se modifie par son titulaire (premier des profils) ou un responsable ; une session, par un responsable (mêmes règles qu'en base). */
  const statutModifiable = (c: Cible) => c.genre === 'action'
    || (c.genre === 'session' ? isManager && c.o.statut !== undefined : c.o.visible && (isManager || c.o.profils[0] === session?.user.id));
  const ouvrirMenu = (ev: MouseEvent, cible: Cible) => {
    if (!statutModifiable(cible)) return;
    ev.preventDefault();
    ev.stopPropagation();
    // Au clavier, le clic n'a pas de coordonnées : on se cale sur le bouton.
    const r = ev.currentTarget.getBoundingClientRect();
    setMenu({ x: ev.clientX || r.left, y: ev.clientY || r.bottom, cible });
  };

  const changerStatut = async (cible: Cible, v: string, sous?: string) => {
    setMenu(null);
    if (cible.genre === 'action') {
      if (cible.o.faite !== (v === 'fait')) await marquerFaite(cible.o, v === 'fait');
      return;
    }
    const statut = v as AgendaStatut;
    const motif = statut === 'non_realise' ? sous as AgendaMotif : null;
    const avant = { statut: cible.o.statut, motif: cible.o.motif };
    if (avant.statut === statut && (avant.motif ?? null) === motif) return;
    const ouvert = (s?: string) => s === 'envisage' || s === 'valide';
    const refus = (message?: string) => alert(`Statut non enregistré : ${message ?? "vous n'avez pas les droits sur cet élément."}`);
    const champs = { statut, motif, motif_detail: null };

    if (cible.genre === 'session') {
      const id = cible.o.id;
      const { data, error } = await supabase.from('sessions_formation').update(champs).eq('id', id).select('id');
      if (error || !data?.length) { refus(error?.message); return; }
      setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, ...champs } : s)));
      rafraichir();
      return;
    }
    const e = cible.o;
    // Reporter demande une nouvelle date : la fiche s'ouvre, prête à être complétée.
    if (motif === 'reporte' && ouvert(avant.statut)) { setVoirAQualifier(false); await ouvrirEvenement(e, true); return; }
    // Rouvrir un événement clos reprend son créneau : il peut avoir été occupé depuis.
    if (!ouvert(avant.statut) && ouvert(statut)) {
      const { data: tous, error } = await supabase.rpc('agenda_conflits', { p_profils: e.profils, p_debut: e.debut, p_fin: e.fin, p_sauf: e.id });
      const data = tous?.filter((c) => vraiConflit(c, e.debut, e.fin));
      if (error ? !confirm(`Disponibilités non vérifiées (${error.message}). Continuer quand même ?`)
        : data?.length && !confirm(`Ce créneau est déjà occupé (${data[0].titre}). Continuer quand même ?`)) return;
    }
    const { data, error } = await supabase.from('agenda_evenements').update(champs).eq('id', e.id).select('id');
    if (error || !data?.length) refus(error?.message);
    rafraichir();
  };

  // ── Grille du jour ──
  /** Objet modifiable derrière une ligne de l'agenda ; null : son statut ne se change pas d'ici. */
  const cibleDe = (l: AgendaLigne): Cible | null => {
    if (!l.visible || estDemoSite(l)) return null;
    if (l.source === 'evenement') return { genre: 'evenement', o: l };
    if (l.source === 'session') { const s = sessions.find((x) => x.id === l.id); return s ? { genre: 'session', o: s } : null; }
    return { genre: 'action', o: {
      id: l.id, contact_id: l.contact_id ?? '', date_action: versChamp(l.debut).slice(0, 10), heure_action: versChamp(l.debut).slice(11),
      type: l.type ?? '', description: l.titre, faite: l.statut === 'realise', contacts: null,
    } };
  };
  const ouvrirLigne = (l: AgendaLigne) => {
    if (l.source === 'evenement') { void ouvrirEvenement(l); return; }
    if (l.source === 'action') { if (l.contact_id) navigate(`/contacts?id=${l.contact_id}`); return; }
    const s = sessions.find((x) => x.id === l.id);
    if (s) void openEdit(s);
  };
  const personnes = profils.data.filter((p) => p.actif && p.approved).map((p) => ({ id: p.id, nom: p.id === moi ? `${fullName(p.prenom, p.nom)} (moi)` : fullName(p.prenom, p.nom) }));
  const colonnes: Colonne[] = [
    ...personnes.filter((p) => equipe || p.id === moi).sort((a, b) => Number(b.id === moi) - Number(a.id === moi))
      .map((p) => ({ ...p, deposable: isManager || p.id === moi })),
    ...(lignes?.some((l) => l.source === 'session' && l.profils.length === 0) ? [{ id: null, nom: 'Formations sans formateur', deposable: false }] : []),
  ];
  const detailLigne = (l: AgendaLigne) => [
    l.lieu, l.canal === 'visio' && 'Visio', l.source === 'session' && `${nbInscrits[l.id] ?? 0} participant(s)`,
  ].filter(Boolean).join(' · ');

  /** Donne une heure convenue à un appel ou une tâche, et le confie à la personne choisie. */
  const placerAction = async (id: string, profil: string, heure: string, duree?: number) => {
    const a = tousACaser.find((x) => x.id === id);
    const l = lignes?.find((x) => x.source === 'action' && x.id === id);
    if (!a && !l) return;
    const minutes = duree ?? a?.duree_min ?? (l ? Math.round((Date.parse(l.fin) - Date.parse(l.debut)) / 60_000) : a?.type === 'rdv' ? 60 : 15);
    const debut = deReunion(`${debutPeriode}T${heure}`);
    const fin = new Date(Date.parse(debut) + minutes * 60_000).toISOString();
    const { data: tous, error: e } = await supabase.rpc('agenda_conflits', { p_profils: [profil], p_debut: debut, p_fin: fin, p_sauf: id });
    const pris = tous?.filter((c) => vraiConflit(c, debut, fin));
    if (e ? !confirm(`Disponibilités non vérifiées (${e.message}). Placer quand même ?`)
      : pris?.length && !confirm(`Ce créneau est déjà occupé (${pris[0].titre}). Placer quand même ?`)) return;
    const { data, error } = await supabase.from('contact_actions').update({
      date_action: debutPeriode, heure_action: heure, heure_ferme: true,
      ...(duree ? { duree_min: duree } : {}),
      ...((a ? chargeDe(a) : l?.profils[0]) !== profil ? { assigne_a: profil } : {}),
    }).eq('id', id).select('id');
    if (error || !data?.length) alert(`Non enregistré : ${error?.message ?? 'ce contact ne vous est pas attribué.'}`);
    setAPlacer(null);
    rafraichir();
  };
  const sortirAction = async (id: string) => {
    const { data, error } = await supabase.from('contact_actions').update({ heure_action: null, heure_ferme: false }).eq('id', id).select('id');
    if (error || !data?.length) alert(`Non enregistré : ${error?.message ?? 'ce contact ne vous est pas attribué.'}`);
    rafraichir();
  };
  const [aPlacer, setAPlacer] = useState<ActionACaser | null>(null);

  // ── « Ajouter » : le type d'abord ──
  const [ajout, setAjout] = useState<{ x: number; y: number; jour: Date; heure?: string; profil?: string } | null>(null);
  const fermerAjout = useCallback(() => setAjout(null), []);
  const ouvrirAjout = (ev: MouseEvent, jour: Date, heure?: string, profil?: string | null) => {
    const r = ev.currentTarget.getBoundingClientRect();
    // Un conseiller ne remplit que son propre agenda.
    setAjout({ x: ev.clientX || r.left, y: ev.clientY || r.bottom, jour, heure, profil: isManager && profil ? profil : undefined });
  };
  const ajouter = (v: string, sous?: string) => {
    if (!ajout) return;
    if (v === 'session') openNew(ajout.jour, ajout.heure);
    else setEvt({ initial: null, jour: format(ajout.jour, 'yyyy-MM-dd'), defaut: { type: sous as AgendaType, heure: ajout.heure, profil: ajout.profil } });
    setAjout(null);
  };

  /** Pastille de statut, cliquable quand l'utilisateur peut le changer. */
  const boutonStatut = (cible: Cible, libelle = false) => {
    const statut: AgendaStatut = cible.genre === 'action' ? (cible.o.faite ? 'realise' : 'valide') : cible.o.statut ?? 'valide';
    const texte = cible.genre === 'action' ? (cible.o.faite ? 'Fait' : 'À faire') : libelleStatut(statut, cible.o.motif);
    const Icone = ICONE_STATUT[statut];
    if (!statutModifiable(cible)) return libelle
      ? <span className="shrink-0 self-center text-xs text-muted">{texte}</span>
      : <Icone className="ml-1 h-3 w-3 shrink-0" aria-label={texte} />;
    return (
      <button type="button" onClick={(ev) => ouvrirMenu(ev, cible)} onDoubleClick={(ev) => ev.stopPropagation()}
        aria-haspopup="menu" aria-label={`Statut : ${texte}. Changer`} title={`${texte} — cliquer pour changer le statut`}
        className={libelle
          ? 'inline-flex shrink-0 items-center gap-1.5 self-center rounded-full border border-line px-2.5 py-1 text-xs font-medium text-fg hover:bg-surface-2'
          : 'shrink-0 rounded p-0.5 hover:bg-black/15 dark:hover:bg-white/20'}>
        <Icone className={libelle ? 'h-3.5 w-3.5' : 'h-3 w-3'} />{libelle && texte}
      </button>
    );
  };
  const heureEvenement = (e: AgendaLigne, day: Date) =>
    (e.journee_entiere || !isSameDay(enReunion(e.debut), day) ? '' : format(enReunion(e.debut), 'HH:mm'));

  const loadParticipants = useCallback(async (sessionId: string) => {
    const { data } = await supabase.from('session_participants').select('*')
      .eq('session_id', sessionId).order('created_at');
    setParticipants(data ?? []);
  }, []);

  const openNew = (day?: Date, heure?: string) => { setForm(emptyForm(day, heure)); setParticipants([]); setOpen(true); };
  const openEdit = async (s: SessionFormation) => {
    setForm({
      id: s.id, titre: s.titre, formation_id: s.formation_id, formateur_id: s.formateur_id ?? null,
      debut: versChamp(s.date_debut), fin: versChamp(s.date_fin),
      lieu: s.lieu ?? '', modalite: s.modalite, formateur: s.formateur ?? '',
      couleur: s.couleur, notes: s.notes ?? '', lien_visio: s.lien_visio ?? '',
      statut: s.statut ?? 'valide', motif: s.motif ?? '',
    });
    await loadParticipants(s.id);
    setOpen(true);
  };

  const save = async () => {
    if (!form.titre || !form.debut) return;
    if (form.statut === 'non_realise' && !form.motif) { alert("Indiquez pourquoi la session n'a pas eu lieu."); return; }
    setSaving(true);
    const formateurNom = form.formateur_id
      ? (() => { const f = formateurs.data.find((x) => x.id === form.formateur_id); return f ? fullName(f.prenom, f.nom) : form.formateur; })()
      : form.formateur;
    const payload = {
      titre: form.titre, formation_id: form.formation_id || null, formateur_id: form.formateur_id || null,
      date_debut: deReunion(form.debut),
      date_fin: form.fin ? deReunion(form.fin) : null,
      lieu: form.lieu || null, modalite: form.modalite, formateur: formateurNom || null,
      couleur: form.couleur, notes: form.notes || null, lien_visio: form.lien_visio.trim() || null,
      ...(evenements ? { statut: form.statut, motif: form.statut === 'non_realise' ? form.motif || null : null } : {}),
    };
    if (form.id) {
      const { error } = await supabase.from('sessions_formation').update(payload).eq('id', form.id);
      if (error) { setSaving(false); alert(error.message); return; }
    } else {
      const { data, error } = await supabase.from('sessions_formation')
        .insert({ ...payload, created_by: session?.user.id }).select().single();
      if (error || !data) { setSaving(false); alert(error?.message); return; }
      setForm((f) => ({ ...f, id: data.id })); // passe en mode édition pour les participants
    }
    setSaving(false);
    void refresh();
    rafraichir();
  };

  const removeSession = async (id: string) => {
    if (!confirm('Supprimer cette session et ses participants ?')) return;
    await supabase.from('sessions_formation').delete().eq('id', id);
    setOpen(false);
    void refresh();
    rafraichir();
  };

  const addParticipant = async () => {
    if (!form.id) { alert('Enregistrez d\'abord la session.'); return; }
    if (!part.nom.trim()) return;
    const { data } = await supabase.from('session_participants').insert({
      session_id: form.id, contact_id: part.contact_id || null,
      nom: part.nom.trim(), prenom: part.prenom || null, email: part.email || null, statut: part.statut,
    }).select().single();
    if (data) setParticipants((p) => [...p, data]);
    setPart({ contact_id: '', nom: '', prenom: '', email: '', statut: 'inscrit' });
  };

  const setPartStatut = async (p: SessionParticipant, statut: ParticipantStatut) => {
    setParticipants((prev) => prev.map((x) => (x.id === p.id ? { ...x, statut } : x)));
    await supabase.from('session_participants').update({ statut }).eq('id', p.id);
  };
  /** Dossiers possibles pour un participant : ceux de son contact (et celui déjà choisi). */
  const dossiersDe = (p: SessionParticipant) => dossiers.data
    .filter((d) => (p.contact_id && d.contact_id === p.contact_id) || d.id === p.dossier_id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const setPartDossier = async (p: SessionParticipant, dossierId: string | null) => {
    const { data, error } = await supabase.from('session_participants').update({ dossier_id: dossierId }).eq('id', p.id).select('id');
    if (error || !data?.length) {
      alert(`Dossier non enregistré : ${error?.message ?? 'ce contact ne vous est pas attribué.'}`);
      return;
    }
    setParticipants((prev) => prev.map((x) => (x.id === p.id ? { ...x, dossier_id: dossierId } : x)));
  };
  const removeParticipant = async (p: SessionParticipant) => {
    await supabase.from('session_participants').delete().eq('id', p.id);
    setParticipants((prev) => prev.filter((x) => x.id !== p.id));
  };

  // Pré-remplit un participant depuis un contact choisi
  const onPickContact = (id: string) => {
    const c = contacts.data.find((x) => x.id === id);
    setPart((p) => ({ ...p, contact_id: id, nom: c?.nom ?? p.nom, prenom: c?.prenom ?? '', email: c?.email ?? '' }));
  };

  // Une session occupe TOUS les jours de date_debut à date_fin (inclus), pas
  // seulement son jour de début (ex. session des 4 et 5 août affichée sur 2 jours).
  const sessionsOfDay = (day: Date) =>
    sessions.filter((s) => {
      const debut = enReunion(s.date_debut);
      const fin = s.date_fin ? enReunion(s.date_fin) : debut;
      const end = fin < debut ? debut : fin;
      return isWithinInterval(day, { start: startOfDay(debut), end: endOfDay(end) });
    }).sort((a, b) => format(enReunion(a.date_debut), 'HH:mm').localeCompare(format(enReunion(b.date_debut), 'HH:mm')));

  /** « J2/3 » pour une session sur plusieurs jours, sinon l'heure de début. */
  const repere = (s: SessionFormation, day: Date) => {
    const debut = enReunion(s.date_debut);
    const fin = s.date_fin ? enReunion(s.date_fin) : debut;
    const total = Math.max(0, differenceInCalendarDays(fin, debut)) + 1;
    if (total === 1 || isSameDay(day, debut)) return format(debut, 'HH:mm');
    return `J${differenceInCalendarDays(day, debut) + 1}/${total}`;
  };

  // Vue jour : nombre de participants de chaque session affichée.
  const [nbInscrits, setNbInscrits] = useState<Record<string, number>>({});
  const idsJour = vue === 'jour' ? sessionsOfDay(month).map((s) => s.id).join(',') : '';
  useEffect(() => {
    if (!idsJour) return;
    void supabase.from('session_participants').select('session_id').in('session_id', idsJour.split(','))
      .then(({ data }) => {
        const n: Record<string, number> = {};
        for (const r of data ?? []) n[r.session_id] = (n[r.session_id] ?? 0) + 1;
        setNbInscrits(n);
      });
  }, [idsJour]);

  const pastilleAction = (a: ActionCal) => {
    const Icone = ICONE_ACTION[a.type] ?? ListTodo;
    const qui = a.contacts ? fullName(a.contacts.prenom, a.contacts.nom) : 'Contact';
    return (
      <div
        key={a.id} onContextMenu={(ev) => ouvrirMenu(ev, { genre: 'action', o: a })}
        className={`flex w-full items-center rounded border border-sky-500/40 bg-sky-500/10 text-xs text-sky-700 hover:bg-sky-500/20 dark:text-sky-300 ${a.faite ? 'opacity-60' : ''}`}
      >
        {boutonStatut({ genre: 'action', o: a })}
        <button type="button" onClick={() => ouvrirContact(a)} title={`${a.type} — ${qui} : ${a.description}`}
          className={`flex min-w-0 flex-1 items-center gap-1 py-0.5 pl-0.5 pr-1.5 text-left ${a.faite ? 'line-through' : ''}`}>
          <Icone className="h-3 w-3 shrink-0" />
          <span className="truncate">{heureAction(a)} {qui}</span>
        </button>
      </div>
    );
  };

  const pastilleEvenement = (e: AgendaLigne, day: Date) => {
    const Icone = e.famille === 'personnel' ? CalendarOff : e.canal === 'visio' ? Video : CalendarClock;
    const qui = nomsProfils(e.profils);
    const ton = e.famille === 'personnel'
      ? 'border-neutral-500/50 bg-neutral-500/10 text-fg'
      : 'border-violet-500/50 bg-violet-500/10 text-violet-700 dark:text-violet-300';
    const etat = e.statut === 'envisage' ? 'border-dashed opacity-80' : e.statut === 'non_realise' ? 'opacity-60' : '';
    return (
      <div key={e.id} onContextMenu={(ev) => ouvrirMenu(ev, { genre: 'evenement', o: e })}
        className={`flex w-full items-center rounded border text-xs ${ton} ${etat}`}>
      {boutonStatut({ genre: 'evenement', o: e })}
      <button
        type="button" onClick={() => void ouvrirEvenement(e)} disabled={!e.visible}
        className={`flex min-w-0 flex-1 items-center gap-1 py-0.5 pl-0.5 pr-1.5 text-left ${e.statut === 'non_realise' ? 'line-through' : ''}`}
        title={[qui, e.type && TYPE_LABELS[e.type as AgendaType], e.titre, e.contact_nom, libelleStatut(e.statut, e.motif)].filter(Boolean).join(' — ')}
      >
        <Icone className="h-3 w-3 shrink-0" />
        <span className="truncate">{heureEvenement(e, day)} {qui} · {e.contact_nom ?? e.titre}</span>
      </button>
      </div>
    );
  };

  /** Sessions, événements puis actions du jour, mêlées par heure (sans heure : en fin de journée). */
  const elementsDuJour = (day: Date) => {
    const cle = (h: string) => h || '99:99';
    return [
      ...sessionsOfDay(day).map((x) => ({ h: format(enReunion(x.date_debut), 'HH:mm'), el: pastille(x, day) })),
      ...evenementsOfDay(day).map((e) => ({ h: heureEvenement(e, day) || '00:00', el: pastilleEvenement(e, day) })),
      ...actionsOfDay(day).map((a) => ({ h: heureAction(a), el: pastilleAction(a) })),
    ].sort((x, y) => cle(x.h).localeCompare(cle(y.h))).map((x) => x.el);
  };

  const pastille = (s: SessionFormation, day: Date) => (
    <div
      key={s.id} onContextMenu={(ev) => ouvrirMenu(ev, { genre: 'session', o: s })}
      className={`flex w-full items-center rounded text-xs font-medium text-white hover:opacity-90 ${s.statut === 'envisage' ? 'opacity-70 outline-dashed outline-1 outline-fg' : s.statut === 'non_realise' ? 'opacity-50' : ''}`}
      style={{ backgroundColor: s.couleur }}
    >
      {boutonStatut({ genre: 'session', o: s })}
      <button type="button" onClick={() => openEdit(s)}
        className={`min-w-0 flex-1 truncate py-0.5 pl-0.5 pr-1.5 text-left ${s.statut === 'non_realise' ? 'line-through' : ''}`}
        title={[s.titre, s.lieu, s.statut && libelleStatut(s.statut, s.motif)].filter(Boolean).join(' — ')}
    >
      {repere(s, day)} {s.titre}
      </button>
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Calendrier"
        subtitle="Sessions de formation, rendez-vous et absences de l'équipe — heures de La Réunion"
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate('/emargement')}><Check className="h-4 w-4" /> Émargement</Button>
            <Button variant="secondary" onClick={() => navigate('/formateurs')}><User className="h-4 w-4" /> Formateurs</Button>
            <Button onClick={(ev) => ouvrirAjout(ev, vue === 'jour' ? month : new Date())}><Plus className="h-4 w-4" /> Ajouter</Button>
          </>
        }
      />

      <div className="card p-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button onClick={() => decaler(-1)} className="rounded-lg p-2 text-muted hover:bg-surface-2"><ChevronLeft className="h-5 w-5" /></button>
            <h2 className="min-w-[220px] text-center text-lg font-semibold capitalize text-fg">{titrePeriode}</h2>
            <button onClick={() => decaler(1)} className="rounded-lg p-2 text-muted hover:bg-surface-2"><ChevronRight className="h-5 w-5" /></button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {aQualifier.length > 0 && (
              <button type="button" onClick={() => setVoirAQualifier(true)} title="Rendez-vous et sessions passés dont l'issue n'est pas notée"
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/60 bg-amber-500/10 px-2.5 py-1.5 text-sm font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-400">
                <CircleHelp className="h-4 w-4" /> À qualifier ({aQualifier.length})
              </button>
            )}
            {vue === 'jour' && (
              <div className="flex rounded-lg border border-line p-0.5 text-sm">
                {[false, true].map((v) => (
                  <button key={String(v)} onClick={() => setEquipe(v)} aria-pressed={equipe === v}
                    className={`rounded-md px-3 py-1 font-medium transition ${equipe === v ? 'bg-brand-500/10 text-brand-600 dark:text-brand-400' : 'text-muted hover:text-fg'}`}>
                    {v ? 'Équipe' : 'Moi'}
                  </button>
                ))}
              </div>
            )}
            <div className="flex rounded-lg border border-line p-0.5 text-sm">
              {VUES.map(({ v, label }) => (
                <button key={v} onClick={() => setVue(v)}
                  className={`rounded-md px-3 py-1 font-medium transition ${vue === v ? 'bg-brand-500/10 text-brand-600 dark:text-brand-400' : 'text-muted hover:text-fg'}`}>
                  {label}
                </button>
              ))}
            </div>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-sm text-muted hover:text-fg"
              title="Appels, relances et rendez-vous planifiés sur les fiches contacts">
              <input type="checkbox" checked={voirActions} onChange={(e) => setVoirActions(e.target.checked)} className="accent-sky-500" />
              Rendez-vous & relances
            </label>
            <Button variant="secondary" onClick={() => setMonth(new Date())}><CalendarDays className="h-4 w-4" /> Aujourd'hui</Button>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><Spinner className="h-7 w-7" /></div>
        ) : (
          <>
            {vue !== 'jour' && (
              <div className="grid grid-cols-7 gap-px border-b border-line pb-1 text-center text-xs font-semibold uppercase text-muted">
                {WEEKDAYS.map((d) => <div key={d} className="py-1">{d}</div>)}
              </div>
            )}

            {/* Mois et semaine : toutes les sessions de chaque jour, sans « +N autre(s) ». */}
            {vue !== 'jour' && (
              <div className="grid grid-cols-7 gap-px bg-line">
                {days.map((day) => {
                  const inMonth = vue === 'semaine' || isSameMonth(day, month);
                  const today = isSameDay(day, new Date());
                  const items = elementsDuJour(day);
                  return (
                    <div
                      key={day.toISOString()}
                      className={`group bg-surface p-1.5 ${vue === 'semaine' ? 'min-h-[320px]' : 'min-h-[104px]'} ${inMonth ? '' : 'opacity-50'}`}
                      onDoubleClick={(ev) => ouvrirAjout(ev, day)}
                    >
                      <div className="mb-1 flex items-center justify-between">
                        <button onClick={() => ouvrirJour(day)} title="Voir la journée"
                          className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs hover:ring-2 hover:ring-brand-500/40 ${today ? 'bg-brand-600 font-semibold text-neutral-950' : 'text-muted'}`}>
                          {vue === 'semaine' ? format(day, 'd MMM', { locale: fr }) : format(day, 'd')}
                        </button>
                        <button onClick={(ev) => ouvrirAjout(ev, day)} className="rounded p-0.5 text-muted opacity-0 hover:bg-surface-2 hover:text-brand-600 group-hover:opacity-100" title="Ajouter">
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {jourFerie(format(day, 'yyyy-MM-dd')) && <p className="mb-1 truncate text-[11px] font-medium text-red-600 dark:text-red-400" title="Jour férié">{jourFerie(format(day, 'yyyy-MM-dd'))}</p>}
                      <div className="space-y-1">
                        {items}
                        {vue === 'semaine' && items.length === 0 && <p className="px-1 text-[11px] text-muted/60">—</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Jour : une colonne par personne, et ce qui reste à caser. */}
            {vue === 'jour' && jourFerie(debutPeriode) && <p className="mb-3 text-sm font-medium text-red-600 dark:text-red-400">Jour férié : {jourFerie(debutPeriode)}</p>}
            {vue === 'jour' && (lignes === null ? (
              <p role="alert" className="rounded-lg border border-line py-12 text-center text-sm text-muted">L'agenda n'a pas pu être chargé. Rechargez la page.</p>
            ) : (
              <GrilleJour
                jour={debutPeriode} colonnes={colonnes} lignes={voirActions ? lignes : lignes.filter((l) => l.source !== 'action')}
                aCaser={aCaser} voirACaser={voirActions} charge={(a) => (equipe ? nomsProfils([chargeDe(a) ?? '']) : '')}
                couleurSession={(id) => sessions.find((s) => s.id === id)?.couleur} detail={detailLigne}
                statut={(l) => { const x = cibleDe(l); return x ? boutonStatut(x) : null; }}
                onContexte={(ev, l) => { const x = cibleDe(l); if (x) ouvrirMenu(ev, x); }}
                onOuvrir={ouvrirLigne} onCreer={(ev, profil, heure) => ouvrirAjout(ev, month, heure, profil)}
                onPlacer={(id, profil, heure) => void placerAction(id, profil, heure)} onSortir={(id) => void sortirAction(id)}
                onChoisirHeure={setAPlacer} onOuvrirAction={(a) => navigate(`/contacts?id=${a.contact_id}`)}
              />
            ))}

            <p className="mt-2 text-xs text-muted">{vue === 'jour'
              ? "Astuce : cliquez sur une heure libre pour y ajouter un élément ; cliquez sur le rond d'un élément (ou faites un clic droit) pour changer son statut ; un appel ou une tâche se déplace en le glissant."
              : "Astuce : cliquez sur le rond d'un élément (ou faites un clic droit) pour changer son statut ; cliquez sur un numéro de jour pour voir la journée ; double-cliquez sur un jour pour ajouter un élément."}</p>
          </>
        )}
      </div>

      {menu && (
        <MenuStatut
          key={`${menu.cible.o.id}-${menu.x}-${menu.y}`} x={menu.x} y={menu.y} onClose={fermerMenu}
          titre={menu.cible.genre === 'action' ? menu.cible.o.description : menu.cible.o.titre}
          options={menu.cible.genre === 'action' ? STATUTS_ACTION
            : choixStatuts(menu.cible.genre === 'session' ? menu.cible.o.date_debut : menu.cible.o.debut)}
          actuel={menu.cible.genre === 'action' ? (menu.cible.o.faite ? 'fait' : 'a_faire') : menu.cible.o.statut ?? 'valide'}
          sousActuel={menu.cible.genre === 'action' ? null : menu.cible.o.motif}
          onChoix={(v, sous) => void changerStatut(menu.cible, v, sous)}
        />
      )}

      {ajout && (
        <MenuStatut x={ajout.x} y={ajout.y} titre={`Ajouter le ${format(ajout.jour, 'd MMMM', { locale: fr })}${ajout.heure ? ` à ${ajout.heure}` : ''}`}
          options={choixAjout(isManager)} onChoix={ajouter} onClose={fermerAjout} />
      )}

      {voirAQualifier && (
        <AQualifier
          lignes={aQualifier} nomsDe={(l) => nomsProfils(l.profils)} onClose={() => setVoirAQualifier(false)}
          onRealise={(l) => { const x = cibleDe(l); if (x) void changerStatut(x, x.genre === 'action' ? 'fait' : 'realise'); }}
          onAutre={(ev, l) => { const x = cibleDe(l); if (x) ouvrirMenu(ev, x); }}
          onOuvrir={(l) => { setVoirAQualifier(false); ouvrirLigne(l); }}
        />
      )}

      {aPlacer && (
        <PlacerAction action={aPlacer} personnes={isManager ? personnes : personnes.filter((p) => p.id === moi)} profil={chargeDe(aPlacer) ?? moi}
          onPlacer={(profil, heure, duree) => void placerAction(aPlacer.id, profil, heure, duree)} onClose={() => setAPlacer(null)} />
      )}

      {evt && session && (
        <EvenementAgenda
          key={evt.initial?.id ?? 'nouveau'} initial={evt.initial} defaut={evt.defaut} reporter={evt.reporter} jour={evt.jour} moi={session.user.id} isManager={isManager}
          profils={profils.data} contacts={contacts.data} onClose={() => setEvt(null)}
          onSaved={() => { setEvt(null); rafraichir(); }}
        />
      )}

      <Modal
        open={open} onClose={() => { if (!mailVisio) setOpen(false); }} wide
        title={form.id ? 'Modifier la session' : 'Nouvelle session'}
        footer={
          <>
            {form.id && <Button variant="danger" onClick={() => removeSession(form.id!)} className="mr-auto"><Trash2 className="h-4 w-4" /> Supprimer</Button>}
            <Button variant="secondary" onClick={() => setOpen(false)}>Fermer</Button>
            <Button onClick={save} disabled={saving || !form.titre || !form.debut}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2"><Field label="Titre" required><input className="input" value={form.titre} onChange={(e) => set('titre', e.target.value)} /></Field></div>
          <Field label="Début" required><input className="input" type="datetime-local" value={form.debut} onChange={(e) => set('debut', e.target.value)} /></Field>
          <Field label="Fin"><input className="input" type="datetime-local" value={form.fin} onChange={(e) => set('fin', e.target.value)} /></Field>
          <Field label="Formation"><select className="input" value={form.formation_id ?? ''} onChange={(e) => set('formation_id', e.target.value || null)}>
            <option value="">—</option>
            {formations.data.map((f) => <option key={f.id} value={f.id}>{f.intitule}</option>)}
          </select></Field>
          <Field label="Modalité"><select className="input" value={form.modalite} onChange={(e) => changerModalite(e.target.value)}>
            {MODALITES.map((m) => <option key={m} value={m}>{m}</option>)}
          </select></Field>
          <Field label="Lieu"><input className="input" value={form.lieu} onChange={(e) => set('lieu', e.target.value)} /></Field>
          <Field label="Formateur"><select className="input" value={form.formateur_id ?? ''} onChange={(e) => set('formateur_id', e.target.value || null)}>
            <option value="">— Non affecté —</option>
            {formateurs.data.map((f) => <option key={f.id} value={f.id}>{fullName(f.prenom, f.nom)}</option>)}
          </select></Field>
          {evenements && (
            <Field label="Statut"><select className="input" value={form.statut} onChange={(e) => set('statut', e.target.value)}>
              {STATUTS.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}
            </select></Field>
          )}
          {evenements && form.statut === 'non_realise' && (
            <Field label="Pourquoi ?" required><select className="input" value={form.motif} onChange={(e) => set('motif', e.target.value)}>
              <option value="">Choisir…</option>
              {MOTIFS.map((m) => <option key={m.v} value={m.v}>{m.label}</option>)}
            </select></Field>
          )}
          <div className="col-span-2">
            <Field label="Visioformation (Jitsi Meet)"
              hint={lienVisio
                ? 'Ce lien est repris dans la convocation, le livret d\'accueil et l\'espace client du stagiaire. Sur meet.jit.si, le formateur ouvre la salle en premier et s\'identifie (compte Google, GitHub ou Facebook) ; les stagiaires entrent sans compte.'
                : form.lien_visio.trim() ? 'Le lien doit commencer par https://' : 'Générez la salle de visio de cette session, ou collez le lien d\'un autre outil.'}>
              <div className="flex flex-wrap gap-2">
                <input className="input min-w-0 flex-1" type="url" placeholder="https://meet.jit.si/…" value={form.lien_visio}
                  onChange={(e) => set('lien_visio', e.target.value)} />
                {lienVisio ? (
                  <>
                    <Button variant="secondary" onClick={() => void copierVisio()} title="Copier le lien">
                      {lienCopie ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />} {lienCopie ? 'Copié' : 'Copier'}
                    </Button>
                    <a href={lienVisio} target="_blank" rel="noopener noreferrer" className="btn-secondary" title="Ouvrir la salle dans un nouvel onglet">
                      <ExternalLink className="h-4 w-4" /> Ouvrir
                    </a>
                    <Button variant="secondary" onClick={envoyerVisio} title="Envoyer le lien aux participants">
                      <Mail className="h-4 w-4" /> Envoyer par mail
                    </Button>
                    <Button variant="ghost" onClick={() => { if (confirm('Générer un nouveau lien ? L\'ancien ne sera plus celui de la session : pensez à renvoyer la convocation.')) genererVisio(); }} title="Générer un nouveau lien">
                      <RefreshCw className="h-4 w-4" />
                    </Button>
                  </>
                ) : (
                  <Button variant="secondary" onClick={genererVisio}><Video className="h-4 w-4" /> Générer le lien</Button>
                )}
              </div>
            </Field>
            {/* Enregistrement facultatif de la séance : transcrit, résumé, rangé sur la fiche de chaque participant. */}
            {form.id && lienVisio && (
              <div className="mt-3 space-y-3">
                <EnregistrementVisio key={form.id} titre={form.titre} lienVisio={lienVisio} sessionId={form.id}
                  onTraitee={() => setVersionVisios((v) => v + 1)} />
                <ConversationsContact sessionId={form.id} version={versionVisios} />
              </div>
            )}
          </div>
          <div className="col-span-2">
            <Field label="Couleur">
              <div className="flex gap-2">
                {COULEURS.map((c) => (
                  <button key={c} type="button" onClick={() => set('couleur', c)}
                    className={`h-7 w-7 rounded-full ${form.couleur === c ? 'ring-2 ring-offset-2 ring-offset-surface' : ''}`}
                    style={{ backgroundColor: c, boxShadow: form.couleur === c ? `0 0 0 2px ${c}` : undefined }} />
                ))}
              </div>
            </Field>
          </div>
          <div className="col-span-2"><Field label="Notes"><textarea className="input" rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field></div>
        </div>

        {/* Participants */}
        <div className="mt-6 border-t border-line pt-4">
          <h3 className="mb-3 flex items-center gap-2 font-semibold text-fg"><Users className="h-4 w-4" /> Participants ({participants.length})</h3>
          {!form.id ? (
            <p className="text-sm text-muted">Enregistrez la session pour ajouter des participants.</p>
          ) : (
            <>
              <ul className="mb-3 space-y-2">
                {participants.map((p) => {
                  // `dossier_id` absent : la colonne n'existe pas encore en base, rien à choisir.
                  const choix = p.dossier_id === undefined ? [] : dossiersDe(p);
                  const aChoisir = choix.length > 1 && !p.dossier_id;
                  return (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line px-3 py-2">
                    <span className="min-w-[160px] flex-1 text-sm text-fg">{fullName(p.prenom, p.nom)}{p.email && <span className="text-muted"> · {p.email}</span>}</span>
                    {choix.length > 0 && (
                      <span className="flex items-center gap-1">
                        <select
                          className={`input max-w-[220px] py-1 text-xs ${aChoisir ? 'border-amber-500 text-amber-700 dark:text-amber-400' : ''}`}
                          value={p.dossier_id ?? ''} onChange={(e) => void setPartDossier(p, e.target.value || null)}
                          title={aChoisir
                            ? 'Ce contact a plusieurs dossiers : choisissez celui de cette session'
                            : 'Dossier dans lequel cette session, son émargement et ses évaluations sont rangés'}>
                          <option value="">{aChoisir ? 'Dossier à choisir…' : 'Aucun dossier'}</option>
                          {choix.map((d) => <option key={d.id} value={d.id}>{d.reference} · {d.intitule}</option>)}
                        </select>
                        {p.dossier_id && (
                          <Link to={`/dossiers/${p.dossier_id}`} title="Ouvrir le dossier" className="rounded p-1 text-muted hover:text-brand-600">
                            <FolderOpen className="h-4 w-4" />
                          </Link>
                        )}
                      </span>
                    )}
                    <select className="input max-w-[130px] py-1 text-xs" value={p.statut} onChange={(e) => setPartStatut(p, e.target.value as ParticipantStatut)}>
                      {PART_STATUTS.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
                    </select>
                    <button onClick={() => removeParticipant(p)} className="rounded p-1 text-muted hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                  </li>
                  );
                })}
                {participants.length === 0 && <li className="text-sm text-muted">Aucun participant.</li>}
              </ul>
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-surface-2 p-3 sm:grid-cols-4">
                <select className="input py-1.5" value={part.contact_id} onChange={(e) => onPickContact(e.target.value)}>
                  <option value="">Contact (option)…</option>
                  {contacts.data.map((c) => <option key={c.id} value={c.id}>{fullName(c.prenom, c.nom)}</option>)}
                </select>
                <input className="input py-1.5" placeholder="Nom *" value={part.nom} onChange={(e) => setPart({ ...part, nom: e.target.value })} />
                <input className="input py-1.5" placeholder="Prénom" value={part.prenom} onChange={(e) => setPart({ ...part, prenom: e.target.value })} />
                <input className="input py-1.5" placeholder="E-mail" value={part.email} onChange={(e) => setPart({ ...part, email: e.target.value })} />
                <div className="col-span-2 sm:col-span-4">
                  <Button variant="secondary" onClick={addParticipant} disabled={!part.nom.trim()}><Plus className="h-4 w-4" /> Ajouter le participant</Button>
                </div>
              </div>
            </>
          )}
        </div>

        {form.id && (
          <div className="mt-4 flex flex-wrap gap-4 text-xs text-muted">
            {form.lieu && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{form.lieu}</span>}
            <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{form.debut && format(parseISO(form.debut), 'dd/MM HH:mm')}</span>
          </div>
        )}
      </Modal>

      {open && mailVisio && lienVisio && (
        <EnvoiVisioMail session={{ titre: form.titre, debut: form.debut, fin: form.fin, lien: lienVisio }}
          participants={participants} contacts={contacts.data} onClose={() => setMailVisio(false)} />
      )}
    </div>
  );
}
