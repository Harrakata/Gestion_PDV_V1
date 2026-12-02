import { useCallback, useEffect, useMemo, useState } from 'react';
import { describeError, reportError } from '@/lib/errors';
import { useOutletContext } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AlertTriangle, BarChart3, CalendarCheck2, FileText } from 'lucide-react';
import { format } from 'date-fns';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import StatusBadge from '@/components/ui/status-badge';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabaseClient';
import { readAppSetting } from '@/lib/appSettings';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { formatDisplayDate, isSupabaseAuthError } from '@/lib/guichetiereSpace';
import { createMesPointagesRepository } from '@/features/mesPointages/mesPointagesRepository';
import {
  DEFAULT_PERIOD, PERIOD_PRESETS, filterPointages, presetOf, presetRange, summarizePointages, visageControle,
} from '@/features/mesPointages/mesPointagesModel';

const ALL_CRENEAUX = '__all__';
// Heure seule (la date est dans la colonne voisine).
const timeOf = (value) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? '—' : format(date, 'HH:mm'); };

const MesPointagesPage = () => {
  const { guichetiereInfo } = useOutletContext();
  const { toast } = useToast();
  const repository = useMemo(() => createMesPointagesRepository(supabase), []);
  const initialRange = useMemo(() => presetRange(DEFAULT_PERIOD), []);
  const [range, setRange] = useState(initialRange);
  const [creneau, setCreneau] = useState(ALL_CRENEAUX);
  const [pointages, setPointages] = useState([]);
  const [planningDates, setPlanningDates] = useState([]);
  const [creneauxCount, setCreneauxCount] = useState(2);
  const [latest, setLatest] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  const activePreset = presetOf(range.from, range.to);
  const creneauIndex = creneau === ALL_CRENEAUX ? null : Number(creneau);

  // Lectures bornées à la période choisie.
  const loadData = useCallback(async () => {
    if (!guichetiereInfo?.matricule || !guichetiereInfo?.id) return;
    setIsLoading(true);
    try {
      const [rows, dates, settings, last] = await Promise.all([
        repository.listPointages({ matricule: guichetiereInfo.matricule, ...range }),
        repository.listPlanningDates({ guichetiereId: guichetiereInfo.id, ...range }),
        readAppSetting('general'),
        repository.latestPointage({ matricule: guichetiereInfo.matricule }),
      ]);
      setPointages(rows);
      setPlanningDates(dates);
      setLatest(last);
      setCreneauxCount(settings?.data?.value?.creneauxPointage?.length || 2);
    } catch (error) {
      setPointages([]);
      setPlanningDates([]);
      if (!isSupabaseAuthError(error)) {
        toast({ title: 'Erreur chargement pointages', description: describeError(error, 'MesPointagesPage'), variant: 'destructive' });
      }
    } finally {
      setIsLoading(false);
    }
  }, [guichetiereInfo?.id, guichetiereInfo?.matricule, range, repository, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Acquitte les pointages refusés (hors zone, visage) : la notification se dissipe une fois la page vue.
  useEffect(() => {
    const matricule = guichetiereInfo?.matricule;
    if (!matricule) return;
    repository.acknowledgeRefusals({ matricule }).catch((error) => reportError(error, { where: 'MesPointagesPage.acknowledgeRefusals' }));
  }, [guichetiereInfo?.matricule, repository]);

  const score = useMemo(
    () => summarizePointages({ pointages, planningDates, creneauxCount, ...range, creneau: creneauIndex }),
    [creneauIndex, creneauxCount, planningDates, pointages, range]
  );
  const visiblePointages = useMemo(
    () => filterPointages(pointages, { ...range, creneau: creneauIndex }),
    [creneauIndex, pointages, range]
  );
  const periodLabel = PERIOD_PRESETS.find((preset) => preset.key === activePreset)?.label
    || `${formatDisplayDate(range.from)} → ${formatDisplayDate(range.to)}`;
  const latestLabel = latest && !Number.isNaN(new Date(latest.time).getTime()) ? format(new Date(latest.time), 'dd/MM HH:mm') : 'Aucun';
  const tauxTone = score.taux === null ? 'primary' : score.taux >= 90 ? 'emerald' : score.taux >= 70 ? 'amber' : 'red';
  const TONE_TEXT = { emerald: 'text-success', amber: 'text-warning', red: 'text-destructive', primary: 'text-primary', blue: 'text-info' };
  // Téléphone : les cartes KPI sont masquées (index.css) ; bandeau compact des mêmes scores.
  const mobileScores = [
    { label: 'Assiduité', value: score.taux === null ? '—' : `${score.taux}%`, tone: tauxTone },
    { label: 'Jours complets', value: `${score.joursComplets}/${score.joursPlanifies}`, tone: 'primary' },
    { label: 'Manquants', value: score.manquants, tone: score.manquants > 0 ? 'red' : 'emerald' },
    { label: 'À vérifier', value: score.aVerifier, tone: score.aVerifier > 0 ? 'amber' : 'emerald' },
  ];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      <Card variant="accent">
        <CardHeader>
          <CardTitle className="flex items-center text-3xl font-bold text-primary">
            <FileText className="mr-3 h-8 w-8" />
            Mes Pointages
          </CardTitle>
          <CardDescription>
            Statistiques personnelles de pointage pour {guichetiereInfo?.nomComplet} à {guichetiereInfo?.nomAgence}.
          </CardDescription>
        </CardHeader>
      </Card>

      {/* Scores de la période choisie (règle : jours planifiés échus × créneaux). */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4" data-mes-pointages-scores>
        <KpiStatCard
          icon={BarChart3}
          label="Assiduité"
          value={score.taux === null ? '—' : `${score.taux}%`}
          helper={score.taux === null ? 'Aucun jour planifié échu sur la période.' : `${score.attendus - score.manquants} pointage(s) sur ${score.attendus} attendu(s).`}
          tone={tauxTone}
        />
        <KpiStatCard
          icon={CalendarCheck2}
          label="Jours complets"
          value={`${score.joursComplets}/${score.joursPlanifies}`}
          helper="Jours planifiés où tous les créneaux sont pointés."
          tone="primary"
        />
        <KpiStatCard
          icon={AlertTriangle}
          label="Créneaux manquants"
          value={score.manquants}
          helper={score.aVerifier ? `${score.aVerifier} pointage(s) en attente de vérification.` : 'Créneaux planifiés non pointés.'}
          tone={score.manquants > 0 ? 'red' : 'emerald'}
        />
        <KpiStatCard
          icon={FileText}
          label="Dernier pointage"
          value={latestLabel}
          helper="Dernière trace de pointage enregistrée."
          tone="blue"
        />
      </div>

      <Card>
        <CardHeader className="space-y-3">
          <div>
            <CardTitle className="text-2xl text-primary">Historique de mes pointages</CardTitle>
            <CardDescription>{periodLabel} · {score.pointes} pointage(s)</CardDescription>
          </div>
          <div className="grid grid-cols-4 gap-1.5 md:hidden" data-mes-pointages-mobile>
            {mobileScores.map((item) => (
              <div key={item.label} className="rounded-lg border border-border bg-muted/30 px-1 py-1.5 text-center">
                <p className={`text-base font-bold leading-5 ${TONE_TEXT[item.tone]}`}>{item.value}</p>
                <p className="text-xs leading-tight text-muted-foreground">{item.label}</p>
              </div>
            ))}
          </div>
          {/* Filtres compacts : raccourcis de période, puis dates et créneau sur une ligne. */}
          <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Raccourcis de période">
            {PERIOD_PRESETS.map((preset) => (
              <Button
                key={preset.key}
                type="button"
                size="sm"
                variant={activePreset === preset.key ? 'default' : 'outline'}
                className="h-8 shrink-0 rounded-pill px-3 text-xs"
                onClick={() => setRange(presetRange(preset.key))}
                aria-pressed={activePreset === preset.key}
              >
                {preset.label}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
            <div className="min-w-0">
              <Label htmlFor="mes-pointages-du">Du</Label>
              <Input id="mes-pointages-du" type="date" value={range.from} max={range.to || undefined}
                onChange={(event) => event.target.value && setRange((current) => ({ ...current, from: event.target.value }))} />
            </div>
            <div className="min-w-0">
              <Label htmlFor="mes-pointages-au">Au</Label>
              <Input id="mes-pointages-au" type="date" value={range.to} min={range.from || undefined}
                onChange={(event) => event.target.value && setRange((current) => ({ ...current, to: event.target.value }))} />
            </div>
            <div className="col-span-2 min-w-0 sm:col-span-1">
              <Select value={creneau} onValueChange={setCreneau}>
                <SelectTrigger className="min-w-0 whitespace-nowrap [&>span]:truncate" aria-label="Créneau"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_CRENEAUX}>Tous les créneaux</SelectItem>
                  {Array.from({ length: creneauxCount }, (_, index) => (
                    <SelectItem key={index} value={String(index)}>{`Créneau ${index + 1}`}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Table containerClassName="max-h-[520px]">
            <TableCaption>
              {isLoading
                ? 'Chargement des pointages...'
                : visiblePointages.length === 0
                  ? 'Aucun pointage sur cette période.'
                  : `${visiblePointages.length} pointage(s) trouvé(s).`}
            </TableCaption>
            <TableHeader className="sticky top-0 z-10">
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Heure</TableHead>
                <TableHead>Créneau</TableHead>
                <TableHead>Contrôle</TableHead>
                <TableHead>Agence</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visiblePointages.map((pointage) => {
                const controle = visageControle(pointage);
                return (
                  <TableRow key={pointage.id}>
                    <TableCell className="whitespace-nowrap">{formatDisplayDate(pointage.date)}</TableCell>
                    <TableCell className="whitespace-nowrap">{timeOf(pointage.time)}</TableCell>
                    <TableCell className="whitespace-nowrap">{`Créneau ${(pointage.creneauIndex ?? 0) + 1}`}</TableCell>
                    <TableCell>
                      {controle ? <StatusBadge tone={controle.tone}>{controle.label}</StatusBadge> : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell>{pointage.agence || guichetiereInfo?.nomAgence}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </motion.div>
  );
};

export default MesPointagesPage;
