import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertTriangle, ArrowLeft, Ban, BellRing, CalendarClock, CalendarPlus, CheckCircle2, Flag, ListChecks, Loader2, MapPinned, Pencil, Rocket, Trash2, Users,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { useToast } from '@/components/ui/use-toast';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { usePageState } from '@/hooks/usePageState';
import { describeError, reportError } from '@/lib/errors';
import { rowEntrance } from '@/lib/rowEntrance';
import { triggerPush } from '@/lib/pushNotifications';
import { isNotifTypeEnabled, isRoleNotifEnabled } from '@/lib/notificationSettings';
import { logAudit, AUDIT_ACTIONS, AUDIT_ENTITIES } from '@/lib/auditLog';
import { buildMaintenancePlanningRows } from '@/lib/maintenancePlanning';
import {
  CAMPAGNE_STATUTS, CAMPAGNE_STATUT_META, CIBLE_LABELS, ECHEANCE_ETATS, ECHEANCE_ETAT_META, MODES, MODE_LABELS, PERIODICITE_LABELS,
  buildEcheances, campaignCoverage, campaignProgress, perimeterAgencies, proposePlanning, todayKey,
} from '@/features/campagnes/campagnesModel';
import PlanningProposalEditor, { formatDay } from '@/components/campagnes/PlanningProposalEditor';
import InterventionEditDialog from '@/components/campagnes/InterventionEditDialog';
import CampagneReminderDialog from '@/components/campagnes/CampagneReminderDialog';
import PlanningBoard from '@/components/planning/PlanningBoard';
import { PLANNING_LEGEND, maintenancePlanningItem, mobiPlanningItem } from '@/components/planning/planningItems';
import { EMPTY_BOARD_FILTERS } from '@/lib/planningBoard';
import { CRENEAU_LABELS } from '@/features/mobi/mobiPlanningModel';

const ALL = '__all__';
const LIST_LIMIT = 300;
const BOARD_ETAT_LABELS = Object.fromEntries(PLANNING_LEGEND.map((entry) => [entry.etat, entry.label]));
const BOARD_ETAT_TONES = { a_venir: 'info', aujourdhui: 'info', en_retard: 'danger', realisee: 'success', annulee: 'neutral' };

export const ProgressBar = ({ label, value }) => (
  <div className="space-y-1">
    <div className="flex justify-between text-sm"><span className="text-muted-foreground">{label}</span><span className="font-semibold text-foreground">{`${value} %`}</span></div>
    <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${value}%` }} /></div>
  </div>
);

const CountsTable = ({ rows, label }) => (
  <Table className="responsive-cards">
    <TableHeader>
      <TableRow>
        <TableHead>{label}</TableHead>
        <TableHead className="text-right">Total</TableHead>
        <TableHead className="text-right">À planifier</TableHead>
        <TableHead className="text-right">Planifiées</TableHead>
        <TableHead className="text-right">En retard</TableHead>
        <TableHead className="text-right">Réalisées</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      {rows.map((row) => (
        <TableRow key={row.key} data-avancement={row.label}>
          <TableCell data-label={label} className="font-medium" translate="no">{row.label}</TableCell>
          <TableCell data-label="Total" className="text-right">{row.total - row.annulee}</TableCell>
          <TableCell data-label="À planifier" className="text-right">{row.a_planifier + row.non_planifiee}</TableCell>
          <TableCell data-label="Planifiées" className="text-right">{row.planifiee}</TableCell>
          <TableCell data-label="En retard" className="text-right">{row.en_retard}</TableCell>
          <TableCell data-label="Réalisées" className="text-right">{row.realisee}</TableCell>
        </TableRow>
      ))}
    </TableBody>
  </Table>
);

/**
 * Fiche d'une campagne : couverture des zones, lancement, planification (mode Exploitation),
 * suivi de la planification et de l'exécution, clôture.
 */
const CampagneDetail = ({ campagne, repository, reference, zonesEnabled, canWrite, actor, onBack, onEdit, onChanged }) => {
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const [echeances, setEcheances] = useState([]);
  const [planning, setPlanning] = useState({ planning20xx: [], planningMobi: [], interventions: [], terminaux: [] });
  const [zoneOf, setZoneOf] = useState(() => () => null);
  const [busy, setBusy] = useState(false);
  const [etatFilter, setEtatFilter] = usePageState('campagnes', 'etat', ALL);
  const brouillon = campagne.statut === CAMPAGNE_STATUTS.BROUILLON;
  const lancee = campagne.statut === CAMPAGNE_STATUTS.LANCEE;
  const today = todayKey();
  const [tab, setTab] = useState(brouillon ? 'couverture' : 'suivi');
  // Onglet Planning : même calendrier et carte que les planifications 20XX et MOBI.
  const [boardView, setBoardView] = useState('month');
  const clampToCampaign = (day) => (day < campagne.date_debut ? campagne.date_debut : day > campagne.date_fin ? campagne.date_fin : day);
  const [boardDay, setBoardDay] = useState(() => clampToCampaign(today));
  // Tant que l'utilisateur n'a pas navigué, le calendrier suit la prochaine intervention planifiée.
  const boardMoved = useRef(false);
  const moveBoardDay = (day) => { boardMoved.current = true; setBoardDay(day); };
  const [boardFilters, setBoardFilters] = useState(EMPTY_BOARD_FILTERS);
  const [boardSearch, setBoardSearch] = useState('');

  // Zones : responsables à la date de démarrage (ou aujourd'hui si la campagne a commencé).
  useEffect(() => {
    let active = true;
    const start = campagne.date_debut > today ? campagne.date_debut : today;
    repository.zoneResolver({ agences: reference.agences, points: reference.points, at: new Date(`${start}T12:00:00`).getTime() })
      .then((resolver) => { if (active) setZoneOf(() => resolver); })
      .catch((error) => reportError(error, { where: 'CampagneDetail' }));
    return () => { active = false; };
  }, [campagne.id, campagne.date_debut, reference, repository, today]);

  const loadData = async () => {
    if (brouillon) return;
    try {
      const [rows, linked] = await Promise.all([repository.listEcheances({ campagneId: campagne.id }), repository.campaignPlanning(campagne)]);
      setEcheances(rows || []);
      setPlanning(linked);
    } catch (error) {
      reportError(error, { where: 'CampagneDetail' });
    }
  };
  useLiveRefresh(`campagne-${campagne.id}`, [{
    key: 'echeances',
    tables: ['campagne_echeances', 'mobi_planning', 'planning_maintenance'],
    load: loadData,
  }], { resetKey: `${campagne.id}:${campagne.statut}` });

  const agences = useMemo(() => perimeterAgencies(reference.agences, campagne.perimetre || {}), [reference.agences, campagne.perimetre]);
  const coverage = useMemo(() => campaignCoverage({ cibles: campagne.cibles || [], agences, points: reference.points, zoneOf }), [campagne.cibles, agences, reference.points, zoneOf]);

  const rows20xx = useMemo(() => {
    const terminauxById = Object.fromEntries((planning.terminaux || []).map((terminal) => [String(terminal.id), terminal]));
    return buildMaintenancePlanningRows({ planningEntries: planning.planning20xx, terminauxById, interventions: planning.interventions });
  }, [planning]);
  const context = useMemo(() => ({
    today,
    planning20xx: new Map(rows20xx.map((row) => [String(row.id), row.executionStatus])),
    planningMobi: new Map((planning.planningMobi || []).map((row) => [String(row.id), row])),
  }), [rows20xx, planning.planningMobi, today]);
  // Interventions planifiées de la campagne (20XX et MOBI), pour le calendrier et la carte.
  const boardItems = useMemo(() => [
    ...rows20xx.map((row) => maintenancePlanningItem(row, today)),
    ...(planning.planningMobi || []).map((row) => mobiPlanningItem(row, today)),
  ], [rows20xx, planning.planningMobi, today]);
  const progress = useMemo(() => campaignProgress(echeances, context), [echeances, context]);
  useEffect(() => {
    if (boardMoved.current || !boardItems.length) return;
    const dates = boardItems.filter((item) => item.etat !== 'annulee').map((item) => item.date).sort();
    const next = dates.find((date) => date >= today) || dates[dates.length - 1];
    if (next) setBoardDay(clampToCampaign(next));
  }, [boardItems, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const boardCounts = useMemo(() => {
    const counts = { '20xx': 0, mobi: 0 };
    boardItems.forEach((item) => { if (item.etat !== 'annulee') counts[item.cible] += 1; });
    return counts;
  }, [boardItems]);
  // Interventions pas encore planifiées, regroupées par agence (absentes du calendrier).
  const restantes = useMemo(() => {
    const byAgence = new Map();
    echeances.forEach((e) => {
      const etat = progress.etats.get(e.id);
      if (etat !== ECHEANCE_ETATS.A_PLANIFIER && etat !== ECHEANCE_ETATS.NON_PLANIFIEE) return;
      const key = String(e.agence_code || e.agence_nom);
      if (!byAgence.has(key)) byAgence.set(key, { key, nom: e.agence_nom || key, technicien: e.technicien_nom || '', t20xx: 0, mobi: [], depassees: 0, total: 0 });
      const entry = byAgence.get(key);
      if (e.cible === '20xx') entry.t20xx += 1;
      else if (e.code_point_vente && !entry.mobi.includes(e.code_point_vente)) entry.mobi.push(e.code_point_vente);
      if (etat === ECHEANCE_ETATS.NON_PLANIFIEE) entry.depassees += 1;
      entry.total += 1;
    });
    return [...byAgence.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  }, [echeances, progress.etats]);
  const restantesTotal = restantes.reduce((sum, row) => sum + row.total, 0);
  const boardList = (visibleItems) => (visibleItems.length === 0 ? <EmptyState compact plain icon={CalendarClock} title="Aucune intervention sur cette période" /> : (
    <Table className="responsive-cards">
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Terminaux</TableHead>
          <TableHead>Agence / point de vente</TableHead>
          <TableHead>Technicien</TableHead>
          <TableHead>État</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...visibleItems].sort((a, b) => a.date.localeCompare(b.date) || String(a.titre).localeCompare(String(b.titre), 'fr')).slice(0, LIST_LIMIT).map((item) => (
          <TableRow key={item.key} data-planning-ligne={item.titre}>
            <TableCell data-label="Date">{formatDay(item.date)}</TableCell>
            <TableCell data-label="Terminaux">{CIBLE_LABELS[item.cible]}</TableCell>
            <TableCell data-label="Agence / point de vente" className="font-medium" translate="no">{item.titre}</TableCell>
            <TableCell data-label="Technicien" translate="no">{item.technicienNom || '—'}</TableCell>
            <TableCell data-label="État"><StatusBadge tone={BOARD_ETAT_TONES[item.etat] || 'neutral'}>{BOARD_ETAT_LABELS[item.etat] || item.etat}</StatusBadge></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ));
  const aPlanifier = useMemo(() => echeances.filter((e) => e.statut === 'a_planifier' && e.periode_fin >= today), [echeances, today]);

  const audit = (action, details) => logAudit({
    space: 'espace-exploitation', actorId: actor?.id, actorName: actor?.nom, actorRole: 'exploitation',
    action, entity: AUDIT_ENTITIES.CAMPAGNE, entityLabel: campagne.nom, details,
  });
  const notifyTechniciens = (rows, title, body) => {
    if (!isNotifTypeEnabled('intervention_assignee') || !isRoleNotifEnabled('technicien')) return;
    const counts = new Map();
    rows.forEach((row) => { if (row.technicien_id) counts.set(String(row.technicien_id), (counts.get(String(row.technicien_id)) || 0) + 1); });
    counts.forEach((count, technicienId) => triggerPush({ role: 'technicien', user_id: technicienId }, { title, body: body(count), url: '/espace-technicien' }));
  };

  const launch = async () => {
    const rows = buildEcheances({ campagne, coverage, today });
    if (!rows.length) {
      toast({ title: 'Rien à lancer', description: 'Aucune intervention due : vérifiez la période, les cibles et le périmètre.', variant: 'destructive' });
      return;
    }
    if (campagne.mode_planification === MODES.TECHNICIEN && coverage.uncovered.length) {
      toast({ title: 'Zones incomplètes', description: `${coverage.uncovered.length} agence(s) ou point(s) de vente sans technicien : complétez les zones avant de lancer.`, variant: 'destructive' });
      setTab('couverture');
      return;
    }
    const ok = await confirm({
      title: 'Lancer la campagne ?',
      description: campagne.mode_planification === MODES.TECHNICIEN
        ? `${rows.length} intervention(s) à planifier par les techniciens des zones. La campagne ne se modifie plus ensuite.`
        : `${rows.length} intervention(s) à planifier. La campagne ne se modifie plus ensuite.`,
      confirmLabel: 'Lancer',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await repository.lancer({ campagneId: campagne.id, echeances: rows, auteur: actor?.nom });
      audit(AUDIT_ACTIONS.UPDATE, { lancement: rows.length });
      if (campagne.mode_planification === MODES.TECHNICIEN) {
        notifyTechniciens(rows, `Campagne ${campagne.nom}`, (count) => `${count} intervention(s) à planifier dans votre zone.`);
      }
      toast({ title: 'Campagne lancée', description: `${rows.length} intervention(s).`, className: 'bg-success text-success-foreground' });
      onChanged?.();
    } catch (error) {
      toast({ title: 'Lancement impossible', description: describeError(error, 'CampagneDetail'), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const terminate = async (action) => {
    const annuler = action === 'annuler';
    const ok = await confirm({
      title: annuler ? 'Annuler la campagne ?' : 'Clôturer la campagne ?',
      description: annuler
        ? 'Les interventions planifiées à venir sont annulées dans les plannings ; les interventions non planifiées sont abandonnées.'
        : 'Les interventions non planifiées sont abandonnées ; le planning en place est conservé.',
      confirmLabel: annuler ? 'Annuler la campagne' : 'Clôturer',
      destructive: annuler,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await repository.terminer(campagne.id, action, actor?.nom);
      audit(AUDIT_ACTIONS.UPDATE, { statut: annuler ? 'annulee' : 'cloturee' });
      toast({ title: annuler ? 'Campagne annulée' : 'Campagne clôturée' });
      onChanged?.();
    } catch (error) {
      toast({ title: 'Échec', description: describeError(error, 'CampagneDetail'), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({ title: 'Supprimer ce brouillon ?', confirmLabel: 'Supprimer', destructive: true });
    if (!ok) return;
    setBusy(true);
    try {
      await repository.deleteBrouillon(campagne.id);
      audit(AUDIT_ACTIONS.DELETE, {});
      toast({ title: 'Brouillon supprimé' });
      onBack();
      onChanged?.();
    } catch (error) {
      toast({ title: 'Échec', description: describeError(error, 'CampagneDetail'), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const validatePlanning = async (lignes) => {
    await repository.planifier({ campagneId: campagne.id, lignes, auteur: actor?.nom });
    audit(AUDIT_ACTIONS.UPDATE, { planification: lignes.length });
    notifyTechniciens(lignes, `Campagne ${campagne.nom}`, (count) => `${count} intervention(s) planifiée(s) pour vous.`);
    toast({ title: 'Planning enregistré', description: `${lignes.length} intervention(s) planifiée(s).`, className: 'bg-success text-success-foreground' });
  };

  // ── Agir sur une intervention : planifier, modifier, annuler (retour « à planifier ») ──
  const [editTarget, setEditTarget] = useState(null);
  const [acting, setActing] = useState(false);
  const [reminderTarget, setReminderTarget] = useState(null);
  const echeanceLabel = (e) => e.code_point_vente || e.agence_nom;
  const openModify = (e, prevue) => setEditTarget({ mode: 'modifier', echeance: e, initial: { date: prevue?.date || '', creneau: prevue?.creneau || 'matin', technicien_id: e.technicien_id } });
  // Planifier une seule intervention : date proposée comme la proposition (jour libre du technicien).
  const openPlan = async (e) => {
    const from = e.periode_debut > today ? e.periode_debut : today;
    const to = campagne.date_fin > e.periode_fin ? campagne.date_fin : e.periode_fin;
    let initial = { date: from <= to ? from : '', creneau: 'matin', technicien_id: e.technicien_id };
    try {
      const existing = await repository.existingPlanning({ from, to });
      const { lignes } = proposePlanning([e], { ...existing, today, campagneFin: campagne.date_fin });
      if (lignes[0]) initial = lignes[0];
    } catch (error) {
      reportError(error, { where: 'CampagneDetail' });
    }
    setEditTarget({ mode: 'planifier', echeance: e, initial });
  };
  const submitEdit = async (values) => {
    const { mode, echeance: e } = editTarget;
    setActing(true);
    try {
      if (mode === 'modifier') {
        await repository.intervention({ echeance_id: e.id, action: 'modifier', ...values, auteur: actor?.nom });
      } else {
        await repository.planifier({ campagneId: campagne.id, lignes: [{ echeance_id: e.id, ...values }], auteur: actor?.nom });
      }
      audit(AUDIT_ACTIONS.UPDATE, { intervention: echeanceLabel(e), [mode]: `${values.date} ${values.creneau}` });
      notifyTechniciens([{ technicien_id: values.technicien_id }], `Campagne ${campagne.nom}`, () => `${echeanceLabel(e)} : intervention le ${formatDay(values.date)}.`);
      toast({ title: mode === 'modifier' ? 'Intervention modifiée' : 'Intervention planifiée', description: `${echeanceLabel(e)} · ${formatDay(values.date)}`, className: 'bg-success text-success-foreground' });
      setEditTarget(null);
      await loadData();
    } catch (error) {
      toast({ title: 'Enregistrement impossible', description: describeError(error, 'CampagneDetail'), variant: 'destructive' });
    } finally {
      setActing(false);
    }
  };
  const cancelIntervention = async (e) => {
    const ok = await confirm({
      title: "Annuler l'intervention ?",
      description: `${echeanceLabel(e)} : son planning est annulé et l'intervention revient « À planifier ».`,
      confirmLabel: "Annuler l'intervention",
      cancelLabel: 'Garder',
      destructive: true,
    });
    if (!ok) return;
    setActing(true);
    try {
      await repository.intervention({ echeance_id: e.id, action: 'deplanifier', auteur: actor?.nom });
      audit(AUDIT_ACTIONS.UPDATE, { intervention: echeanceLabel(e), annulation: 'a_planifier' });
      toast({ title: 'Intervention annulée', description: `${echeanceLabel(e)} : de nouveau à planifier.` });
      await loadData();
    } catch (error) {
      toast({ title: 'Annulation impossible', description: describeError(error, 'CampagneDetail'), variant: 'destructive' });
    } finally {
      setActing(false);
    }
  };
  const canAct = lancee && canWrite;

  // Date et créneau prévus de chaque intervention planifiée (planning 20XX ou MOBI lié).
  const plannedOf = useMemo(() => {
    const by20xx = new Map(rows20xx.map((row) => [String(row.id), { date: String(row.date_planification || '').slice(0, 10), creneau: row.creneau }]));
    const byMobi = new Map((planning.planningMobi || []).map((row) => [String(row.id), { date: String(row.date_prevue || '').slice(0, 10), creneau: row.creneau }]));
    return (e) => (e.planning_ref == null ? null : (e.cible === '20xx' ? by20xx : byMobi).get(String(e.planning_ref)) || null);
  }, [rows20xx, planning.planningMobi]);
  const visible = useMemo(() => echeances
    .filter((e) => etatFilter === ALL || progress.etats.get(e.id) === etatFilter)
    .map((e) => ({ e, prevue: plannedOf(e) }))
    // Par date prévue ; les interventions pas encore planifiées suivent, par période.
    .sort((a, b) => (a.prevue?.date || '9999').localeCompare(b.prevue?.date || '9999')
      || String(a.e.periode_debut).localeCompare(String(b.e.periode_debut))
      || String(a.e.agence_nom || '').localeCompare(String(b.e.agence_nom || ''), 'fr')), [echeances, etatFilter, progress, plannedOf]);
  const meta = CAMPAGNE_STATUT_META[campagne.statut];
  const tabCount = (brouillon ? 1 : 4) + (lancee && campagne.mode_planification === MODES.EXPLOITATION ? 1 : 0);

  return (
    <div className="space-y-6">
      <Card variant="accent">
        <CardHeader>
          <PageHeader
            icon={<Flag />}
            title={campagne.nom}
            description={campagne.description || `${(campagne.cibles || []).map((cible) => CIBLE_LABELS[cible]).join(' + ')} · ${campagne.nb_interventions} ${PERIODICITE_LABELS[campagne.periodicite].toLowerCase()}`}
            meta={(
              <>
                <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                <span>{`${formatDay(campagne.date_debut)} → ${formatDay(campagne.date_fin)}`}</span>
                <span>·</span>
                <span>{MODE_LABELS[campagne.mode_planification]}</span>
                <span>·</span>
                <span>{`${agences.length} agence(s)`}</span>
              </>
            )}
            actions={(
              <>
                <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft className="mr-1.5 h-4 w-4" /> Campagnes</Button>
                {brouillon ? (
                  <>
                    <Button type="button" variant="outline" onClick={onEdit} disabled={!canWrite || busy}><Pencil className="mr-1.5 h-4 w-4" /> Modifier</Button>
                    <Button type="button" variant="outline" onClick={remove} disabled={!canWrite || busy}><Trash2 className="mr-1.5 h-4 w-4" /> Supprimer</Button>
                    <Button type="button" onClick={launch} disabled={!canWrite || busy}>{busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Rocket className="mr-1.5 h-4 w-4" />} Lancer</Button>
                  </>
                ) : null}
                {lancee ? (
                  <>
                    <Button type="button" variant="outline" onClick={() => terminate('cloturer')} disabled={!canWrite || busy}><CheckCircle2 className="mr-1.5 h-4 w-4" /> Clôturer</Button>
                    <Button type="button" variant="outline" onClick={() => terminate('annuler')} disabled={!canWrite || busy}><Ban className="mr-1.5 h-4 w-4" /> Annuler</Button>
                  </>
                ) : null}
              </>
            )}
          />
        </CardHeader>
      </Card>

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        {/* Onglets de même largeur sur tout l'écran ; défilement horizontal sur téléphone. */}
        <TabsList className="flex h-auto w-full justify-start sm:grid" style={{ gridTemplateColumns: `repeat(${tabCount}, minmax(0, 1fr))` }}>
          {!brouillon ? <TabsTrigger value="suivi">Suivi</TabsTrigger> : null}
          {!brouillon ? <TabsTrigger value="planning">Planning</TabsTrigger> : null}
          <TabsTrigger value="couverture">Couverture des zones</TabsTrigger>
          {!brouillon ? <TabsTrigger value="interventions">Interventions</TabsTrigger> : null}
          {lancee && campagne.mode_planification === MODES.EXPLOITATION ? <TabsTrigger value="planifier">Planifier</TabsTrigger> : null}
        </TabsList>

        {!brouillon ? (
          <TabsContent value="suivi" className="space-y-6">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
              <KpiStatCard icon={ListChecks} label="À planifier" value={progress.total.a_planifier} helper="Dans une période en cours ou à venir." tone="amber" />
              <KpiStatCard icon={AlertTriangle} label="Non planifiées" value={progress.total.non_planifiee} helper="Période passée sans planning." tone="red" />
              <KpiStatCard icon={CalendarClock} label="Planifiées" value={progress.total.planifiee} helper="À réaliser." tone="blue" />
              <KpiStatCard icon={AlertTriangle} label="En retard" value={progress.total.en_retard} helper="Date passée, pas d'intervention." tone="red" />
              <KpiStatCard icon={CheckCircle2} label="Réalisées" value={progress.total.realisee} helper="Intervention enregistrée." tone="emerald" />
            </div>
            <Card>
              <CardContent className="grid gap-4 p-6 sm:grid-cols-2">
                <ProgressBar label="Planification" value={progress.tauxPlanification} />
                <ProgressBar label="Réalisation" value={progress.tauxRealisation} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2"><Users className="h-5 w-5 text-primary" /> Par technicien</CardTitle></CardHeader>
              <CardContent><CountsTable rows={progress.byTechnicien} label="Technicien" /></CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2"><MapPinned className="h-5 w-5 text-primary" /> Par agence</CardTitle></CardHeader>
              <CardContent><CountsTable rows={progress.byAgence} label="Agence" /></CardContent>
            </Card>
          </TabsContent>
        ) : null}

        {!brouillon ? (
          <TabsContent value="planning">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5 text-primary" /> Planning de la campagne</CardTitle>
                <CardDescription>Interventions planifiées sur les terminaux 20XX et MOBI, avec leur état de réalisation.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-sm" data-planning-resume>
                  {(campagne.cibles || []).includes('20xx') ? <StatusBadge tone="info">{`${boardCounts['20xx']} intervention(s) 20XX planifiée(s)`}</StatusBadge> : null}
                  {(campagne.cibles || []).includes('mobi') ? <StatusBadge tone="info">{`${boardCounts.mobi} intervention(s) MOBI planifiée(s)`}</StatusBadge> : null}
                  {restantesTotal ? <StatusBadge tone="warning">{`${restantesTotal} intervention(s) pas encore planifiée(s)`}</StatusBadge> : null}
                </div>
                <PlanningBoard
                  items={boardItems}
                  legend={PLANNING_LEGEND}
                  filters={boardFilters}
                  setFilters={setBoardFilters}
                  search={boardSearch}
                  setSearch={setBoardSearch}
                  view={boardView}
                  setView={setBoardView}
                  day={boardDay}
                  setDay={moveBoardDay}
                  techniciens={reference.techniciens}
                  agences={reference.agences}
                  showCibleFilter={(campagne.cibles || []).length > 1}
                  listView={boardList}
                  mapTitle="Interventions de la campagne"
                  mapDescription={(label) => `Agences avec une intervention de la campagne le ${label}.`}
                  mapEmpty="Aucune intervention de la campagne ce jour avec les filtres actuels."
                  emptyLabel="Aucune intervention de la campagne ce jour."
                />
              </CardContent>
            </Card>
            {restantes.length ? (
              <Card className="mt-4" data-planning-restantes>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2"><ListChecks className="h-5 w-5 text-warning" /> Pas encore planifiées</CardTitle>
                  <CardDescription>
                    {campagne.mode_planification === MODES.EXPLOITATION
                      ? "Ces agences et points de vente n'apparaissent au calendrier qu'une fois planifiés (onglet Planifier)."
                      : "Ces agences et points de vente n'apparaissent au calendrier qu'une fois planifiés par leur technicien."}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Table className="responsive-cards">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Agence</TableHead>
                        <TableHead className="text-right">20XX</TableHead>
                        <TableHead>Points de vente MOBI</TableHead>
                        <TableHead>Technicien</TableHead>
                        <TableHead className="text-right">Période passée</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {restantes.slice(0, LIST_LIMIT).map((row) => (
                        <TableRow key={row.key} data-restante={row.nom}>
                          <TableCell data-label="Agence" className="font-medium" translate="no">{row.nom}</TableCell>
                          <TableCell data-label="20XX" className="text-right">{row.t20xx || '—'}</TableCell>
                          <TableCell data-label="Points de vente MOBI" translate="no">{row.mobi.length ? row.mobi.join(', ') : '—'}</TableCell>
                          <TableCell data-label="Technicien" translate="no">{row.technicien || '—'}</TableCell>
                          <TableCell data-label="Période passée" className={`text-right ${row.depassees ? 'font-semibold text-destructive' : ''}`}>{row.depassees || '—'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  {lancee && campagne.mode_planification === MODES.EXPLOITATION && canWrite ? (
                    <Button type="button" variant="outline" onClick={() => setTab('planifier')}><CalendarClock className="mr-1.5 h-4 w-4" /> Planifier</Button>
                  ) : null}
                </CardContent>
              </Card>
            ) : null}
          </TabsContent>
        ) : null}

        <TabsContent value="couverture">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2"><MapPinned className="h-5 w-5 text-primary" /> Couverture des zones</CardTitle>
              <CardDescription>
                {zonesEnabled
                  ? "Chaque agence et point de vente du périmètre, avec la zone et le technicien qui en a la charge au démarrage."
                  : 'Zones techniciens désactivées : le technicien de chaque intervention est choisi à la planification.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {coverage.uncovered.length ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/30 bg-warning-muted p-3 text-sm text-warning-muted-foreground" data-non-couverts>
                  <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" /> {`${coverage.uncovered.length} élément(s) sans technicien : ${coverage.agencesSansZone.slice(0, 5).join(', ')}${coverage.agencesSansZone.length > 5 ? '…' : ''}`}</span>
                  {zonesEnabled ? <Button asChild size="sm" variant="outline"><Link to="/espace-exploitation/zones-techniciens">Gérer les zones</Link></Button> : null}
                </div>
              ) : coverage.rows.length ? (
                <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" /> Toutes les agences et tous les points de vente ont un technicien.</p>
              ) : null}
              {coverage.rows.length === 0 ? <EmptyState compact plain title="Aucune agence dans le périmètre" /> : (
                <Table className="responsive-cards" containerClassName="max-h-[480px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Cible</TableHead>
                      <TableHead>Agence</TableHead>
                      <TableHead>Point de vente</TableHead>
                      <TableHead>Zone</TableHead>
                      <TableHead>Technicien</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {coverage.rows.slice(0, LIST_LIMIT).map((row) => (
                      <TableRow key={`${row.cible}:${row.agence.codePDV}:${row.point?.pointVenteUid || ''}`} data-couverture={row.point?.codePointVente || row.agence.nom}>
                        <TableCell data-label="Cible">{CIBLE_LABELS[row.cible]}</TableCell>
                        <TableCell data-label="Agence" translate="no">{row.agence.nom}</TableCell>
                        <TableCell data-label="Point de vente" translate="no">{row.point?.codePointVente || '—'}</TableCell>
                        <TableCell data-label="Zone" translate="no">{row.zone_nom || '—'}</TableCell>
                        <TableCell data-label="Technicien">{row.technicien_id ? <span translate="no">{row.technicien_nom}</span> : <StatusBadge tone="warning">Sans technicien</StatusBadge>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {!brouillon ? (
          <TabsContent value="interventions">
            <Card>
              <CardHeader className="space-y-3 pb-3">
                <CardTitle className="flex items-center gap-2"><ListChecks className="h-5 w-5 text-primary" /> {`Interventions (${visible.length})`}</CardTitle>
                <div className="w-full sm:w-64">
                  <Label htmlFor="campagne-etat">État</Label>
                  <Select value={etatFilter} onValueChange={setEtatFilter}>
                    <SelectTrigger id="campagne-etat"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>Tous les états</SelectItem>
                      {Object.values(ECHEANCE_ETATS).map((value) => <SelectItem key={value} value={value}>{ECHEANCE_ETAT_META[value].label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </CardHeader>
              <CardContent>
                {visible.length === 0 ? <EmptyState compact plain title="Aucune intervention" /> : (
                  <Table className="responsive-cards" containerClassName="max-h-[560px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date prévue</TableHead>
                        <TableHead>Période</TableHead>
                        <TableHead>Cible</TableHead>
                        <TableHead>Agence / point de vente</TableHead>
                        <TableHead>Technicien</TableHead>
                        <TableHead>État</TableHead>
                        {canAct ? <TableHead className="text-right">Actions</TableHead> : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visible.slice(0, LIST_LIMIT).map(({ e, prevue }, index) => {
                        const etat = progress.etats.get(e.id);
                        return (
                          <motion.tr key={e.id} {...rowEntrance(index, { y: 8 })} className="border-b border-border" data-echeance={e.code_point_vente || e.agence_nom}>
                            <TableCell data-label="Date prévue" data-date-prevue={prevue?.date || ''}>
                              {prevue?.date
                                ? <><span className="font-medium text-foreground">{formatDay(prevue.date)}</span>{CRENEAU_LABELS[prevue.creneau] ? <span className="block text-xs text-muted-foreground">{CRENEAU_LABELS[prevue.creneau]}</span> : null}</>
                                : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell data-label="Période">{`${formatDay(e.periode_debut)} → ${formatDay(e.periode_fin)}`}{campagne.nb_interventions > 1 ? <span className="block text-xs text-muted-foreground">{`n° ${e.rang}`}</span> : null}</TableCell>
                            <TableCell data-label="Cible">{CIBLE_LABELS[e.cible]}</TableCell>
                            <TableCell data-label="Agence / point de vente"><span translate="no">{e.agence_nom}</span>{e.code_point_vente ? <span className="block text-xs text-muted-foreground" translate="no">{e.code_point_vente}</span> : null}</TableCell>
                            <TableCell data-label="Technicien"><span translate="no">{e.technicien_nom || '—'}</span></TableCell>
                            <TableCell data-label="État"><StatusBadge tone={ECHEANCE_ETAT_META[etat].tone}>{ECHEANCE_ETAT_META[etat].label}</StatusBadge></TableCell>
                            {canAct ? (
                              <TableCell data-label="Actions" className="w-px whitespace-nowrap text-right">
                                {/* Actions compactes : icônes sur une ligne, libellé en infobulle. */}
                                <div className="inline-flex items-center justify-end gap-0.5">
                                  {etat === ECHEANCE_ETATS.A_PLANIFIER || etat === ECHEANCE_ETATS.NON_PLANIFIEE ? (
                                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-primary" onClick={() => openPlan(e)} disabled={acting || campagne.date_fin < today}
                                      title="Planifier" aria-label={`Planifier ${echeanceLabel(e)}`}>
                                      <CalendarPlus className="h-4 w-4" />
                                    </Button>
                                  ) : null}
                                  {etat === ECHEANCE_ETATS.PLANIFIEE || etat === ECHEANCE_ETATS.EN_RETARD ? (
                                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => openModify(e, prevue)} disabled={acting}
                                      title="Modifier" aria-label={`Modifier ${echeanceLabel(e)}`}>
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                  ) : null}
                                  {etat !== ECHEANCE_ETATS.REALISEE && etat !== ECHEANCE_ETATS.ANNULEE ? (
                                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => setReminderTarget({ echeance: e, etat, prevue })}
                                      disabled={acting || !e.technicien_id} title={e.technicien_id ? 'Rappeler le technicien' : 'Aucun technicien pour cette intervention'} aria-label={`Rappeler ${echeanceLabel(e)}`}>
                                      <BellRing className="h-4 w-4" />
                                    </Button>
                                  ) : null}
                                  {etat === ECHEANCE_ETATS.PLANIFIEE || etat === ECHEANCE_ETATS.EN_RETARD ? (
                                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => cancelIntervention(e)} disabled={acting}
                                      title="Annuler (retour à planifier)" aria-label={`Annuler ${echeanceLabel(e)}`}>
                                      <Ban className="h-4 w-4" />
                                    </Button>
                                  ) : null}
                                </div>
                              </TableCell>
                            ) : null}
                          </motion.tr>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
                {visible.length > LIST_LIMIT ? <p className="mt-2 text-xs text-muted-foreground">{`${LIST_LIMIT} premières sur ${visible.length} : filtrez par état.`}</p> : null}
              </CardContent>
            </Card>
          </TabsContent>
        ) : null}

        {lancee && campagne.mode_planification === MODES.EXPLOITATION ? (
          <TabsContent value="planifier">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5 text-primary" /> Planifier les interventions</CardTitle>
                <CardDescription>Elles rejoignent le planning des terminaux 20XX et MOBI ; le technicien les voit dans son espace.</CardDescription>
              </CardHeader>
              <CardContent>
                <PlanningProposalEditor
                  key={aPlanifier.length}
                  echeances={aPlanifier}
                  loadExisting={repository.existingPlanning}
                  campagneFin={campagne.date_fin}
                  onValidate={validatePlanning}
                  techniciens={reference.techniciens}
                  canWrite={canWrite}
                />
              </CardContent>
            </Card>
          </TabsContent>
        ) : null}
      </Tabs>
      <InterventionEditDialog
        target={editTarget}
        campagneFin={campagne.date_fin}
        techniciens={reference.techniciens}
        saving={acting}
        onClose={() => setEditTarget(null)}
        onSubmit={submitEdit}
      />
      <CampagneReminderDialog
        target={reminderTarget}
        campagne={campagne}
        repository={repository}
        actor={actor}
        onClose={() => setReminderTarget(null)}
        onSent={() => audit(AUDIT_ACTIONS.UPDATE, { rappel: reminderTarget ? echeanceLabel(reminderTarget.echeance) : null })}
      />
    </div>
  );
};

export default CampagneDetail;
