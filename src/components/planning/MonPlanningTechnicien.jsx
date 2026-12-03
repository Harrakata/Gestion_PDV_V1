import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarCheck2, CalendarClock, CalendarDays, CalendarRange, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import PlanningBoard from '@/components/planning/PlanningBoard';
import { PLANNING_LEGEND, PLANNING_LEGEND_A_VALIDER, maintenanceInterventionItem, maintenancePlanningItem, mobiInterventionItem, mobiPlanningItem } from '@/components/planning/planningItems';
import { Button } from '@/components/ui/button';
import { useInterventionValidations } from '@/hooks/useInterventionValidations';
import { A_VALIDER, VALIDATION_FEATURES, VALIDATION_STATUTS, withPendingValidations } from '@/features/validationIntervention/validationInterventionModel';
import { useFeature } from '@/hooks/useFeatureFlags';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { usePageState } from '@/hooks/usePageState';
import { supabase } from '@/lib/supabaseClient';
import { resources } from '@/lib/resourceMode';
import { reportError } from '@/lib/errors';
import { buildMaintenancePlanningRows } from '@/lib/maintenancePlanning';
import { EMPTY_BOARD_FILTERS, campagneSeries, campagnesOfItems, filterBoardItems } from '@/lib/planningBoard';
import CampagneLegend from '@/components/planning/CampagneLegend';
import { CRENEAU_LABELS, localDate, periodBounds } from '@/features/mobi/mobiPlanningModel';
import { CIBLE_LABELS } from '@/features/campagnes/campagnesModel';
import { createCampagnesRepository } from '@/features/campagnes/campagnesRepository';
import { createTechnicienPlanningRepository } from '@/features/planning/technicienPlanningRepository';
import { formatDay } from '@/components/campagnes/PlanningProposalEditor';
import MobileDetailsList from '@/components/ui/mobile-details-list';
import { useIsPhone } from '@/hooks/useIsPhone';

const EMPTY = { planning20xx: [], planningMobi: [], interventions: [], terminaux: [] };
const EMPTY_REALISEES = { interventions: [], terminaux: [], mobiInterventions: [], techniciens: [] };
// Interventions réalisées hors planning : elles changent peu, relues à un rythme espacé (mode de
// ressources), et aussitôt à chaque changement de période ou de périmètre.
const REALISEES_INTERVAL = resources.blockedDevices;
// Page d'arrivée du technicien : relue au plus toutes les 5 minutes (le planning change peu dans
// la journée ; budget de lectures vérifié par tests/34-notification-traffic.spec.ts).
const MON_PLANNING_INTERVAL = 5 * 60 * 1000;
const LIST_LIMIT = 300;
const ETAT_LABELS = Object.fromEntries([...PLANNING_LEGEND, PLANNING_LEGEND_A_VALIDER].map((entry) => [entry.etat, entry.label]));
const ETAT_TONES = { a_venir: 'info', aujourdhui: 'info', en_retard: 'danger', realisee: 'success', annulee: 'neutral', [A_VALIDER]: 'warning' };

/**
 * Espace Technicien → Mon planning : tous ses plannings (Terminaux 20XX, Terminaux MOBI, dont les
 * interventions de campagne) dans un même calendrier, avec liste et carte, filtrables par terminaux,
 * zone, campagne, région, agence, point de vente, créneau et état.
 * Espace Chef d'agence → Planning Maintenance (prop `agence` : { nom }) : les plannings de son agence.
 * Espaces Chef de secteur et Directeur régional / général → Planning Maintenance (prop `perimetre` :
 * { kind: 'secteur' | 'region' | 'tout', value }) : les plannings des agences de leur périmètre.
 * Validation des interventions : une intervention envoyée par le technicien et pas encore validée
 * est « à valider ». `validations` (demandes en attente) est fourni par la page du chef d'agence,
 * avec `onValidationOpen(id)` (clic : signer et valider) ; le technicien lit les siennes ici.
 */
const MonPlanningTechnicien = ({ technicien = null, agence = null, perimetre = null, validations = null, onValidationOpen = null }) => {
  const isPhone = useIsPhone();
  const repository = useMemo(() => createTechnicienPlanningRepository(supabase), []);
  const campagnesRepository = useMemo(() => createCampagnesRepository(supabase), []);
  const zonesEnabled = useFeature('zones-techniciens');
  const validation20xx = useFeature(VALIDATION_FEATURES['20xx']);
  const validationMobi = useFeature(VALIDATION_FEATURES.mobi);
  const validationEnabled = validation20xx || validationMobi;
  const today = localDate();
  const technicienId = !agence && !perimetre && technicien?.id != null ? String(technicien.id) : null;
  // Technicien : ses demandes en attente (l'intervention faite n'est pas « en retard »).
  const own = useInterventionValidations(
    { technicienId, statuts: [VALIDATION_STATUTS.EN_ATTENTE] },
    { enabled: validationEnabled && validations == null && Boolean(technicienId), name: 'mon-planning-validations' },
  );
  const pendingValidations = validations ?? (technicienId && validationEnabled ? own.rows : null);
  const agenceNom = agence?.nom ? String(agence.nom).trim() : null;
  const supervision = Boolean(agence || perimetre); // plannings d'autres personnes, en lecture
  const [view, setView] = usePageState('mon-planning', 'view', 'month');
  const [day, setDay] = useState(today);
  const [filters, setFilters] = useState(EMPTY_BOARD_FILTERS);
  const [search, setSearch] = useState('');
  const [data, setData] = useState(EMPTY);
  const [realisees, setRealisees] = useState(EMPTY_REALISEES);
  const [loaded, setLoaded] = useState(false);
  const [reference, setReference] = useState({ agences: [], points: [] });
  const [campagnes, setCampagnes] = useState([]);
  const [zoneOf, setZoneOf] = useState(() => () => null);
  const bounds = useMemo(() => periodBounds(view, day), [view, day]);
  const [referenceLoaded, setReferenceLoaded] = useState(false);
  // Périmètre (secteur, région) : agences concernées, d'après le référentiel des agences.
  const perimetreKind = perimetre?.kind || null;
  const perimetreValue = perimetre?.value || '';
  const perimetreNoms = useMemo(() => {
    if (!perimetreKind || perimetreKind === 'tout') return null;
    const norm = (value) => String(value ?? '').trim().toLowerCase();
    const field = perimetreKind === 'secteur' ? 'secteur' : 'region';
    return reference.agences.filter((row) => norm(row[field]) === norm(perimetreValue)).map((row) => row.nom);
  }, [perimetreKind, perimetreValue, reference.agences]);
  const scopeKey = technicienId
    || agenceNom
    || (perimetreKind === 'tout' ? 'tout' : null)
    || (perimetreKind && referenceLoaded && perimetreNoms?.length ? `${perimetreKind}:${perimetreValue}:${perimetreNoms.length}` : null);

  // Agences (carte) et zone de chaque intervention (si Zones techniciens est active).
  useEffect(() => {
    let active = true;
    repository.campagnes().then((rows) => { if (active) setCampagnes(rows || []); }).catch((error) => reportError(error, { where: 'MonPlanningTechnicien' }));
    repository.reference()
      .then(async (ref) => {
        if (!active) return;
        setReference(ref);
        setReferenceLoaded(true);
        if (!zonesEnabled) return;
        const resolver = await campagnesRepository.zoneResolver({ agences: ref.agences, points: ref.points });
        if (active) setZoneOf(() => resolver);
      })
      .catch((error) => reportError(error, { where: 'MonPlanningTechnicien' }));
    return () => { active = false; };
  }, [repository, campagnesRepository, zonesEnabled]);

  useLiveRefresh('mon-planning', [{
    key: 'planning',
    tables: ['planning_maintenance', 'mobi_planning'],
    minInterval: MON_PLANNING_INTERVAL,
    load: async () => {
      try {
        setData(await repository.load({ technicienId, agenceNom, agenceNoms: perimetreNoms, tout: perimetreKind === 'tout', from: bounds.from, to: bounds.to }));
      } catch (error) {
        reportError(error, { where: 'MonPlanningTechnicien' });
      } finally {
        setLoaded(true);
      }
    },
  }, {
    key: 'realisees',
    minInterval: REALISEES_INTERVAL,
    load: async () => {
      try {
        setRealisees(await repository.loadRealisees({ technicienId, agenceNom, agenceNoms: perimetreNoms, tout: perimetreKind === 'tout', from: bounds.from, to: bounds.to }));
      } catch (error) {
        reportError(error, { where: 'MonPlanningTechnicien.realisees' });
      }
    },
  }], { enabled: Boolean(scopeKey), resetKey: `${scopeKey}:${bounds.from}:${bounds.to}` });

  // Périmètre sans agence : rien à lire, la page n'attend pas.
  useEffect(() => {
    if (perimetreKind && perimetreKind !== 'tout' && referenceLoaded && !perimetreNoms?.length) setLoaded(true);
  }, [perimetreKind, referenceLoaded, perimetreNoms]);

  const items = useMemo(() => {
    const terminauxById = Object.fromEntries((data.terminaux || []).map((terminal) => [String(terminal.id), terminal]));
    const rows20xx = buildMaintenancePlanningRows({ planningEntries: data.planning20xx, terminauxById, interventions: data.interventions });
    const series = campagneSeries(campagnes);
    const byCampagne = new Map((campagnes || []).map((campagne) => [String(campagne.id), { nom: campagne.nom, bar: series.get(String(campagne.id)) }]));
    const enrich = (item, zone) => {
      const campagne = item.campagneId != null ? byCampagne.get(String(item.campagneId)) : null;
      return {
        ...item,
        zoneNom: zone?.zone_nom || '',
        campagneNom: campagne?.nom || '',
        serie: campagne ? { label: campagne.nom, bar: campagne.bar } : undefined,
        recherche: [item.recherche, campagne?.nom, zone?.zone_nom].filter(Boolean).join(' '),
        editable: false,
      };
    };
    // Interventions 20XX réalisées hors planning : celles qu'aucun créneau planifié n'a déjà comptées,
    // dans le périmètre affiché (les interventions des techniciens planifiés peuvent être ailleurs).
    const matched = new Set(rows20xx.flatMap((row) => (row.matchedInterventions || []).map((intervention) => String(intervention.id))));
    const agenceById = new Map((reference.agences || []).map((row) => [String(row.id), row]));
    const norm = (value) => String(value ?? '').trim().toLowerCase();
    const scopeNoms = agenceNom ? new Set([norm(agenceNom)]) : perimetreNoms ? new Set(perimetreNoms.map(norm)) : null;
    const technicienNoms = new Map((realisees.techniciens || []).map((row) => [String(row.id), [row.prenom, row.nom].filter(Boolean).join(' ') || row.matricule]));
    const realisedTerminaux = Object.fromEntries((realisees.terminaux || []).map((terminal) => [String(terminal.id), terminal]));
    const realised20xx = (realisees.interventions || [])
      .filter((intervention) => !matched.has(String(intervention.id)) && intervention.statut !== 'Annulée' && intervention.geo_refused !== true)
      .map((intervention) => {
        const terminal = realisedTerminaux[String(intervention.terminal_id)] || null;
        return { intervention, terminal, agence: terminal ? agenceById.get(String(terminal.agence_id)) || null : null };
      })
      .filter(({ agence }) => !scopeNoms || (agence && scopeNoms.has(norm(agence.nom))));
    return withPendingValidations([
      ...rows20xx.map((row) => enrich(maintenancePlanningItem(row, today), zoneOf({ nom: row.agence_nom || row.agenceNom }, '20xx'))),
      ...(data.planningMobi || []).map((row) => enrich(mobiPlanningItem(row, today), zoneOf({ codePointVente: row.code_point_vente, agenceNom: row.agence_nom }, 'mobi'))),
      ...realised20xx.map(({ intervention, terminal, agence }) => enrich(maintenanceInterventionItem(intervention, {
        terminal, agence, technicienNom: technicienNoms.get(String(intervention.technicien_id)) || '',
      }), zoneOf({ nom: agence?.nom }, '20xx'))),
      ...(realisees.mobiInterventions || []).map((row) => enrich(mobiInterventionItem(row), zoneOf({ codePointVente: row.code_point_vente, agenceNom: row.agence_nom }, 'mobi'))),
    ], pendingValidations || [], { canValidate: Boolean(onValidationOpen) });
  }, [data, realisees, campagnes, zoneOf, today, pendingValidations, onValidationOpen, reference.agences, agenceNom, perimetreNoms]);
  const legend = pendingValidations ? [...PLANNING_LEGEND, PLANNING_LEGEND_A_VALIDER] : PLANNING_LEGEND;
  const openValidation = (item) => { if (item.validationId != null) onValidationOpen?.(item.validationId); };

  // KPI : interventions de la période affichée, avec les filtres en cours.
  const inPeriod = useMemo(() => filterBoardItems(items, filters, search).filter((item) => item.date >= bounds.from && item.date <= bounds.to && item.etat !== 'annulee'), [items, filters, search, bounds]);
  const kpi = useMemo(() => inPeriod.reduce((acc, item) => {
    acc.total += 1;
    acc[item.etat] = (acc[item.etat] || 0) + 1;
    if (item.cible === 'mobi') acc.mobi += 1; else acc.t20xx += 1;
    if (item.campagneNom) acc.campagne += 1;
    return acc;
  }, { total: 0, t20xx: 0, mobi: 0, campagne: 0 }), [inPeriod]);

  const filterKeys = agence
    ? ['terminal', 'campagne', 'technicien', 'creneau', 'etat']
    : perimetre
      ? ['terminal', ...(zonesEnabled ? ['zone'] : []), 'campagne', ...(perimetreKind === 'tout' ? ['region'] : []), 'agence', 'technicien', 'creneau', 'etat']
      : ['terminal', ...(zonesEnabled ? ['zone'] : []), 'campagne', 'region', 'agence', 'creneau', 'etat'];
  const techniciens = useMemo(() => [...new Map(items.filter((item) => item.technicienId && item.technicienId !== 'undefined').map((item) => [item.technicienId, { id: item.technicienId, nom: item.technicienNom }])).values()], [items]);
  const sortItems = (items) => [...items].sort((a, b) => a.date.localeCompare(b.date) || (a.creneau === b.creneau ? 0 : a.creneau === 'matin' ? -1 : 1)).slice(0, LIST_LIMIT);
  const listView = (visibleItems) => (visibleItems.length === 0 ? <EmptyState compact plain icon={CalendarDays} title="Aucune intervention sur cette période" /> : isPhone ? (
    // Téléphone : une ligne par intervention (date · agence, créneau, état), détails à déplier.
    <MobileDetailsList
      data-mon-planning-mobile
      items={sortItems(visibleItems)}
      getKey={(item) => item.key}
      title={(item) => <span>{formatDay(item.date)} · <span translate="no">{item.titre}</span></span>}
      status={(item) => ({ label: ETAT_LABELS[item.etat] || item.etat, tone: ETAT_TONES[item.etat] || 'neutral' })}
      date={(item) => CRENEAU_LABELS[item.creneau]}
      details={(item) => [
        ['Terminaux', CIBLE_LABELS[item.cible]],
        supervision ? ['Technicien', <span key="t" translate="no">{item.technicienNom || '—'}</span>] : null,
        zonesEnabled && !agence ? ['Zone', <span key="z" translate="no">{item.zoneNom || '—'}</span>] : null,
        ['Campagne', item.serie ? <span key="c" className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.serie.bar}`} aria-hidden="true" /><span translate="no">{item.campagneNom}</span></span> : null],
        item.validationId != null && onValidationOpen
          ? ['Action', <Button key="v" type="button" size="sm" variant="outline" className="h-8" onClick={() => openValidation(item)}>Signer et valider</Button>]
          : null,
      ].filter(Boolean)}
    />
  ) : (
    <Table className="responsive-cards">
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Terminaux</TableHead>
          <TableHead>Agence / point de vente</TableHead>
          {supervision ? <TableHead>Technicien</TableHead> : null}
          {zonesEnabled && !agence ? <TableHead>Zone</TableHead> : null}
          <TableHead>Campagne</TableHead>
          <TableHead>État</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sortItems(visibleItems).map((item) => (
          <TableRow key={item.key} data-mon-planning={item.titre}>
            <TableCell data-label="Date"><span className="font-medium text-foreground">{formatDay(item.date)}</span><span className="block text-xs text-muted-foreground">{CRENEAU_LABELS[item.creneau]}</span></TableCell>
            <TableCell data-label="Terminaux">{CIBLE_LABELS[item.cible]}</TableCell>
            <TableCell data-label="Agence / point de vente" translate="no">{item.titre}</TableCell>
            {supervision ? <TableCell data-label="Technicien" translate="no">{item.technicienNom || '—'}</TableCell> : null}
            {zonesEnabled && !agence ? <TableCell data-label="Zone" translate="no">{item.zoneNom || '—'}</TableCell> : null}
            <TableCell data-label="Campagne">
              {item.serie ? <span className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.serie.bar}`} aria-hidden="true" /><span translate="no">{item.campagneNom}</span></span> : <span className="text-muted-foreground">—</span>}
            </TableCell>
            <TableCell data-label="État">
              <StatusBadge tone={ETAT_TONES[item.etat] || 'neutral'}>{ETAT_LABELS[item.etat] || item.etat}</StatusBadge>
              {item.validationId != null && onValidationOpen ? (
                <Button type="button" size="sm" variant="outline" className="ml-2" onClick={() => openValidation(item)}>Signer et valider</Button>
              ) : null}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ));

  return (
    <div className="space-y-6">
      <Card variant="accent">
        <CardHeader>
          {agence
            ? <PageHeader icon={<CalendarRange />} title="Planning Maintenance" description="Toutes les interventions planifiées dans votre agence : Terminaux 20XX, Terminaux MOBI et campagnes." />
            : perimetre
              ? (
                <PageHeader
                  icon={<CalendarRange />}
                  title="Planning Maintenance"
                  description={perimetreKind === 'tout'
                    ? 'Toutes les interventions planifiées dans le réseau : Terminaux 20XX, Terminaux MOBI et campagnes.'
                    : perimetreKind === 'secteur'
                      ? `Toutes les interventions planifiées dans les agences du secteur ${perimetreValue || '—'} : Terminaux 20XX, Terminaux MOBI et campagnes.`
                      : `Toutes les interventions planifiées dans les agences de la région ${perimetreValue || '—'} : Terminaux 20XX, Terminaux MOBI et campagnes.`}
                />
              )
              : <PageHeader icon={<CalendarRange />} title="Mon planning" description="Toutes vos interventions planifiées : Terminaux 20XX, Terminaux MOBI et campagnes." />}
        </CardHeader>
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5" data-mon-planning-kpi>
        <KpiStatCard icon={CalendarRange} label="Interventions" value={kpi.total} helper={`${kpi.t20xx} Terminaux 20XX · ${kpi.mobi} MOBI · ${kpi.campagne} de campagne`} tone="blue" />
        <KpiStatCard icon={CalendarClock} label="À venir" value={kpi.a_venir || 0} helper="Sur la période affichée." tone="blue" />
        <KpiStatCard icon={CalendarCheck2} label="Aujourd'hui" value={kpi.aujourdhui || 0} helper="Prévues aujourd'hui." tone="primary" />
        <KpiStatCard icon={AlertTriangle} label="En retard" value={kpi.en_retard || 0} helper="Date passée, pas encore réalisées." tone="red" />
        <KpiStatCard icon={CheckCircle2} label="Réalisées" value={kpi.realisee || 0} helper="Sur la période affichée." tone="emerald" />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-primary">
            <CalendarDays className="h-5 w-5 shrink-0" />
            {agenceNom
              ? <span>Calendrier des interventions - <span translate="no">{agenceNom}</span></span>
              : perimetre ? 'Calendrier des interventions du périmètre' : 'Calendrier de mes interventions MOBI et 20XX'}
          </CardTitle>
          <CardDescription>
            {/* Téléphone : la légende seule ; le bouton Filtres montre déjà les filtres disponibles. */}
            <span className="sm:hidden">Liseré de couleur : intervention d'une campagne.</span>
            <span className="hidden sm:inline">
              {perimetre
                ? "Liseré de couleur : intervention d'une campagne. Filtrez par terminaux (20XX, MOBI ou un point de vente), campagne, agence ou technicien."
                : agence
                ? "Liseré de couleur : intervention d'une campagne. Filtrez par terminaux (20XX, MOBI ou un point de vente), campagne ou technicien."
                : "Liseré de couleur : intervention d'une campagne. Filtrez par terminaux (20XX, MOBI ou un point de vente), zone, campagne, région ou agence."}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <CampagneLegend
            campagnes={campagnesOfItems(items)}
            selected={filters.campagne || []}
            onChange={(noms) => setFilters((current) => ({ ...current, campagne: noms }))}
          />
          <PlanningBoard
            items={items}
            legend={legend}
            onItemClick={onValidationOpen ? openValidation : null}
            filters={filters}
            setFilters={setFilters}
            search={search}
            setSearch={setSearch}
            view={view}
            setView={setView}
            day={day}
            setDay={setDay}
            agences={reference.agences}
            techniciens={techniciens}
            filterKeys={filterKeys}
            hideMap={Boolean(agence)}
            loading={!loaded}
            listView={listView}
            mapTitle={agence ? 'Interventions de l’agence' : perimetre ? 'Interventions du périmètre' : 'Mes interventions'}
            mapDescription={(label) => (agence ? `Interventions prévues le ${label}.` : perimetre ? `Agences avec une intervention le ${label}.` : `Agences où vous intervenez le ${label}.`)}
            mapEmpty="Aucune intervention ce jour avec les filtres actuels."
            emptyLabel="Aucune intervention ce jour."
          />
        </CardContent>
      </Card>
    </div>
  );
};

export default MonPlanningTechnicien;
