import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, List, MapPinned, PlusCircle, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Combobox } from '@/components/ui/Combobox';
import EmptyState from '@/components/ui/empty-state';
import MobileFilterBar, { filterLabels } from '@/components/ui/mobile-filter-bar';
import MaintenanceAgenciesMap from '@/components/maintenance/MaintenanceAgenciesMap';
import MobilePlanningCalendar from '@/components/planning/MobilePlanningCalendar';
import PlanningItemDetailsDialog from '@/components/planning/PlanningItemDetailsDialog';
import { useIsPhone } from '@/hooks/useIsPhone';
import { WEEKDAYS_SHORT, appLocale } from '@/i18n/language';
import { addDays, localDate, periodBounds } from '@/features/mobi/mobiPlanningModel';
import { EMPTY_BOARD_FILTERS, terminalValueOfPoint, distinctValues, filterBoardItems, groupBoardItemsByDay } from '@/lib/planningBoard';

const ALL = '__all__';
const CRENEAU_LABELS = { matin: 'Matin', apres_midi: 'Après-midi' };
const CIBLE_LABELS = { '20xx': 'Terminaux 20XX', mobi: 'Terminaux MOBI' };
const withAll = (label, options) => [{ value: ALL, label }, ...options];
export const formatBoardDay = (value) => {
  const [y, m, d] = String(value || '').slice(0, 10).split('-').map(Number);
  return y ? new Date(y, m - 1, d).toLocaleDateString(appLocale(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
};

/**
 * Tableau de planning : calendrier (mois, semaine, navigation, date), carte des agences du jour
 * choisi, liste éventuelle ; filtres Régions, Agences, Techniciens, Créneaux, États (et Terminaux
 * si plusieurs cibles) et recherche, comme la Planification 20XX.
 *
 * @param items      éléments (cf. src/lib/planningBoard.js), avec en plus `editable` et `icon`
 * @param legend     [{ etat, label, dot, pin }] : couleurs par état
 * @param filters / setFilters, search / setSearch : filtres tenus par la page (indicateurs, copie)
 * @param view / setView ('month' | 'week'), day / setDay (AAAA-MM-JJ)
 * @param listView   (élémentsFiltrés) => contenu de la vue liste (absente si non fournie)
 * @param onItemClick, onAdd (jour) : actions (facultatives)
 * @param toolbarExtra boutons ajoutés à la barre d'actions (copie de période…)
 */
const PlanningBoard = ({
  items = [], legend = [], filters = EMPTY_BOARD_FILTERS, setFilters, search = '', setSearch, view, setView, day, setDay,
  techniciens = [], agences = [], showCibleFilter = false, listView = null, onItemClick = null, onAdd = null,
  toolbarExtra = null, loading = false, mapTitle, mapDescription, mapEmpty, emptyLabel = 'Aucune intervention ce jour.',
  filterKeys = null, hideMap = false,
}) => {
  const isPhone = useIsPhone();
  const today = localDate();
  const [display, setDisplay] = useState('calendrier');
  const [showMap, setShowMap] = useState(false);
  // Clic sur une intervention : l'action de l'écran (modifier, réaliser, ouvrir la campagne) quand
  // elle existe pour cette intervention ; sinon ses détails, en lecture.
  const [detailItem, setDetailItem] = useState(null);
  const openItem = (item) => (onItemClick && item.editable ? onItemClick(item) : setDetailItem(item));
  const bounds = useMemo(() => periodBounds(view, day), [view, day]);
  const filtered = useMemo(() => filterBoardItems(items, filters, search), [items, filters, search]);
  const byDay = useMemo(() => groupBoardItemsByDay(filtered), [filtered]);
  const inPeriod = useMemo(() => filtered.filter((item) => item.date >= bounds.from && item.date <= bounds.to), [filtered, bounds]);
  const legendByEtat = useMemo(() => Object.fromEntries(legend.map((entry) => [entry.etat, entry])), [legend]);

  // ── Filtres (le premier choix sert de titre, comme dans la Planification 20XX) ──
  // Index calculés une fois par jeu de données (et non à chaque frappe dans la recherche).
  const regionOf = useMemo(() => new Map(agences.map((agence) => [String(agence.nom), agence.region])), [agences]);
  const index = useMemo(() => {
    const itemRegion = new Map();
    const pointAgences = new Map(); // point de vente → agences
    const cibles = new Set();
    items.forEach((item) => {
      cibles.add(item.cible);
      if (item.agenceNom && !itemRegion.has(item.agenceNom)) itemRegion.set(item.agenceNom, item.region);
      if (item.pointVente) {
        if (!pointAgences.has(item.pointVente)) pointAgences.set(item.pointVente, new Set());
        pointAgences.get(item.pointVente).add(item.agenceNom);
      }
    });
    return {
      itemRegion, pointAgences, cibles,
      cibleValues: distinctValues(items.map((item) => item.cible)),
      mobiPoints: distinctValues(items.filter((item) => item.cible === 'mobi').map((item) => item.pointVente)),
      zones: distinctValues(items.map((item) => item.zoneNom)),
      campagnes: distinctValues(items.map((item) => item.campagneNom)),
      points: distinctValues(items.map((item) => item.pointVente)),
      regions: distinctValues([...agences.map((agence) => agence.region), ...items.map((item) => item.region)]),
      agenceNames: distinctValues(items.map((item) => item.agenceNom)),
    };
  }, [items, agences]);
  const options = useMemo(() => {
    const inChosenAgencies = (code) => !filters.agence?.length || [...(index.pointAgences.get(code) || [])].some((nom) => filters.agence.includes(nom));
    return {
      cible: withAll('Terminaux', index.cibleValues.map((value) => ({ value, label: CIBLE_LABELS[value] || value }))),
      // « Terminaux » fusionné : 20XX, MOBI (tous) puis chaque point de vente MOBI.
      terminal: withAll('Terminaux', [
        ...['20xx', 'mobi'].filter((cible) => index.cibles.has(cible)).map((value) => ({ value, label: CIBLE_LABELS[value] || value })),
        ...index.mobiPoints.filter(inChosenAgencies).map((code) => ({ value: terminalValueOfPoint(code), label: `MOBI · ${code}` })),
      ]),
      zone: withAll('Zones', index.zones.map((value) => ({ value, label: value }))),
      campagne: withAll('Campagnes', index.campagnes.map((value) => ({ value, label: value }))),
      pointVente: withAll('Points de vente', index.points.filter(inChosenAgencies).map((value) => ({ value, label: value }))),
      region: withAll('Régions', index.regions.map((value) => ({ value, label: value }))),
      agence: withAll('Agences', index.agenceNames
        .filter((nom) => !filters.region.length || filters.region.includes(regionOf.get(nom) || index.itemRegion.get(nom)))
        .map((value) => ({ value, label: value }))),
      technicien: withAll('Techniciens', techniciens.map((technicien) => ({ value: String(technicien.id), label: [technicien.prenom, technicien.nom].filter(Boolean).join(' ') || technicien.matricule }))),
      creneau: withAll('Créneaux', Object.entries(CRENEAU_LABELS).map(([value, label]) => ({ value, label }))),
      etat: withAll('États', legend.map((entry) => ({ value: entry.etat, label: entry.label }))),
    };
  }, [index, filters.agence, filters.region, regionOf, techniciens, legend]);
  // Filtres affichés : par défaut ceux des planifications ; filterKeys les choisit (ex. Mon planning).
  const keys = filterKeys || [...(showCibleFilter ? ['cible'] : []), 'region', 'agence', 'technicien', 'creneau', 'etat'];
  const setFilter = (key, values) => setFilters((current) => ({
    ...current,
    [key]: (values || []).filter((value) => value !== ALL),
    ...(key === 'region' ? { agence: [], pointVente: [] } : {}),
    ...(key === 'agence' ? { pointVente: [] } : {}),
  }));
  const filterFields = keys.map((key) => (
    <Combobox key={key} multi options={options[key]} value={filters[key] || []} onSelect={(values) => setFilter(key, values)} searchPlaceholder="Rechercher…" emptyText="Aucun choix." />
  ));
  const activeLabels = keys.map((key) => filterLabels(filters[key] || [], options[key]));

  // ── Calendrier ──
  const calendarDays = useMemo(() => {
    const days = [];
    for (let key = bounds.from; key <= bounds.to; key = addDays(key, 1)) days.push(key);
    return days;
  }, [bounds]);
  const firstColumn = (new Date(`${bounds.from}T12:00:00`).getDay() + 6) % 7; // lundi = 0
  const periodLabel = view === 'month'
    ? new Date(`${day}T12:00:00`).toLocaleDateString(appLocale(), { month: 'long', year: 'numeric' })
    : `Semaine du ${formatBoardDay(bounds.from)}`;
  const shift = (direction) => setDay(view === 'month' ? (direction < 0 ? addDays(bounds.from, -1) : addDays(bounds.to, 1)) : addDays(day, 7 * direction));
  const subtitle = (item) => [item.serie?.label, CRENEAU_LABELS[item.creneau], item.technicienNom, legendByEtat[item.etat]?.label].filter(Boolean).join(' • ');

  // ── Carte : agences des interventions du jour choisi ──
  const agencesByName = useMemo(() => new Map(agences.map((agence) => [String(agence.nom).toLowerCase(), agence])), [agences]);
  // Carte : le jour choisi s'il a des interventions ; sinon toute la période affichée (mois ou
  // semaine), pour ne pas ouvrir une carte vide (jour sans intervention, par défaut aujourd'hui).
  const dayMapItems = (byDay[day] || []).filter((item) => item.etat !== 'annulee');
  const mapOnPeriod = dayMapItems.length === 0;
  const mapItems = mapOnPeriod ? inPeriod.filter((item) => item.etat !== 'annulee') : dayMapItems;
  const mapAgencies = [...new Map(mapItems.map((item) => {
    const agence = agencesByName.get(String(item.agenceNom).toLowerCase()) || { id: item.agenceNom, nom: item.agenceNom, region: item.region, adresse: '' };
    return [String(agence.id), agence];
  })).values()];
  const mapGroups = mapItems.map((item) => ({ id: item.key, agenceId: agencesByName.get(String(item.agenceNom).toLowerCase())?.id ?? item.agenceNom, agenceNom: item.agenceNom, regionNom: item.region, creneau: item.creneau }));

  const segment = (active, size = 'h-8') => `${size} rounded-none px-2 text-xs sm:px-3 ${active ? 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground' : ''}`;
  const pin = (item) => legendByEtat[item.etat]?.pin || 'bg-primary text-primary-foreground';

  return (
    <div className="space-y-4">
      {/* Période (mois/semaine, date) et affichage sur la même ligne ; l'affichage ne passe dessous que faute de place. */}
      <div className="flex flex-wrap items-center gap-1.5 lg:flex-nowrap lg:justify-between" data-board-toolbar>
        <div className="flex min-w-0 flex-[1_1_14rem] flex-wrap items-center gap-1.5 md:flex-auto lg:flex-nowrap">
          <div className="inline-flex shrink-0 items-center divide-x divide-border overflow-hidden rounded-lg border border-border">
            <Button type="button" size="sm" variant="ghost" className={segment(view === 'month')} onClick={() => setView('month')}>Mois</Button>
            <Button type="button" size="sm" variant="ghost" className={segment(view === 'week')} onClick={() => setView('week')} aria-label="Semaine">Sem.</Button>
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-0.5 md:rounded-lg md:border md:border-border md:bg-muted/20 md:px-1 md:py-0.5">
            <Button aria-label="Période précédente" variant="ghost" size="icon" className="hidden h-7 w-7 shrink-0 md:inline-flex" onClick={() => shift(-1)}><ChevronLeft className="h-4 w-4" /></Button>
            <p className="hidden min-w-0 flex-1 truncate px-1 text-center text-sm font-semibold capitalize text-foreground whitespace-nowrap md:block" aria-live="polite" data-periode>{periodLabel}</p>
            <Button aria-label="Période suivante" variant="ghost" size="icon" className="hidden h-7 w-7 shrink-0 md:inline-flex" onClick={() => shift(1)}><ChevronRight className="h-4 w-4" /></Button>
            <Input type="date" value={day} onChange={(event) => { if (event.target.value) setDay(event.target.value); }} className="h-7 w-[8.75rem] min-w-[6.75rem] shrink text-xs sm:w-[150px]" title="Aller à une date (calendrier et carte)" aria-label="Aller à une date" />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-muted/20 px-0.5 py-0.5 sm:px-1">
          <div className="inline-flex items-center divide-x divide-border overflow-hidden rounded-md border border-input">
            {listView ? (
              <>
                <Button type="button" size="sm" variant="ghost" className={segment(display === 'calendrier', 'h-7')} onClick={() => setDisplay('calendrier')} title="Calendrier"><CalendarDays className="h-4 w-4" /><span className="sr-only sm:not-sr-only sm:ml-1.5">Calendrier</span></Button>
                <Button type="button" size="sm" variant="ghost" className={segment(display === 'liste', 'h-7')} onClick={() => setDisplay('liste')} title="Liste"><List className="h-4 w-4" /><span className="sr-only sm:not-sr-only sm:ml-1.5">Liste</span></Button>
              </>
            ) : null}
            {hideMap ? null : (
              <Button type="button" size="sm" variant="ghost" className={segment(showMap, 'h-7')} onClick={() => setShowMap((value) => !value)} title={showMap ? 'Masquer la carte' : 'Visualiser sur la carte'}>
                <MapPinned className="h-4 w-4" /><span className="sr-only sm:not-sr-only sm:ml-1.5">{showMap ? 'Masquer la carte' : 'Visualiser sur carte'}</span>
              </Button>
            )}
            {toolbarExtra}
          </div>
        </div>
      </div>

      {isPhone ? (
        <MobileFilterBar search={search} onSearchChange={setSearch} searchLabel="Rechercher une agence, un point de vente, un technicien ou une consigne" active={activeLabels} onReset={() => { setFilters(EMPTY_BOARD_FILTERS); setSearch(''); }}>
          {filterFields}
        </MobileFilterBar>
      ) : (
        <div className={`grid grid-cols-2 gap-3 md:grid-cols-3 ${keys.length > 6 ? 'lg:grid-cols-4 2xl:grid-cols-5' : keys.length > 5 ? 'xl:grid-cols-6' : 'xl:grid-cols-5'}`}>
          {filterFields}
          <div className="col-span-full space-y-2">
            <p className="text-sm font-medium">Recherche</p>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Agence, point de vente, terminal, technicien, consigne..." className="pl-10" aria-label="Recherche" />
            </div>
          </div>
        </div>
      )}

      {showMap && !hideMap ? (
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm" data-carte>
          <MaintenanceAgenciesMap agencies={mapAgencies} groups={mapGroups} mode="planning" title={mapTitle} description={mapOnPeriod
            ? `Aucune intervention le ${formatBoardDay(day)} : agences des interventions de la période affichée (${periodLabel}). Cliquez sur un jour du calendrier pour le voir seul.`
            : mapDescription(formatBoardDay(day))} emptyMessage={mapOnPeriod ? 'Aucune intervention sur la période affichée avec les filtres actuels.' : mapEmpty} />
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        {legend.map((entry) => <span key={entry.etat} className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-full ${entry.dot}`} />{entry.label}</span>)}
      </div>

      {loading ? (
        <p className="py-8 text-center text-muted-foreground">Chargement…</p>
      ) : listView && display === 'liste' ? (
        listView(inPeriod)
      ) : isPhone ? (
        <MobilePlanningCalendar
          days={calendarDays.map((key) => new Date(`${key}T12:00:00`))}
          getItems={(date) => (byDay[localDate(date)] || []).map((item) => ({
            key: item.key, title: item.titre, subtitle: subtitle(item), badge: item.icon, badgeClass: pin(item), dot: legendByEtat[item.etat]?.dot,
            action: { label: `Ouvrir ${item.titre}`, icon: item.icon, onClick: () => openItem(item) },
          }))}
          selectedDate={new Date(`${day}T12:00:00`)}
          onSelectDate={(date) => setDay(localDate(date))}
          periodLabel={periodLabel}
          onPrev={() => shift(-1)}
          onNext={() => shift(1)}
          onAdd={onAdd ? (date) => onAdd(localDate(date)) : undefined}
          canAdd={(date) => Boolean(onAdd) && localDate(date) >= today}
          addLabel="Planifier"
          emptyLabel={emptyLabel}
          itemNoun="intervention"
        />
      ) : (
        <div className="planning-calendar overflow-hidden rounded-lg border border-border shadow-sm" data-calendrier>
          <div className="grid grid-cols-7 bg-muted/60">
            {(view === 'week' ? calendarDays.map((key) => new Date(`${key}T12:00:00`).toLocaleDateString(appLocale(), { weekday: 'short' })) : WEEKDAYS_SHORT).map((name, index) => (
              <div key={index} className="py-2 text-center text-xs font-bold uppercase tracking-widest text-muted-foreground">{name}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-border">
            {view === 'month' ? Array.from({ length: firstColumn }, (_, index) => <div key={`vide-${index}`} className="bg-muted/10" />) : null}
            {calendarDays.map((key) => {
              const weekday = new Date(`${key}T12:00:00`).getDay();
              const isWeekend = weekday === 0 || weekday === 6;
              const isToday = key === today;
              return (
                <div key={key} className={`group flex min-h-[90px] flex-col ${isWeekend ? 'bg-muted/50' : 'bg-card'} ${key === day ? 'ring-1 ring-inset ring-primary/40' : ''}`} data-jour={key}>
                  <div className={`flex items-center justify-between px-1.5 py-1 ${isToday ? 'bg-primary' : ''}`}>
                    <button type="button" className={`text-xs font-bold ${isToday ? 'text-primary-foreground' : 'text-foreground'}`} onClick={() => setDay(key)} aria-label={`Choisir le ${formatBoardDay(key)}`}>
                      {Number(key.slice(8, 10))}
                    </button>
                    {onAdd && key >= today ? (
                      <button type="button" aria-label={`Planifier le ${formatBoardDay(key)}`} className={`flex h-4 w-4 items-center justify-center rounded opacity-0 transition-all group-hover:opacity-100 ${isToday ? 'text-primary-foreground' : 'text-muted-foreground/30 hover:bg-primary/10 hover:text-primary'}`} onClick={() => onAdd(key)}>
                        <PlusCircle className="h-3 w-3" />
                      </button>
                    ) : null}
                  </div>
                  <div className="flex-1 space-y-0.5 px-1.5 py-1">
                    {(byDay[key] || []).map((item) => {
                      const clickable = true;
                      return (
                        <div
                          key={item.key}
                          role={clickable ? 'button' : undefined}
                          tabIndex={clickable ? 0 : undefined}
                          title={`${item.titre} • ${subtitle(item)}`}
                          onClick={() => openItem(item)}
                          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openItem(item); } }}
                          className={`flex items-center gap-1 ${clickable ? 'cursor-pointer hover:opacity-70' : ''}`}
                          data-planning-jour={item.titre}
                          data-serie={item.serie?.label}
                        >
                          {item.serie ? <span className={`h-7 w-1 shrink-0 rounded-full ${item.serie.bar}`} aria-hidden="true" /> : null}
                          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${pin(item)}`}>{item.icon}</span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium leading-tight text-foreground" translate="no">{item.titre}</p>
                            {item.serie ? <p className="truncate text-xs font-medium leading-tight text-muted-foreground" translate="no">{item.serie.label}</p> : null}
                            <p className="truncate text-xs leading-tight text-muted-foreground/70">{[CRENEAU_LABELS[item.creneau], legendByEtat[item.etat]?.label].filter(Boolean).join(' • ')}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {!loading && !inPeriod.length && display !== 'liste' ? <EmptyState compact plain icon={CalendarDays} title="Aucune intervention sur cette période" /> : null}
      <PlanningItemDetailsDialog item={detailItem} legend={legend} onClose={() => setDetailItem(null)} />
    </div>
  );
};

export default PlanningBoard;
