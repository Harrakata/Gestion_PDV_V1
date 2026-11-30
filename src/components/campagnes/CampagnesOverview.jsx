import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CalendarClock, CalendarDays, CheckCircle2, Flag, ListChecks, Loader2, Megaphone } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { usePageState } from '@/hooks/usePageState';
import { rowEntrance } from '@/lib/rowEntrance';
import { cn } from '@/lib/utils';
import { buildMaintenancePlanningRows } from '@/lib/maintenancePlanning';
import { EMPTY_BOARD_FILTERS, campagneSeries } from '@/lib/planningBoard';
import {
  CAMPAGNE_STATUTS, CAMPAGNE_STATUT_META, CIBLE_LABELS, MODE_LABELS, PERIODICITE_LABELS, campaignHealth, campaignProgress, todayKey,
} from '@/features/campagnes/campagnesModel';
import { ProgressBar } from '@/components/campagnes/CampagneDetail';
import { formatDay } from '@/components/campagnes/PlanningProposalEditor';
import PlanningBoard from '@/components/planning/PlanningBoard';
import { PLANNING_LEGEND, SERIE_BARS, maintenancePlanningItem, mobiPlanningItem } from '@/components/planning/planningItems';

const ALL = '__all__';
const LIST_LIMIT = 300;
const BOARD_ETAT_LABELS = Object.fromEntries(PLANNING_LEGEND.map((entry) => [entry.etat, entry.label]));
const BOARD_ETAT_TONES = { a_venir: 'info', aujourdhui: 'info', en_retard: 'danger', realisee: 'success', annulee: 'neutral' };

/** Petite barre d'avancement (tableau des campagnes). */
const MiniBar = ({ label, value, barClassName }) => (
  <div className="w-full min-w-[8rem] max-w-[11rem]">
    <div className="flex justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold text-foreground">{`${value} %`}</span>
    </div>
    <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', barClassName)} style={{ width: `${value}%` }} /></div>
  </div>
);

/**
 * Vue d'ensemble des campagnes : KPI globaux, état de suivi et avancement de chaque campagne,
 * planning global (toutes campagnes, 20XX et MOBI).
 * @param data { echeances, planning20xx, planningMobi, interventions, terminaux } (repository.overview)
 */
const CampagnesOverview = ({ campagnes = [], data, loading, reference, onOpen }) => {
  const [tab, setTab] = usePageState('campagnes', 'vue', 'suivi');
  const today = todayKey();
  const byId = useMemo(() => new Map(campagnes.map((row) => [String(row.id), row])), [campagnes]);

  // ── Avancement ──
  const rows20xx = useMemo(() => {
    const terminauxById = Object.fromEntries((data.terminaux || []).map((terminal) => [String(terminal.id), terminal]));
    return buildMaintenancePlanningRows({ planningEntries: data.planning20xx, terminauxById, interventions: data.interventions });
  }, [data]);
  const context = useMemo(() => ({
    today,
    planning20xx: new Map(rows20xx.map((row) => [String(row.id), row.executionStatus])),
    planningMobi: new Map((data.planningMobi || []).map((row) => [String(row.id), row])),
  }), [rows20xx, data.planningMobi, today]);
  const progressById = useMemo(() => {
    const groups = new Map();
    (data.echeances || []).forEach((e) => {
      const key = String(e.campagne_id);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    });
    return new Map(campagnes.map((row) => [String(row.id), campaignProgress(groups.get(String(row.id)) || [], context)]));
  }, [campagnes, data.echeances, context]);
  // Global : campagnes lancées ou clôturées (une campagne annulée ne compte plus).
  const global = useMemo(() => {
    const kept = new Set(campagnes.filter((row) => row.statut === CAMPAGNE_STATUTS.LANCEE || row.statut === CAMPAGNE_STATUTS.CLOTUREE).map((row) => String(row.id)));
    return campaignProgress((data.echeances || []).filter((e) => kept.has(String(e.campagne_id))), context);
  }, [campagnes, data.echeances, context]);
  const counts = useMemo(() => campagnes.reduce((acc, row) => ({ ...acc, [row.statut]: (acc[row.statut] || 0) + 1 }), {}), [campagnes]);
  const healthCounts = useMemo(() => {
    const result = {};
    campagnes.filter((row) => row.statut === CAMPAGNE_STATUTS.LANCEE).forEach((row) => {
      const { key } = campaignHealth(row, progressById.get(String(row.id)));
      result[key] = (result[key] || 0) + 1;
    });
    return result;
  }, [campagnes, progressById]);
  const utiles = global.total.total - global.total.annulee;

  // ── Planning global ──
  const [campagneFilter, setCampagneFilter] = usePageState('campagnes', 'planning-campagne', ALL);
  const [boardView, setBoardView] = useState('month');
  const [boardDay, setBoardDay] = useState(today);
  const [boardFilters, setBoardFilters] = useState(EMPTY_BOARD_FILTERS);
  const [boardSearch, setBoardSearch] = useState('');
  const boardMoved = useRef(false);
  const moveBoardDay = (day) => { boardMoved.current = true; setBoardDay(day); };
  // Couleur de chaque campagne lancée (ordre de début), stable quels que soient les filtres.
  const planningCampagnes = useMemo(() => campagnes
    .filter((row) => row.statut !== CAMPAGNE_STATUTS.BROUILLON)
    .sort((a, b) => String(a.date_debut).localeCompare(String(b.date_debut)) || String(a.nom).localeCompare(String(b.nom), 'fr')), [campagnes]);
  const serieOf = useMemo(() => campagneSeries(campagnes), [campagnes]);
  const allItems = useMemo(() => {
    const withCampaign = (item, campagneId) => {
      const campagne = byId.get(String(campagneId));
      return {
        ...item, campagneId: String(campagneId), campagneNom: campagne?.nom || '', recherche: `${item.recherche} ${campagne?.nom || ''}`, editable: Boolean(campagne),
        serie: campagne ? { label: campagne.nom, bar: serieOf.get(String(campagneId)) || SERIE_BARS[0] } : undefined,
      };
    };
    return [
      ...rows20xx.map((row) => withCampaign(maintenancePlanningItem(row, today), row.campagne_id)),
      ...(data.planningMobi || []).map((row) => withCampaign(mobiPlanningItem(row, today), row.campagne_id)),
    ];
  }, [rows20xx, data.planningMobi, byId, serieOf, today]);
  const countByCampagne = useMemo(() => allItems.reduce((acc, item) => ({ ...acc, [item.campagneId]: (acc[item.campagneId] || 0) + 1 }), {}), [allItems]);
  const boardItems = useMemo(() => (campagneFilter === ALL ? allItems : allItems.filter((item) => item.campagneId === campagneFilter)), [allItems, campagneFilter]);
  // Tant que l'utilisateur n'a pas navigué, le calendrier s'ouvre sur la prochaine intervention.
  useEffect(() => {
    if (boardMoved.current || !boardItems.length) return;
    const dates = boardItems.filter((item) => item.etat !== 'annulee').map((item) => item.date).sort();
    const next = dates.find((date) => date >= today) || dates[dates.length - 1];
    if (next) setBoardDay(next);
  }, [boardItems, today]);

  const boardList = (visibleItems) => (visibleItems.length === 0 ? <EmptyState compact plain icon={CalendarDays} title="Aucune intervention sur cette période" /> : (
    <Table className="responsive-cards">
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Campagne</TableHead>
          <TableHead>Terminaux</TableHead>
          <TableHead>Agence / point de vente</TableHead>
          <TableHead>Technicien</TableHead>
          <TableHead>État</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...visibleItems].sort((a, b) => a.date.localeCompare(b.date) || String(a.titre).localeCompare(String(b.titre), 'fr')).slice(0, LIST_LIMIT).map((item) => (
          <TableRow key={item.key} className="cursor-pointer hover:bg-muted/40" onClick={() => onOpen(item.campagneId)} data-planning-global={item.titre}>
            <TableCell data-label="Date">{formatDay(item.date)}</TableCell>
            <TableCell data-label="Campagne" className="font-medium text-primary">
              <span className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.serie?.bar || 'bg-muted-foreground'}`} aria-hidden="true" /><span translate="no">{item.campagneNom}</span></span>
            </TableCell>
            <TableCell data-label="Terminaux">{CIBLE_LABELS[item.cible]}</TableCell>
            <TableCell data-label="Agence / point de vente" translate="no">{item.titre}</TableCell>
            <TableCell data-label="Technicien" translate="no">{item.technicienNom || '—'}</TableCell>
            <TableCell data-label="État"><StatusBadge tone={BOARD_ETAT_TONES[item.etat] || 'neutral'}>{BOARD_ETAT_LABELS[item.etat] || item.etat}</StatusBadge></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ));

  return (
    <Tabs value={tab} onValueChange={setTab} className="space-y-4">
      <TabsList className="grid h-auto w-full grid-cols-2">
        <TabsTrigger value="suivi">Suivi</TabsTrigger>
        <TabsTrigger value="planning">Planning global</TabsTrigger>
      </TabsList>

      <TabsContent value="suivi" className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6" data-kpi-global>
          <KpiStatCard icon={Flag} label="Campagnes en cours" value={counts.lancee || 0} helper={`${counts.brouillon || 0} brouillon(s) · ${counts.cloturee || 0} clôturée(s)`} tone="blue" />
          <KpiStatCard icon={Megaphone} label="Interventions" value={utiles} helper="Dues sur les campagnes lancées ou clôturées." tone="blue" />
          <KpiStatCard icon={ListChecks} label="À planifier" value={global.total.a_planifier + global.total.non_planifiee} helper={global.total.non_planifiee ? `Dont ${global.total.non_planifiee} hors délai.` : 'Dans une période en cours ou à venir.'} tone="amber" />
          <KpiStatCard icon={CalendarClock} label="Planifiées" value={global.total.planifiee} helper="À réaliser." tone="blue" />
          <KpiStatCard icon={AlertTriangle} label="En retard" value={global.total.en_retard} helper="Date passée, pas d'intervention." tone="red" />
          <KpiStatCard icon={CheckCircle2} label="Réalisées" value={global.total.realisee} helper="Intervention enregistrée." tone="emerald" />
        </div>

        <Card>
          <CardContent className="grid gap-4 p-6 md:grid-cols-3">
            <ProgressBar label="Planification (toutes campagnes)" value={global.tauxPlanification} />
            <ProgressBar label="Réalisation (toutes campagnes)" value={global.tauxRealisation} />
            <div className="flex flex-wrap items-center gap-2 text-sm" data-sante-globale>
              {healthCounts.en_retard ? <StatusBadge tone="danger">{`${healthCounts.en_retard} en retard`}</StatusBadge> : null}
              {healthCounts.a_planifier ? <StatusBadge tone="warning">{`${healthCounts.a_planifier} à planifier`}</StatusBadge> : null}
              {healthCounts.dans_les_temps ? <StatusBadge tone="info">{`${healthCounts.dans_les_temps} dans les temps`}</StatusBadge> : null}
              {healthCounts.realisee ? <StatusBadge tone="success">{`${healthCounts.realisee} réalisée(s)`}</StatusBadge> : null}
              {!counts.lancee ? <span className="text-muted-foreground">Aucune campagne en cours.</span> : null}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle>Campagnes</CardTitle>
            <CardDescription>Ouvrez une campagne pour vérifier la couverture des zones, la lancer, la planifier et suivre son avancement.</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
              : campagnes.length === 0 ? <EmptyState compact plain icon={Megaphone} title="Aucune campagne" /> : (
                <Table className="responsive-cards">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Campagne</TableHead>
                      <TableHead>Période</TableHead>
                      <TableHead>Terminaux</TableHead>
                      <TableHead>Avancement</TableHead>
                      <TableHead>À suivre</TableHead>
                      <TableHead>État de suivi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {campagnes.map((row, index) => {
                      const progress = progressById.get(String(row.id));
                      const health = campaignHealth(row, progress);
                      const t = progress.total;
                      const total = t.total - t.annulee;
                      const statut = CAMPAGNE_STATUT_META[row.statut];
                      const aPlanifier = t.a_planifier + t.non_planifiee;
                      return (
                        <motion.tr key={row.id} {...rowEntrance(index, { y: 8 })} className="cursor-pointer border-b border-border hover:bg-muted/40" data-campagne={row.nom} onClick={() => onOpen(row.id)}>
                          <TableCell data-label="Campagne">
                            <button type="button" className="font-medium text-primary hover:underline" onClick={() => onOpen(row.id)}>{row.nom}</button>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              <StatusBadge tone={statut.tone}>{statut.label}</StatusBadge>
                              <span>{MODE_LABELS[row.mode_planification]}</span>
                            </span>
                          </TableCell>
                          <TableCell data-label="Période">{`${formatDay(row.date_debut)} → ${formatDay(row.date_fin)}`}</TableCell>
                          <TableCell data-label="Terminaux">
                            <span className="block">{(row.cibles || []).map((cible) => CIBLE_LABELS[cible]).join(', ')}</span>
                            <span className="block text-xs text-muted-foreground">{`${row.nb_interventions} · ${PERIODICITE_LABELS[row.periodicite]}`}</span>
                          </TableCell>
                          <TableCell data-label="Avancement" data-avancement-campagne={`${progress.tauxPlanification}/${progress.tauxRealisation}`}>
                            {row.statut === CAMPAGNE_STATUTS.BROUILLON || !total ? <span className="text-muted-foreground">—</span> : (
                              <div className="space-y-1.5">
                                <MiniBar label="Planifiées" value={progress.tauxPlanification} barClassName="bg-primary" />
                                <MiniBar label="Réalisées" value={progress.tauxRealisation} barClassName="bg-success" />
                                <span className="block text-xs text-muted-foreground">{`${t.realisee} / ${total} réalisée(s)`}</span>
                              </div>
                            )}
                          </TableCell>
                          <TableCell data-label="À suivre">
                            {row.statut === CAMPAGNE_STATUTS.LANCEE && (aPlanifier || t.en_retard) ? (
                              <span className="flex flex-wrap gap-1">
                                {aPlanifier ? <StatusBadge tone="warning">{`${aPlanifier} à planifier`}</StatusBadge> : null}
                                {t.en_retard ? <StatusBadge tone="danger">{`${t.en_retard} en retard`}</StatusBadge> : null}
                              </span>
                            ) : <span className="text-muted-foreground">—</span>}
                          </TableCell>
                          <TableCell data-label="État de suivi" data-sante={health.key}><StatusBadge tone={health.tone}>{health.label}</StatusBadge></TableCell>
                        </motion.tr>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="planning">
        <Card>
          <CardHeader className="space-y-3 pb-3">
            <div>
              <CardTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5 text-primary" /> Planning global des campagnes</CardTitle>
              <CardDescription>Interventions planifiées de toutes les campagnes (terminaux 20XX et MOBI). Cliquez sur une intervention pour ouvrir sa campagne.</CardDescription>
            </div>
            <div className="w-full sm:w-72">
              <Label htmlFor="campagnes-planning-filtre">Campagne</Label>
              <Select value={campagneFilter} onValueChange={setCampagneFilter}>
                <SelectTrigger id="campagnes-planning-filtre"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Toutes les campagnes</SelectItem>
                  {planningCampagnes.map((row) => <SelectItem key={row.id} value={String(row.id)}>{row.nom}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {planningCampagnes.length ? (
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Couleur de chaque campagne" data-campagnes-legende>
                {planningCampagnes.map((row) => {
                  const active = campagneFilter === String(row.id);
                  return (
                    <button
                      key={row.id}
                      type="button"
                      aria-pressed={active}
                      title={active ? 'Afficher toutes les campagnes' : `Afficher seulement ${row.nom}`}
                      onClick={() => setCampagneFilter(active ? ALL : String(row.id))}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-xs font-medium transition-colors',
                        active ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground',
                        campagneFilter !== ALL && !active && 'opacity-60',
                      )}
                      data-campagne-legende={row.nom}
                    >
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${serieOf.get(String(row.id))}`} aria-hidden="true" />
                      <span translate="no">{row.nom}</span>
                      <span className="text-muted-foreground">{countByCampagne[String(row.id)] || 0}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </CardHeader>
          <CardContent>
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
              showCibleFilter
              loading={loading}
              listView={boardList}
              onItemClick={(item) => onOpen(item.campagneId)}
              mapTitle="Interventions des campagnes"
              mapDescription={(label) => `Agences avec une intervention de campagne le ${label}.`}
              mapEmpty="Aucune intervention de campagne ce jour avec les filtres actuels."
              emptyLabel="Aucune intervention de campagne ce jour."
            />
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
};

export default CampagnesOverview;
