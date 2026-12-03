import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CalendarCheck, CalendarClock, CalendarDays, CalendarPlus, CheckCircle2, Copy, Loader2, MapPinned, Pencil, XCircle } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Combobox } from '@/components/ui/Combobox';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { useToast } from '@/components/ui/use-toast';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { useFeature } from '@/hooks/useFeatureFlags';
import { usePageState } from '@/hooks/usePageState';
import { useIsPhone } from '@/hooks/useIsPhone';
import MobileDetailsList from '@/components/ui/mobile-details-list';
import { supabase } from '@/lib/supabaseClient';
import { resources } from '@/lib/resourceMode';
import { describeError, reportError } from '@/lib/errors';
import { rowEntrance } from '@/lib/rowEntrance';
import { triggerPush } from '@/lib/pushNotifications';
import { isNotifTypeEnabled, isRoleNotifEnabled } from '@/lib/notificationSettings';
import { appLocale } from '@/i18n/language';
import PlanningBoard from '@/components/planning/PlanningBoard';
import { PLANNING_LEGEND, mobiInterventionItem, mobiPlanningItem } from '@/components/planning/planningItems';
import { EMPTY_BOARD_FILTERS, filterBoardItems } from '@/lib/planningBoard';
import { INTERVENTION_TYPES, INTERVENTION_TYPE_LABELS, activePoints } from '@/features/mobi/mobiMaintenanceModel';
import {
  CRENEAUX, CRENEAU_LABELS, PLANNING_ETAT_META, PLANNING_STATUTS,
  addDays, copyPreviousPlanning, localDate, periodBounds, planningError, planningEtat, planningRows, previousBounds, sortPlanning,
} from '@/features/mobi/mobiPlanningModel';
import { createMobiMaintenanceRepository, isMobiMaintenanceNotInstalledError } from '@/features/mobi/mobiMaintenanceRepository';
import { createZonesRepository } from '@/features/zones/zonesRepository';

const ALL = '__all__';
const technicienLabel = (technicien) => [technicien?.prenom, technicien?.nom].filter(Boolean).join(' ') || technicien?.matricule || '';
const formatDay = (value) => {
  const [y, m, d] = String(value || '').slice(0, 10).split('-').map(Number);
  if (!y) return '—';
  return new Date(y, m - 1, d).toLocaleDateString(appLocale(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
};
const EMPTY_DRAFT = { id: null, pointUids: [], date: '', creneau: CRENEAUX.MATIN, type: INTERVENTION_TYPES.PREVENTIVE, technicienId: '', notes: '' };

// ── Fenêtre : planifier (plusieurs points de vente) ou modifier (un seul) ────
const PlanningDialog = ({ draft, setDraft, onClose, onSave, saving, points, techniciens, existing, zoneHint, onCancelPlanning = null }) => {
  const editing = Boolean(draft?.id);
  const selected = points.filter((point) => draft?.pointUids.includes(point.pointVenteUid));
  const error = draft ? planningError({ ...draft, points: selected }, { existing }) : null;
  const set = (patch) => setDraft((current) => ({ ...current, ...patch }));
  return (
    <Dialog open={Boolean(draft)} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Modifier l'intervention planifiée" : 'Planifier une intervention MOBI'}</DialogTitle>
          <DialogDescription>{editing ? 'Le technicien voit la modification dans son espace.' : 'Une intervention par point de vente choisi, le même jour, avec le même technicien.'}</DialogDescription>
        </DialogHeader>
        {draft ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="mobi-plan-points">Points de vente</Label>
              <Combobox
                id="mobi-plan-points"
                multi={!editing}
                modal
                options={points.map((point) => ({ value: point.pointVenteUid, label: `${point.codePointVente} · ${point.agenceNom} · ${point.terminalReference}` }))}
                value={editing ? draft.pointUids[0] : draft.pointUids}
                onSelect={(value) => set({ pointUids: Array.isArray(value) ? value.filter((item) => item !== ALL) : [value] })}
                placeholder="Choisir des points de vente"
                searchPlaceholder="Code, agence ou terminal..."
                emptyText="Aucun point de vente actif."
                disabled={saving || editing}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="mobi-plan-date">Date</Label>
                <Input id="mobi-plan-date" type="date" min={localDate()} value={draft.date} onChange={(event) => set({ date: event.target.value })} disabled={saving} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mobi-plan-creneau">Créneau</Label>
                <Select value={draft.creneau} onValueChange={(creneau) => set({ creneau })} disabled={saving}>
                  <SelectTrigger id="mobi-plan-creneau"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.values(CRENEAUX).map((value) => <SelectItem key={value} value={value}>{CRENEAU_LABELS[value]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mobi-plan-type">Type</Label>
              <Select value={draft.type} onValueChange={(type) => set({ type })} disabled={saving}>
                <SelectTrigger id="mobi-plan-type"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.values(INTERVENTION_TYPES).map((value) => <SelectItem key={value} value={value}>{INTERVENTION_TYPE_LABELS[value]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mobi-plan-technicien">Technicien</Label>
              <Combobox
                id="mobi-plan-technicien"
                modal
                options={techniciens.map((technicien) => ({ value: String(technicien.id), label: technicienLabel(technicien) }))}
                value={draft.technicienId}
                onSelect={(technicienId) => set({ technicienId })}
                placeholder="Choisir le technicien"
                searchPlaceholder="Nom ou matricule..."
                emptyText="Aucun technicien."
                disabled={saving}
              />
              {zoneHint ? <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><MapPinned className="h-3.5 w-3.5 text-primary" /> {zoneHint}</p> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mobi-plan-notes">Consignes</Label>
              <Textarea id="mobi-plan-notes" rows={2} value={draft.notes} onChange={(event) => set({ notes: event.target.value })} disabled={saving} />
            </div>
            {error && selected.length && draft.date && draft.technicienId ? <p className="text-sm text-destructive">{error}</p> : null}
          </div>
        ) : null}
        <DialogFooter>
          {onCancelPlanning ? (
            <Button type="button" variant="ghost" className="mr-auto text-destructive hover:text-destructive" onClick={onCancelPlanning} disabled={saving}>
              <XCircle className="mr-2 h-4 w-4" /> Annuler l'intervention
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Annuler</Button>
          <Button type="button" onClick={() => onSave(selected)} disabled={saving || Boolean(error)}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CalendarCheck className="mr-2 h-4 w-4" />}
            {editing ? 'Enregistrer' : selected.length > 1 ? `Planifier ${selected.length} interventions` : 'Planifier'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const normAgence = (value) => String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Terminaux MOBI → Planification : interventions prévues sur les points de vente Mobi (date,
 * créneau, technicien), en calendrier (mois, semaine), sur la carte ou en liste, avec les mêmes
 * options que la Planification 20XX ; le technicien les réalise depuis son espace.
 * @param agenceNom    limite le planning (et le formulaire) aux points de vente d'une agence (chef d'agence)
 * @param technicienId limite le planning aux interventions d'un technicien (espace technicien)
 * @param onItemOpen   (ligne) => action au clic sur une intervention planifiée, en lecture seule
 * @param agenceNoms   limite le planning aux agences d'un périmètre (secteur, région), en lecture seule
 * @param supervision  lecture seule d'un périmètre (chef de secteur, directeur) : aucun ajout
 */
const PlanificationMobi = ({ canWrite = false, actor, agenceNom = null, technicienId = null, onItemOpen = null, agenceNoms = null, supervision = false }) => {
  const isPhone = useIsPhone();
  const scoped = Boolean(agenceNom || technicienId != null || supervision);
  const perimetreKey = Array.isArray(agenceNoms) ? agenceNoms.map(normAgence).sort().join('|') : '';
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const zonesEnabled = useFeature('zones-techniciens');
  const repository = useMemo(() => createMobiMaintenanceRepository(supabase), []);
  const zonesRepository = useMemo(() => createZonesRepository(supabase), []);
  const today = localDate();
  const [view, setView] = usePageState('mobi-planning', 'view', 'month');
  const [day, setDay] = useState(today);
  const [filters, setFilters] = useState(EMPTY_BOARD_FILTERS);
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);
  // Interventions faites hors planning : affichées « réalisées », en lecture.
  const [unplanned, setUnplanned] = useState([]);
  const [reference, setReference] = useState({ points: [], techniciens: [], agences: [] });
  const [loaded, setLoaded] = useState(false);
  const [notInstalled, setNotInstalled] = useState(false);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [copying, setCopying] = useState(false);
  const [zoneHint, setZoneHint] = useState('');
  const bounds = useMemo(() => periodBounds(view, day), [view, day]);

  const loadReference = useCallback(async () => {
    try {
      const [points, techniciens, agences] = await Promise.all([repository.listActivePoints(), repository.listTechniciens(), repository.listAgences()]);
      setReference({ points: activePoints(points), techniciens: techniciens || [], agences: agences || [] });
    } catch (error) {
      reportError(error, { where: 'PlanificationMobi' });
    }
  }, [repository]);
  useEffect(() => { loadReference(); }, [loadReference]);

  // Périmètre affiché : une agence, un ensemble d'agences, ou tout.
  const inScope = (row) => {
    if (agenceNom) return normAgence(row.agence_nom) === normAgence(agenceNom);
    if (Array.isArray(agenceNoms)) return agenceNoms.some((nom) => normAgence(nom) === normAgence(row.agence_nom));
    return true;
  };

  useLiveRefresh('mobi-planning', [{
    key: 'planning',
    tables: ['mobi_planning'],
    load: async () => {
      try {
        const loadedRows = await repository.listPlanning({ from: bounds.from, to: bounds.to, technicienId }) || [];
        setRows(loadedRows.filter(inScope));
        setNotInstalled(false);
      } catch (error) {
        if (isMobiMaintenanceNotInstalledError(error)) setNotInstalled(true);
        else reportError(error, { where: 'PlanificationMobi' });
      } finally {
        setLoaded(true);
      }
    },
  }, {
    // Interventions faites hors planning : elles changent peu, relues à un rythme espacé (mode de
    // ressources), et aussitôt à chaque changement de période ou de périmètre.
    key: 'hors-planning',
    minInterval: resources.blockedDevices,
    load: async () => {
      try {
        setUnplanned((await repository.listUnplannedInterventions({ from: bounds.from, to: bounds.to, technicienId }) || []).filter(inScope));
      } catch (error) {
        if (!isMobiMaintenanceNotInstalledError(error)) reportError(error, { where: 'PlanificationMobi.interventions' });
      }
    },
  }], { resetKey: `${bounds.from}:${bounds.to}:${agenceNom || ''}:${technicienId ?? ''}:${perimetreKey}` });

  // Technicien de la zone (Zones techniciens) proposé quand les points de vente sont d'une même agence.
  const draftAgences = useMemo(() => {
    if (!draft) return [];
    return [...new Set(reference.points.filter((point) => draft.pointUids.includes(point.pointVenteUid)).map((point) => point.agenceNom))];
  }, [draft, reference.points]);
  useEffect(() => {
    setZoneHint('');
    if (!zonesEnabled || draftAgences.length !== 1 || draft?.id) return undefined;
    let active = true;
    zonesRepository.zoneOfAgence(draftAgences[0]).then((info) => {
      if (!active || !info?.responsable) return;
      setZoneHint(`Zone ${info.zone.nom} : ${info.responsable.technicien_nom || 'technicien en charge'}`);
      setDraft((current) => (current && !current.technicienId ? { ...current, technicienId: String(info.responsable.technicien_id) } : current));
    }).catch(() => {});
    return () => { active = false; };
  }, [zonesEnabled, draftAgences.join('|'), draft?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => [
    ...rows.map((row) => mobiPlanningItem(row, today)),
    ...unplanned.map((row) => mobiInterventionItem(row)),
  ], [rows, unplanned, today]);
  // Compteurs par état (interventions hors planning comprises, comptées « réalisées »).
  const summary = useMemo(() => filterBoardItems(items, filters, search).reduce((acc, item) => {
    acc[item.etat] = (acc[item.etat] || 0) + 1;
    return acc;
  }, { a_venir: 0, aujourdhui: 0, en_retard: 0, realisee: 0, annulee: 0 }), [items, filters, search]);

  const openCreate = (date) => setDraft({ ...EMPTY_DRAFT, date: date < today ? addDays(today, 1) : date });
  const openEdit = (row) => setDraft({ id: row.id, pointUids: [row.point_vente_uid], date: String(row.date_prevue).slice(0, 10), creneau: row.creneau, type: row.type, technicienId: String(row.technicien_id), notes: row.notes || '' });

  const notify = (technicienId, title, body) => {
    if (!isNotifTypeEnabled('intervention_assignee') || !isRoleNotifEnabled('technicien')) return;
    triggerPush({ role: 'technicien', user_id: String(technicienId) }, { title, body, url: '/espace-technicien' });
  };

  const save = async (selected) => {
    if (!canWrite || !draft) return;
    const technicien = reference.techniciens.find((row) => String(row.id) === String(draft.technicienId));
    setSaving(true);
    try {
      if (draft.id) {
        const [row] = planningRows({ ...draft, points: selected }, { technicien, auteur: actor?.nom });
        await repository.updatePlanning(draft.id, { date_prevue: row.date_prevue, creneau: row.creneau, type: row.type, technicien_id: row.technicien_id, technicien_nom: row.technicien_nom, notes: row.notes, maj_par_nom: row.maj_par_nom });
        notify(draft.technicienId, 'Intervention MOBI modifiée', `${selected[0]?.codePointVente} · ${formatDay(draft.date)} (${CRENEAU_LABELS[draft.creneau]})`);
        toast({ title: 'Intervention modifiée' });
      } else {
        const created = await repository.createPlanning(planningRows({ ...draft, points: selected }, { technicien, auteur: actor?.nom }));
        notify(draft.technicienId, 'Interventions MOBI planifiées', `${created?.length || selected.length} point(s) de vente · ${formatDay(draft.date)} (${CRENEAU_LABELS[draft.creneau]})`);
        toast({ title: 'Interventions planifiées', description: `${selected.length} point(s) de vente · ${formatDay(draft.date)}`, className: 'bg-success text-success-foreground' });
      }
      setDraft(null);
    } catch (error) {
      toast({ title: 'Échec', description: describeError(error, 'PlanificationMobi'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const cancel = async (row) => {
    const ok = await confirm({
      title: 'Annuler cette intervention ?',
      description: `${row.code_point_vente} · ${formatDay(row.date_prevue)}. Elle reste visible comme annulée.`,
      confirmLabel: "Annuler l'intervention",
      destructive: true,
    });
    if (!ok) return;
    setBusyId(row.id);
    try {
      await repository.cancelPlanning(row.id, actor?.nom);
      notify(row.technicien_id, 'Intervention MOBI annulée', `${row.code_point_vente} · ${formatDay(row.date_prevue)}`);
      toast({ title: 'Intervention annulée' });
    } catch (error) {
      toast({ title: 'Échec', description: describeError(error, 'PlanificationMobi'), variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  // Copier la semaine ou le mois précédent vers la période affichée (filtres appliqués).
  const copyPrevious = async (period) => {
    if (!canWrite) return;
    setCopying(true);
    try {
      const source = previousBounds(period, day);
      const sourceItems = (await repository.listPlanning({ from: source.from, to: source.to }) || []).map((row) => mobiPlanningItem(row, today));
      const sourceRows = filterBoardItems(sourceItems, filters, search).map((item) => item.raw);
      const { rows: copies, ignorees } = copyPreviousPlanning(sourceRows, { view: period, day, existing: rows, today, auteur: actor?.nom });
      if (!copies.length) {
        const empty = period === 'month' ? 'Aucune intervention le mois précédent.' : 'Aucune intervention la semaine précédente.';
        toast({ title: 'Copie non effectuée', description: sourceRows.length ? 'Dates passées ou points de vente déjà planifiés.' : empty, variant: 'destructive' });
        return;
      }
      await repository.createPlanning(copies);
      toast({
        title: 'Planning copié',
        description: ignorees ? `${copies.length} intervention(s) copiée(s), ${ignorees} ignorée(s).` : `${copies.length} intervention(s) copiée(s).`,
        className: 'bg-success text-success-foreground',
      });
    } catch (error) {
      toast({ title: 'Erreur de copie', description: describeError(error, 'PlanificationMobi'), variant: 'destructive' });
    } finally {
      setCopying(false);
    }
  };

  if (notInstalled) {
    return <Card><CardContent className="p-6"><EmptyState compact title="Planification MOBI non installée" description="Appliquez la migration 202612011200_mobi_maintenance.sql." /></CardContent></Card>;
  }

  // Lignes de la liste : planning trié ; une intervention hors planning est présentée comme réalisée.
  const listRows = (visibleItems) => sortPlanning(visibleItems.map((item) => (item.raw?.horsPlanning
    ? { ...item.raw, id: item.key, date_prevue: item.date, creneau: item.creneau, statut: PLANNING_STATUTS.REALISEE, notes: 'Hors planning' }
    : item.raw)), today);
  const rowActions = (row) => (
    <div className="inline-flex gap-1">
      <Button type="button" size="icon" variant="ghost" aria-label={`Modifier ${row.code_point_vente}`} disabled={!canWrite} onClick={() => openEdit(row)}><Pencil className="h-4 w-4" /></Button>
      <Button type="button" size="icon" variant="ghost" aria-label={`Annuler ${row.code_point_vente}`} disabled={!canWrite || busyId === row.id} onClick={() => cancel(row)}>
        {busyId === row.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
      </Button>
    </div>
  );
  const listView = (visibleItems) => (visibleItems.length === 0 ? <EmptyState compact plain icon={CalendarDays} title="Aucune intervention sur cette période" /> : isPhone ? (
    // Téléphone : une ligne par intervention (date · point de vente, créneau, état), détails à déplier.
    <MobileDetailsList
      data-planning-mobi-mobile
      items={listRows(visibleItems)}
      getKey={(row) => row.id}
      title={(row) => <span>{formatDay(row.date_prevue)} · <span translate="no">{row.code_point_vente}</span></span>}
      status={(row) => { const etat = planningEtat(row, today); return { label: PLANNING_ETAT_META[etat].label, tone: PLANNING_ETAT_META[etat].tone }; }}
      date={(row) => CRENEAU_LABELS[row.creneau]}
      details={(row) => [
        ['Agence', <span key="a" translate="no">{row.agence_nom}</span>],
        ['Terminal', <span key="t" translate="no">{row.terminal_reference}</span>],
        ['Type', INTERVENTION_TYPE_LABELS[row.type]],
        ['Technicien', <span key="n" translate="no">{row.technicien_nom || row.technicien_id}</span>],
        ['Notes', row.notes || null],
        row.statut === PLANNING_STATUTS.PLANIFIEE && canWrite ? ['Actions', rowActions(row)] : null,
      ].filter(Boolean)}
    />
  ) : (
    <Table className="responsive-cards">
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Point de vente</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Technicien</TableHead>
          <TableHead>État</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {listRows(visibleItems).map((row, index) => {
          const etat = planningEtat(row, today);
          const open = row.statut === PLANNING_STATUTS.PLANIFIEE;
          return (
            <motion.tr key={row.id} {...rowEntrance(index, { y: 8 })} className="border-b border-border" data-planning={row.code_point_vente}>
              <TableCell data-label="Date">{formatDay(row.date_prevue)}<span className="block text-xs text-muted-foreground">{CRENEAU_LABELS[row.creneau]}</span></TableCell>
              <TableCell data-label="Point de vente">
                <span className="font-medium" translate="no">{row.code_point_vente}</span> · <span translate="no">{row.agence_nom}</span>
                <span className="block text-xs text-muted-foreground" translate="no">{row.terminal_reference}</span>
                {row.notes ? <span className="block text-xs text-muted-foreground">{row.notes}</span> : null}
              </TableCell>
              <TableCell data-label="Type">{INTERVENTION_TYPE_LABELS[row.type]}</TableCell>
              <TableCell data-label="Technicien"><span translate="no">{row.technicien_nom || row.technicien_id}</span></TableCell>
              <TableCell data-label="État"><StatusBadge tone={PLANNING_ETAT_META[etat].tone}>{PLANNING_ETAT_META[etat].label}</StatusBadge></TableCell>
              <TableCell data-label="" className="text-right">
                {open ? rowActions(row) : null}
              </TableCell>
            </motion.tr>
          );
        })}
      </TableBody>
    </Table>
  ));

  // Points de vente proposés au formulaire : ceux de l'agence quand le planning lui est limité.
  const formPoints = agenceNom ? reference.points.filter((point) => normAgence(point.agenceNom) === normAgence(agenceNom)) : reference.points;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiStatCard icon={CalendarClock} label="À venir" value={summary.a_venir} helper="Interventions planifiées." tone="blue" />
        <KpiStatCard icon={CalendarDays} label="Aujourd'hui" value={summary.aujourdhui} helper="Prévues aujourd'hui." tone="primary" />
        <KpiStatCard icon={AlertTriangle} label="En retard" value={summary.en_retard} helper="Date passée, pas encore réalisées." tone="red" />
        <KpiStatCard icon={CheckCircle2} label="Réalisées" value={summary.realisee} helper="Sur la période affichée." tone="emerald" />
      </div>

      <Card variant="accent">
        <CardHeader className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="flex min-w-0 items-center gap-2 text-primary">
                <CalendarDays className="h-5 w-5 shrink-0" />
                {agenceNom ? <span>Planification des interventions MOBI - <span translate="no">{agenceNom}</span></span> : 'Planification des interventions MOBI'}
              </CardTitle>
              {scoped && !(agenceNom && canWrite) ? null : (
                <Button type="button" className="shrink-0" onClick={() => openCreate(addDays(today, 1))} disabled={!canWrite} title="Planifier une intervention">
                  <CalendarPlus className="h-4 w-4 sm:mr-2" /><span className="sr-only sm:not-sr-only">Planifier une intervention</span>
                </Button>
              )}
            </div>
              <CardDescription>
                {agenceNom
                  ? <>Interventions prévues sur les points de vente Mobi de <span translate="no">{agenceNom}</span> : le technicien les réalise sur place.</>
                  : supervision
                    ? 'Interventions MOBI prévues dans votre périmètre, avec leur technicien et leur état.'
                    : technicienId != null
                    ? 'Vos interventions MOBI planifiées ; cliquez sur une intervention à venir pour la réaliser.'
                    : 'Le technicien voit ses interventions dans son espace et les réalise depuis son planning.'}
              </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <PlanningBoard
            items={items}
            legend={PLANNING_LEGEND}
            filters={filters}
            setFilters={setFilters}
            search={search}
            setSearch={setSearch}
            view={view}
            setView={setView}
            day={day}
            setDay={setDay}
            techniciens={reference.techniciens}
            agences={reference.agences}
            loading={!loaded}
            listView={listView}
            onItemClick={canWrite ? (item) => openEdit(item.raw) : onItemOpen ? (item) => onItemOpen(item.raw) : null}
            hideMap={Boolean(agenceNom)}
            filterKeys={technicienId != null ? ['region', 'agence', 'pointVente', 'creneau', 'etat'] : agenceNom ? ['pointVente', 'technicien', 'creneau', 'etat'] : supervision ? ['region', 'agence', 'pointVente', 'technicien', 'creneau', 'etat'] : null}
            onAdd={canWrite ? openCreate : null}
            mapTitle="Points de vente Mobi planifiés"
            mapDescription={(label) => `Agences des points de vente Mobi avec une intervention le ${label}.`}
            mapEmpty="Aucune intervention MOBI ce jour avec les filtres actuels."
            emptyLabel="Aucune intervention MOBI ce jour."
            toolbarExtra={canWrite ? (
              <>
                <Button type="button" size="sm" variant="ghost" className="h-7 rounded-none px-2 text-xs" onClick={() => copyPrevious('week')} disabled={copying} title="Copier le planning de la semaine précédente">
                  <Copy className="h-4 w-4" /><span className="ml-1.5">Sem.</span><span className="sr-only sm:not-sr-only">&nbsp;précéd.</span>
                </Button>
                <Button type="button" size="sm" variant="ghost" className="h-7 rounded-none px-2 text-xs" onClick={() => copyPrevious('month')} disabled={copying} title="Copier le planning du mois précédent">
                  <Copy className="h-4 w-4" /><span className="ml-1.5">Mois</span><span className="sr-only sm:not-sr-only">&nbsp;précéd.</span>
                </Button>
              </>
            ) : null}
          />
        </CardContent>
      </Card>

      <PlanningDialog
        draft={draft}
        setDraft={setDraft}
        onClose={() => setDraft(null)}
        onSave={save}
        saving={saving}
        points={draft?.id ? [...formPoints, ...rows.filter((row) => row.id === draft.id).map((row) => ({ pointVenteUid: row.point_vente_uid, codePointVente: row.code_point_vente, agenceNom: row.agence_nom, terminalReference: row.terminal_reference, region: row.region }))].filter((point, index, list) => list.findIndex((other) => other.pointVenteUid === point.pointVenteUid) === index) : formPoints}
        techniciens={reference.techniciens}
        existing={rows}
        zoneHint={zoneHint}
        onCancelPlanning={draft?.id && canWrite ? () => { const row = rows.find((item) => item.id === draft.id); setDraft(null); if (row) cancel(row); } : null}
      />
    </div>
  );
};

export default PlanificationMobi;
