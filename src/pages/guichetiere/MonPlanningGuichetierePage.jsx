import { useCallback, useEffect, useMemo, useState } from 'react';
import { describeError } from '@/lib/errors';
import { useOutletContext } from 'react-router-dom';
import { usePageState } from '@/hooks/usePageState';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Edit3,
  AlertTriangle,
} from 'lucide-react';
import {
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  getDay,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
  subWeeks,
} from 'date-fns';
import { fr } from 'date-fns/locale';
import MobilePlanningCalendar from '@/components/planning/MobilePlanningCalendar';
import MobileDetailsList from '@/components/ui/mobile-details-list';
import { useIsPhone } from '@/hooks/useIsPhone';
import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/ui/status-badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabaseClient';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import {
  PLANNING_REQUEST_TYPES,
  REQUEST_STATUS,
  formatDisplayDate,
  formatDisplayDateTime,
  getPlanningRequestTypeLabel,
  getRequestStatusTone,
  isMissingSupabaseTableError,
  isSupabaseAuthError,
} from '@/lib/guichetiereSpace';
import { WEEKDAYS_SHORT } from '@/i18n/language';

const defaultRequestForm = {
  type_demande: PLANNING_REQUEST_TYPES.UNAVAILABILITY,
  date_souhaitee: '',
  motif: '',
};

const MonPlanningGuichetierePage = () => {
  const { guichetiereInfo, guichetiereDetails, nomAgence } = useOutletContext();
  const { toast } = useToast();
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [viewMode, setViewMode] = usePageState('planning-guichetiere', 'viewMode', 'month');
  const [planningEntries, setPlanningEntries] = useState([]);
  const [requests, setRequests] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRequestDialogOpen, setIsRequestDialogOpen] = useState(false);
  const [selectedPlanningEntry, setSelectedPlanningEntry] = useState(null);
  const [requestForm, setRequestForm] = useState(defaultRequestForm);

  const monthStart = useMemo(() => startOfMonth(currentMonth), [currentMonth]);
  const monthEnd = useMemo(() => endOfMonth(currentMonth), [currentMonth]);
  const todayDate = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);

  const days = useMemo(() => {
    const start = viewMode === 'month' ? monthStart : startOfWeek(currentMonth, { weekStartsOn: 1 });
    const end = viewMode === 'month' ? monthEnd : endOfWeek(currentMonth, { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [currentMonth, viewMode, monthStart, monthEnd]);

  // Jour affiché par le calendrier compact ; le sélecteur de date le pilote aussi.
  const [focusedDay, setFocusedDay] = useState(null);
  const pickerDate = (focusedDay && days.find((day) => isSameDay(day, focusedDay))) || currentMonth;
  const goToDate = (value) => {
    if (!value) return;
    const date = parseISO(value);
    setFocusedDay(date);
    setCurrentMonth(date);
  };
  const isPhone = useIsPhone();
  const getMobileItems = (day) => (planningByDate[format(day, 'yyyy-MM-dd')] || []).map((entry) => {
    const pending = requestByPlanningId[String(entry.id)]?.statut === REQUEST_STATUS.PENDING;
    return {
      key: entry.id,
      title: entry.agenceNom || nomAgence,
      subtitle: pending ? 'Demande de modification en attente' : isPastPlanningDate(entry.date) ? 'Passé' : undefined,
      badge: pending ? '!' : '✓',
      badgeClass: pending ? 'bg-warning text-warning-foreground' : undefined,
      dot: pending ? 'bg-warning' : 'bg-primary',
      onClick: () => openRequestDialog(entry),
    };
  });

  const colStartClasses = useMemo(() => {
    const firstDayOfWeek = getDay(monthStart);
    const adjustedFirstDayOfWeek = firstDayOfWeek === 0 ? 6 : firstDayOfWeek - 1;
    const classes = [
      'col-start-1',
      'col-start-2',
      'col-start-3',
      'col-start-4',
      'col-start-5',
      'col-start-6',
      'col-start-7',
    ];
    return classes[adjustedFirstDayOfWeek];
  }, [monthStart]);

  const loadPlanning = useCallback(async () => {
    if (!guichetiereInfo?.id) return;

    setIsLoading(true);

    const [{ data: planningData, error: planningError }, { data: requestsData, error: requestsError }] =
      await Promise.all([
        supabase
          .from('planning')
          .select('id, date, agenceNom, guichetiereId, chefAgenceId')
          .eq('guichetiereId', guichetiereInfo.id)
          .gte('date', format(monthStart, 'yyyy-MM-dd'))
          .lte('date', format(monthEnd, 'yyyy-MM-dd'))
          .order('date', { ascending: true }),
        supabase
          .from('planning_modification_requests')
          .select('*')
          .eq('guichetiere_matricule', guichetiereInfo.matricule)
          .order('created_at', { ascending: false }),
      ]);

    if (planningError) {
      toast({
        title: 'Erreur de chargement',
        description: describeError(planningError, 'MonPlanningGuichetierePage'),
        variant: 'destructive',
      });
      setPlanningEntries([]);
    } else {
      setPlanningEntries(planningData || []);
    }

    if (requestsError) {
      if (
        !isMissingSupabaseTableError(requestsError, 'planning_modification_requests') &&
        !isSupabaseAuthError(requestsError)
      ) {
        toast({
          title: 'Erreur de chargement des demandes',
          description: describeError(requestsError, 'MonPlanningGuichetierePage'),
          variant: 'destructive',
        });
      }
      setRequests([]);
    } else {
      setRequests(requestsData || []);
    }

    setIsLoading(false);
  }, [guichetiereInfo?.id, guichetiereInfo?.matricule, monthEnd, monthStart, toast]);

  useEffect(() => {
    loadPlanning();
  }, [loadPlanning]);

  const planningByDate = useMemo(
    () =>
      planningEntries.reduce((accumulator, entry) => {
        if (!accumulator[entry.date]) {
          accumulator[entry.date] = [];
        }
        accumulator[entry.date].push(entry);
        return accumulator;
      }, {}),
    [planningEntries]
  );

  const requestByPlanningId = useMemo(
    () =>
      requests.reduce((accumulator, request) => {
        if (!accumulator[String(request.planning_id)]) {
          accumulator[String(request.planning_id)] = request;
        }
        return accumulator;
      }, {}),
    [requests]
  );

  const monthPlanningCount = planningEntries.length;
  const pendingRequestsCount = requests.filter((request) => request.statut === REQUEST_STATUS.PENDING).length;
  const isPastPlanningDate = useCallback(
    (dateValue) => Boolean(dateValue) && String(dateValue) < todayDate,
    [todayDate]
  );

  const openRequestDialog = (planningEntry) => {
    if (isPastPlanningDate(planningEntry?.date)) {
      toast({
        title: 'Modification impossible',
        description: 'Vous ne pouvez pas demander une modification sur une date de planning déjà dépassée.',
        variant: 'destructive',
      });
      return;
    }

    const currentRequest = requestByPlanningId[String(planningEntry.id)];
    if (currentRequest?.statut === REQUEST_STATUS.PENDING) {
      toast({
        title: 'Demande déjà envoyée',
        description: 'Une demande en attente existe déjà pour cette journée de planning.',
      });
      return;
    }

    setSelectedPlanningEntry(planningEntry);
    setRequestForm({
      type_demande: PLANNING_REQUEST_TYPES.UNAVAILABILITY,
      date_souhaitee: '',
      motif: '',
    });
    setIsRequestDialogOpen(true);
  };

  const handleSubmitRequest = async () => {
    if (!selectedPlanningEntry || !guichetiereInfo) return;

    if (isPastPlanningDate(selectedPlanningEntry.date)) {
      toast({
        title: 'Date dépassée',
        description: 'Cette date de planning est dépassée et ne peut plus être modifiée.',
        variant: 'destructive',
      });
      return;
    }

    if (
      requestForm.type_demande === PLANNING_REQUEST_TYPES.DATE_CHANGE &&
      !requestForm.date_souhaitee
    ) {
      toast({
        title: 'Date requise',
        description: 'Veuillez renseigner la date souhaitée pour le changement.',
        variant: 'destructive',
      });
      return;
    }

    setIsLoading(true);

    const payload = {
      planning_id: String(selectedPlanningEntry.id),
      guichetiere_id: String(guichetiereInfo.id),
      guichetiere_matricule: guichetiereInfo.matricule,
      guichetiere_nom: guichetiereInfo.nomComplet,
      agence_nom: selectedPlanningEntry.agenceNom || nomAgence || guichetiereInfo.nomAgence,
      chef_agence_id: selectedPlanningEntry.chefAgenceId ? String(selectedPlanningEntry.chefAgenceId) : null,
      date_planning: selectedPlanningEntry.date,
      type_demande: requestForm.type_demande,
      date_souhaitee:
        requestForm.type_demande === PLANNING_REQUEST_TYPES.DATE_CHANGE
          ? requestForm.date_souhaitee
          : null,
      motif: requestForm.motif?.trim() || null,
      statut: REQUEST_STATUS.PENDING,
    };

    const { error } = await supabase.from('planning_modification_requests').insert(payload);

    if (error) {
      if (isMissingSupabaseTableError(error, 'planning_modification_requests')) {
        toast({
          title: 'Table Supabase manquante',
          description:
            "La table 'planning_modification_requests' n'existe pas encore dans Supabase. Exécutez d'abord le SQL de création puis rechargez la page.",
          variant: 'destructive',
        });
        setIsLoading(false);
        return;
      }

      toast({
        title: 'Erreur d’envoi',
        description: describeError(error, 'MonPlanningGuichetierePage'),
        variant: 'destructive',
      });
    } else {
      toast({
        title: 'Demande envoyée',
        description: 'Votre demande de modification a bien été transmise au chef d’agence.',
        className: 'bg-success text-success-foreground',
      });
      setIsRequestDialogOpen(false);
      setSelectedPlanningEntry(null);
      setRequestForm(defaultRequestForm);
      loadPlanning();
    }

    setIsLoading(false);
  };

  const sortedRequests = useMemo(
    () =>
      [...requests].sort(
        (firstRequest, secondRequest) =>
          new Date(secondRequest.created_at || 0).getTime() -
          new Date(firstRequest.created_at || 0).getTime()
      ),
    [requests]
  );

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      <Card variant="accent">
        <CardHeader className="relative">
          <CardTitle className="flex items-center text-3xl font-bold text-primary">
            <CalendarDays className="mr-3 h-8 w-8" />
            Mon Planning
          </CardTitle>
          <CardDescription>
            Consultez votre planning mensuel et envoyez vos demandes d’indisponibilité ou de changement
            de date à votre chef d’agence.
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <KpiStatCard
          icon={CalendarDays}
          label="Jours planifiés"
          value={monthPlanningCount}
          helper="Journées de travail prévues sur la période affichée."
          tone="primary"
        />
        <KpiStatCard
          icon={AlertTriangle}
          label="Demandes en attente"
          value={pendingRequestsCount}
          helper="Demandes de modification encore à valider par le chef."
          tone="amber"
        />
        <KpiStatCard
          icon={Edit3}
          label="Historique des demandes"
          value={requests.length}
          helper="Nombre total de demandes envoyées depuis votre espace."
          tone="blue"
        />
      </div>

      <Card variant="accent">
        <CardHeader className="relative pb-0">
          <CardTitle className="flex items-center gap-2 text-xl font-semibold text-primary">
            <CalendarDays className="h-5 w-5" />
            Calendrier du planning
          </CardTitle>
          <CardDescription>
            {isPhone ? 'Glissez le calendrier pour changer de période. Touchez' : 'Naviguez par mois ou par semaine. Cliquez sur'} une journée planifiée pour envoyer une demande de modification.
          </CardDescription>
        </CardHeader>
        {/* Barre de contrôle unifiée */}
        <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button aria-label={viewMode === 'month' ? 'Mois précédent' : 'Semaine précédente'} variant="ghost" size="icon" className="hidden h-8 w-8 md:inline-flex" onClick={() => setCurrentMonth((prev) => viewMode === 'month' ? subMonths(prev, 1) : subWeeks(prev, 1))} disabled={isLoading}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="hidden min-w-[120px] text-center text-sm font-semibold text-foreground whitespace-nowrap md:inline">
              {format(currentMonth, viewMode === 'month' ? 'MMMM yyyy' : "'Sem.' dd MMM", { locale: fr })}
            </span>
            <Button aria-label={viewMode === 'month' ? 'Mois suivant' : 'Semaine suivante'} variant="ghost" size="icon" className="hidden h-8 w-8 md:inline-flex" onClick={() => setCurrentMonth((prev) => viewMode === 'month' ? addMonths(prev, 1) : addWeeks(prev, 1))} disabled={isLoading}>
              <ChevronRight className="h-4 w-4" />
            </Button>
            <input
              type="date"
              disabled={isLoading}
              value={format(pickerDate, 'yyyy-MM-dd')}
              onChange={(e) => goToDate(e.target.value)}
              className="h-7 rounded-md border border-input bg-card px-2 text-xs text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              title="Aller à une date"
              aria-label="Aller à une date"
            />
          </div>
          <div className="flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5">
            <Button size="sm" variant={viewMode === 'month' ? 'default' : 'ghost'} className="h-7 px-3 text-xs" onClick={() => setViewMode('month')} disabled={isLoading}>Mois</Button>
            <Button size="sm" variant={viewMode === 'week' ? 'default' : 'ghost'} className="h-7 px-3 text-xs" onClick={() => setViewMode('week')} disabled={isLoading} aria-label="Semaine">Sem.</Button>
          </div>
        </div>
        <CardContent className="relative p-2 md:p-4">
          {isLoading && !isPhone && planningEntries.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Chargement du planning...</p>
          ) : isPhone ? (
            <MobilePlanningCalendar
              days={days}
              getItems={getMobileItems}
              selectedDate={focusedDay}
              onSelectDate={setFocusedDay}
              periodLabel={format(currentMonth, viewMode === 'month' ? 'MMMM yyyy' : "'Semaine du' dd MMMM", { locale: fr })}
              onPrev={() => setCurrentMonth((prev) => viewMode === 'month' ? subMonths(prev, 1) : subWeeks(prev, 1))}
              onNext={() => setCurrentMonth((prev) => viewMode === 'month' ? addMonths(prev, 1) : addWeeks(prev, 1))}
              emptyLabel={isLoading ? 'Chargement du planning…' : "Vous n'êtes pas planifiée ce jour."}
              itemNoun="affectation"
            />
          ) : (
            <div className="planning-calendar overflow-hidden rounded-lg border border-border bg-card shadow-sm">
              {/* En-tête jours */}
              <div className="grid grid-cols-7 bg-muted/60">
                {(viewMode === 'week'
                  ? days.map((d) => format(d, 'EEE', { locale: fr }))
                  : WEEKDAYS_SHORT
                ).map((dayName, i) => (
                  <div key={i} className="py-2 text-center text-xs font-bold uppercase tracking-widest text-muted-foreground">{dayName}</div>
                ))}
              </div>
              {/* Grille unifiée mois + semaine */}
              <div className="grid grid-cols-7 divide-x divide-y divide-border">
                {days.map((day, dayIdx) => {
                  const dateStr = format(day, 'yyyy-MM-dd');
                  const dayPlanning = planningByDate[dateStr] || [];
                  const isCurrentMonthDay = viewMode === 'month' ? isSameMonth(day, currentMonth) : true;
                  const isToday = isSameDay(day, new Date());
                  const isWeekend = [0, 6].includes(getDay(day));

                  return (
                    <div
                      key={dateStr}
                      className={`group flex min-h-[90px] flex-col
                        ${viewMode === 'month' && dayIdx === 0 ? colStartClasses : ''}
                        ${!isCurrentMonthDay ? 'bg-muted/10' : isWeekend ? 'bg-muted/50' : 'bg-card'}
                      `}
                    >
                      {/* Header compact */}
                      <div className={`flex items-center px-1.5 py-1 ${isToday ? 'bg-primary text-primary-foreground' : !isCurrentMonthDay ? '' : isWeekend ? 'bg-muted/20' : ''}`}>
                        <time dateTime={dateStr} className={`text-xs font-bold ${isToday ? 'text-primary-foreground' : !isCurrentMonthDay ? 'text-muted-foreground/30' : 'text-foreground'}`}>
                          {format(day, 'd')}
                        </time>
                      </div>
                      {/* Corps compact */}
                      <div className="flex-1 space-y-0.5 px-1.5 py-1">
                        <AnimatePresence>
                          {dayPlanning.map((entry) => {
                            const linkedRequest = requestByPlanningId[String(entry.id)];
                            const isPast = isPastPlanningDate(entry.date);
                            return (
                              <motion.div
                                key={entry.id}
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className={`flex cursor-pointer items-center gap-1 transition-opacity hover:opacity-70 ${isPast ? 'opacity-50' : ''}`}
                                onClick={() => openRequestDialog(entry)}
                              >
                                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold
                                  ${linkedRequest?.statut === REQUEST_STATUS.PENDING ? 'bg-warning/40 text-foreground' : isToday ? 'bg-card/90 text-primary' : 'bg-primary text-primary-foreground'}
                                `}>
                                  {linkedRequest?.statut === REQUEST_STATUS.PENDING ? '!' : '✓'}
                                </span>
                                <span className={`truncate text-xs font-medium leading-tight ${!isCurrentMonthDay ? 'text-muted-foreground/40' : 'text-foreground'}`}>
                                  {entry.agenceNom || nomAgence}
                                </span>
                              </motion.div>
                            );
                          })}
                        </AnimatePresence>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-2xl text-primary">Mes demandes de modification</CardTitle>
          <CardDescription>Suivez le traitement de vos demandes par votre chef d’agence.</CardDescription>
        </CardHeader>
        <CardContent>
          {isPhone ? (
            // Téléphone : une ligne par demande (date planifiée, statut, date de traitement), détails à déplier.
            <MobileDetailsList
              data-demandes-planning-mobile
              items={sortedRequests}
              getKey={(request) => request.id}
              title={(request) => formatDisplayDate(request.date_planning)}
              status={(request) => ({ label: request.statut, tone: getRequestStatusTone(request.statut) })}
              date={(request) => (request.date_traitement ? formatDisplayDate(request.date_traitement) : null)}
              details={(request) => [
                ['Type', getPlanningRequestTypeLabel(request.type_demande)],
                ['Date souhaitée', request.date_souhaitee ? formatDisplayDate(request.date_souhaitee) : null],
                ['Motif', request.motif || 'Aucun motif précisé'],
                ['Traitement', request.commentaire_traitement || 'En attente de traitement', request.date_traitement ? formatDisplayDateTime(request.date_traitement) : null],
              ]}
              empty="Aucune demande de modification envoyée."
              count={`${sortedRequests.length} demande(s) enregistrée(s).`}
            />
          ) : (
          <Table>
            <TableCaption>
              {sortedRequests.length === 0
                ? 'Aucune demande de modification envoyée.'
                : `${sortedRequests.length} demande(s) enregistrée(s).`}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Date planifiée</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Date souhaitée</TableHead>
                <TableHead>Motif</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead>Traitement</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedRequests.map((request) => (
                <TableRow key={request.id}>
                  <TableCell>{formatDisplayDate(request.date_planning)}</TableCell>
                  <TableCell>{getPlanningRequestTypeLabel(request.type_demande)}</TableCell>
                  <TableCell>{formatDisplayDate(request.date_souhaitee)}</TableCell>
                  <TableCell className="max-w-[260px] whitespace-normal">
                    {request.motif || 'Aucun motif précisé'}
                  </TableCell>
                  <TableCell>
                    <StatusBadge tone={getRequestStatusTone(request.statut)}>{request.statut}</StatusBadge>
                  </TableCell>
                  <TableCell className="max-w-[260px] whitespace-normal text-xs text-muted-foreground">
                    {request.commentaire_traitement || 'En attente de traitement'}
                    <div>{formatDisplayDateTime(request.date_traitement)}</div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={isRequestDialogOpen} onOpenChange={setIsRequestDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-primary">Demander une modification</DialogTitle>
            <DialogDescription>
              {selectedPlanningEntry
                ? `Planning du ${format(parseISO(selectedPlanningEntry.date), 'eeee dd MMMM yyyy', { locale: fr })}`
                : 'Demande de modification'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Type de demande</Label>
              <Select
                value={requestForm.type_demande}
                onValueChange={(value) =>
                  setRequestForm((prev) => ({
                    ...prev,
                    type_demande: value,
                    date_souhaitee:
                      value === PLANNING_REQUEST_TYPES.UNAVAILABILITY ? '' : prev.date_souhaitee,
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choisir un type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PLANNING_REQUEST_TYPES.UNAVAILABILITY}>Indisponibilité</SelectItem>
                  <SelectItem value={PLANNING_REQUEST_TYPES.DATE_CHANGE}>Changement de date</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {requestForm.type_demande === PLANNING_REQUEST_TYPES.DATE_CHANGE ? (
              <div className="space-y-2">
                <Label htmlFor="date-souhaitee-planning">Nouvelle date souhaitée</Label>
                <Input
                  id="date-souhaitee-planning"
                  type="date"
                  value={requestForm.date_souhaitee}
                  min={todayDate}
                  onChange={(event) =>
                    setRequestForm((prev) => ({ ...prev, date_souhaitee: event.target.value }))
                  }
                />
              </div>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="motif-planning">Motif</Label>
              <Textarea
                id="motif-planning"
                value={requestForm.motif}
                onChange={(event) =>
                  setRequestForm((prev) => ({ ...prev, motif: event.target.value }))
                }
                placeholder="Expliquez votre demande de modification..."
                rows={4}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsRequestDialogOpen(false)} disabled={isLoading}>
              Annuler
            </Button>
            <Button onClick={handleSubmitRequest} disabled={isLoading}>
              {isLoading ? 'Envoi...' : 'Envoyer la demande'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
};

export default MonPlanningGuichetierePage;
