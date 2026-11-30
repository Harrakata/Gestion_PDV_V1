import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarClock, CalendarDays, CheckCircle2, ChevronDown, ListChecks, Megaphone } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import PlanningBoard from '@/components/planning/PlanningBoard';
import { PLANNING_LEGEND, maintenancePlanningItem, mobiPlanningItem } from '@/components/planning/planningItems';
import { EMPTY_BOARD_FILTERS, campagneSeries, campagnesOfItems } from '@/lib/planningBoard';
import CampagneLegend from '@/components/planning/CampagneLegend';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { supabase } from '@/lib/supabaseClient';
import { reportError } from '@/lib/errors';
import { buildMaintenancePlanningRows } from '@/lib/maintenancePlanning';
import { CRENEAU_LABELS } from '@/features/mobi/mobiPlanningModel';
import {
  CAMPAGNE_STATUTS, CIBLE_LABELS, ECHEANCE_ETATS, ECHEANCE_ETAT_META, MODES, MODE_LABELS, PERIODICITE_LABELS, echeanceEtat, todayKey,
} from '@/features/campagnes/campagnesModel';
import { createCampagnesRepository, isCampagnesNotInstalledError } from '@/features/campagnes/campagnesRepository';
import PlanningProposalEditor, { formatDay } from '@/components/campagnes/PlanningProposalEditor';

const EMPTY = { campagnes: [], echeances: [], planning: {} };

/**
 * Espace Technicien → Campagnes : toutes les campagnes en cours où le technicien a des
 * interventions, avec leur date prévue et leur état. Quand la campagne est « planifiée par les
 * techniciens », il planifie ici celles de sa zone ; elles rejoignent son planning 20XX et MOBI.
 * Espace Chef d'agence → Campagnes (prop `agence` : { nom, code }) : les interventions de son
 * agence, avec leur technicien, en lecture seule.
 */
const CampagnesTechnicienPanel = ({ technicien = null, agence = null }) => {
  const { toast } = useToast();
  const repository = useMemo(() => createCampagnesRepository(supabase), []);
  const [data, setData] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [notInstalled, setNotInstalled] = useState(false);
  const me = !agence && technicien?.id != null ? String(technicien.id) : null;
  const agenceCode = agence?.code != null ? String(agence.code).trim() : '';
  const agenceNom = agence?.nom ? String(agence.nom).trim() : '';
  const scopeReady = Boolean(me || agenceCode || agenceNom);
  const myName = [technicien?.prenom, technicien?.nom].filter(Boolean).join(' ') || technicien?.matricule || 'Technicien';
  const today = todayKey();
  // Calendrier des interventions de campagne (mêmes vues que les planifications).
  const [boardView, setBoardView] = useState('month');
  const [boardDay, setBoardDay] = useState(today);
  const [boardFilters, setBoardFilters] = useState(EMPTY_BOARD_FILTERS);
  const [boardSearch, setBoardSearch] = useState('');
  const boardMoved = useRef(false);
  const moveBoardDay = (value) => { boardMoved.current = true; setBoardDay(value); };
  const [agencesRef, setAgencesRef] = useState([]);
  // Cartes de campagne dépliées : par défaut, celles où le technicien a des interventions à planifier
  // (ou la seule campagne) ; le choix de l'utilisateur l'emporte ensuite.
  const [openOverrides, setOpenOverrides] = useState({});
  const toggleOpen = (id, open) => setOpenOverrides((current) => ({ ...current, [id]: !open }));
  useEffect(() => {
    let active = true;
    repository.referenceData().then((ref) => { if (active) setAgencesRef(ref.agences || []); }).catch((error) => reportError(error, { where: 'CampagnesTechnicienPanel' }));
    return () => { active = false; };
  }, [repository]);

  useLiveRefresh('mes-campagnes', [{
    key: 'echeances',
    tables: ['campagne_echeances', 'mobi_planning', 'planning_maintenance'],
    load: async () => {
      try {
        const [campagnes, echeances] = await Promise.all([
          repository.listCampagnes(),
          agence ? repository.listEcheances({ agenceCode: agenceCode || null, agenceNom: agenceCode ? null : agenceNom }) : repository.listEcheances({ technicienId: me }),
        ]);
        // Plannings liés (date prévue, exécution) des seules campagnes en cours qui me concernent.
        const mine = new Set((echeances || []).map((e) => String(e.campagne_id)));
        const enCours = (campagnes || []).filter((campagne) => campagne.statut === CAMPAGNE_STATUTS.LANCEE && mine.has(String(campagne.id)));
        const plannings = await Promise.all(enCours.map((campagne) => repository.campaignPlanning(campagne).catch((error) => {
          reportError(error, { where: 'CampagnesTechnicienPanel' });
          return { planning20xx: [], planningMobi: [], interventions: [], terminaux: [] };
        })));
        setData({ campagnes: campagnes || [], echeances: echeances || [], planning: Object.fromEntries(enCours.map((campagne, index) => [String(campagne.id), plannings[index]])) });
        setNotInstalled(false);
      } catch (error) {
        if (isCampagnesNotInstalledError(error)) setNotInstalled(true);
        else reportError(error, { where: 'CampagnesTechnicienPanel' });
      } finally {
        setLoaded(true);
      }
    },
  }], { enabled: scopeReady, resetKey: `${me || ''}:${agenceCode}:${agenceNom}` });

  const groups = useMemo(() => data.campagnes
    .filter((campagne) => campagne.statut === CAMPAGNE_STATUTS.LANCEE)
    .map((campagne) => {
      const linked = data.planning[String(campagne.id)] || { planning20xx: [], planningMobi: [], interventions: [], terminaux: [] };
      const terminauxById = Object.fromEntries((linked.terminaux || []).map((terminal) => [String(terminal.id), terminal]));
      const rows20xx = buildMaintenancePlanningRows({ planningEntries: linked.planning20xx, terminauxById, interventions: linked.interventions });
      const context = {
        today,
        planning20xx: new Map(rows20xx.map((row) => [String(row.id), row.executionStatus])),
        planningMobi: new Map((linked.planningMobi || []).map((row) => [String(row.id), row])),
      };
      const dates = new Map([
        ...rows20xx.map((row) => [`20xx:${row.id}`, { date: String(row.date_planification).slice(0, 10), creneau: row.creneau }]),
        ...(linked.planningMobi || []).map((row) => [`mobi:${row.id}`, { date: String(row.date_prevue).slice(0, 10), creneau: row.creneau }]),
      ]);
      const mine = data.echeances
        .filter((e) => e.campagne_id === campagne.id)
        .map((e) => ({ e, etat: echeanceEtat(e, context), prevue: e.planning_ref != null ? dates.get(`${e.cible}:${e.planning_ref}`) || null : null }))
        .filter(({ etat }) => etat !== ECHEANCE_ETATS.ANNULEE)
        .sort((a, b) => (a.prevue?.date || '9999').localeCompare(b.prevue?.date || '9999') || String(a.e.periode_debut).localeCompare(String(b.e.periode_debut)));
      const parTechnicien = campagne.mode_planification === MODES.TECHNICIEN && Boolean(me);
      // Éléments du calendrier : plannings liés à ces interventions.
      const refs = new Set(mine.filter(({ e }) => e.planning_ref != null).map(({ e }) => `${e.cible}:${e.planning_ref}`));
      const boardItems = [
        ...rows20xx.filter((row) => refs.has(`20xx:${row.id}`)).map((row) => maintenancePlanningItem(row, today)),
        ...(linked.planningMobi || []).filter((row) => refs.has(`mobi:${row.id}`)).map((row) => mobiPlanningItem(row, today)),
      ];
      return {
        campagne,
        parTechnicien,
        rows: mine,
        boardItems,
        aPlanifier: parTechnicien ? mine.filter(({ e }) => e.statut === 'a_planifier' && e.periode_fin >= today).map(({ e }) => e) : [],
        counts: {
          aPlanifier: mine.filter(({ etat }) => etat === ECHEANCE_ETATS.A_PLANIFIER || etat === ECHEANCE_ETATS.NON_PLANIFIEE).length,
          planifiees: mine.filter(({ etat }) => etat === ECHEANCE_ETATS.PLANIFIEE).length,
          enRetard: mine.filter(({ etat }) => etat === ECHEANCE_ETATS.EN_RETARD).length,
          realisees: mine.filter(({ etat }) => etat === ECHEANCE_ETATS.REALISEE).length,
        },
      };
    })
    .filter((group) => group.rows.length), [data, today, me]);

  // KPI de l'ensemble des campagnes, et calendrier (une couleur par campagne).
  const totals = useMemo(() => groups.reduce((acc, group) => ({
    aPlanifier: acc.aPlanifier + group.counts.aPlanifier,
    planifiees: acc.planifiees + group.counts.planifiees,
    enRetard: acc.enRetard + group.counts.enRetard,
    realisees: acc.realisees + group.counts.realisees,
  }), { aPlanifier: 0, planifiees: 0, enRetard: 0, realisees: 0 }), [groups]);
  const isOpen = (id, needsAction) => (id in openOverrides ? openOverrides[id] : needsAction || groups.length === 1);
  const totalUtiles = totals.aPlanifier + totals.planifiees + totals.enRetard + totals.realisees;
  const series = useMemo(() => campagneSeries(data.campagnes), [data.campagnes]);
  const boardItems = useMemo(() => groups.flatMap((group) => group.boardItems.map((item) => ({
    ...item,
    campagneNom: group.campagne.nom,
    serie: { label: group.campagne.nom, bar: series.get(String(group.campagne.id)) },
    recherche: `${item.recherche} ${group.campagne.nom}`,
    editable: false,
  }))), [groups, series]);
  useEffect(() => {
    if (boardMoved.current || !boardItems.length) return;
    const dates = boardItems.filter((item) => item.etat !== 'annulee').map((item) => item.date).sort();
    const next = dates.find((date) => date >= today) || dates[dates.length - 1];
    if (next) setBoardDay(next);
  }, [boardItems, today]);

  const header = (
    <Card variant="accent">
      <CardHeader>
        <PageHeader
          icon={<Megaphone />}
          title="Campagnes"
          description={agence
            ? "Interventions de campagne prévues dans votre agence : date, technicien et état d'avancement."
            : 'Vos interventions de campagne et leurs dates ; quand la campagne vous le confie, planifiez ici celles de votre zone.'}
        />
      </CardHeader>
    </Card>
  );

  if (notInstalled) {
    return <div className="space-y-4">{header}<Card><CardContent className="p-6"><EmptyState compact title="Campagnes non installées" description="Contactez l'exploitation." /></CardContent></Card></div>;
  }

  return (
    <div className="space-y-4">
      {header}
      {groups.length ? (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5" data-campagnes-kpi>
            <KpiStatCard icon={Megaphone} label="Campagnes en cours" value={groups.length} helper={`${totalUtiles} intervention(s) au total`} tone="blue" />
            <KpiStatCard icon={ListChecks} label="À planifier" value={totals.aPlanifier} helper="Pas encore de date." tone="amber" />
            <KpiStatCard icon={CalendarClock} label="Planifiées" value={totals.planifiees} helper="À réaliser." tone="blue" />
            <KpiStatCard icon={AlertTriangle} label="En retard" value={totals.enRetard} helper="Date passée, pas d'intervention." tone="red" />
            <KpiStatCard icon={CheckCircle2} label="Réalisées" value={totals.realisees} helper={totalUtiles ? `${Math.round((totals.realisees * 100) / totalUtiles)} % des interventions.` : 'Intervention enregistrée.'} tone="emerald" />
          </div>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2"><CalendarDays className="h-5 w-5 text-primary" /> Planning des campagnes</CardTitle>
              <CardDescription>{agence ? 'Interventions de campagne planifiées dans votre agence ; liseré de couleur : la campagne.' : 'Vos interventions de campagne planifiées ; liseré de couleur : la campagne.'}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <CampagneLegend
                campagnes={campagnesOfItems(boardItems)}
                selected={boardFilters.campagne || []}
                onChange={(noms) => setBoardFilters((current) => ({ ...current, campagne: noms }))}
              />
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
                agences={agencesRef}
                hideMap={Boolean(agence)}
                filterKeys={agence ? ['terminal', 'campagne', 'technicien', 'etat'] : ['terminal', 'campagne', 'region', 'agence', 'etat']}
                techniciens={[...new Map(boardItems.map((item) => [item.technicienId, { id: item.technicienId, nom: item.technicienNom }])).values()]}
                mapTitle="Interventions de campagne"
                mapDescription={(label) => `Agences avec une intervention de campagne le ${label}.`}
                mapEmpty="Aucune intervention de campagne ce jour avec les filtres actuels."
                emptyLabel="Aucune intervention de campagne ce jour."
              />
            </CardContent>
          </Card>
        </>
      ) : null}
      {loaded && groups.length === 0 ? (
        <Card><CardContent className="p-6"><EmptyState compact plain icon={Megaphone} title="Aucune intervention de campagne" description={agence ? 'Aucune campagne en cours ne concerne votre agence.' : "L'exploitation vous préviendra quand une campagne concernera votre zone."} /></CardContent></Card>
      ) : (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2"><Megaphone className="h-5 w-5 text-primary" /> {agence ? 'Campagnes de l’agence' : 'Mes campagnes'}</CardTitle>
            <CardDescription>Même couleur que dans le planning. Dépliez une campagne pour voir ses interventions.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {groups.map(({ campagne, parTechnicien, rows, aPlanifier, counts }) => {
              const open = isOpen(campagne.id, parTechnicien && aPlanifier.length > 0);
              const total = counts.aPlanifier + counts.planifiees + counts.enRetard + counts.realisees;
              const taux = total ? Math.round((counts.realisees * 100) / total) : 0;
              const bar = series.get(String(campagne.id));
              return (
                <section key={campagne.id} className="overflow-hidden rounded-xl border border-border bg-card" data-campagne={campagne.nom}>
                  <button
                    type="button"
                    onClick={() => toggleOpen(campagne.id, open)}
                    aria-expanded={open}
                    className="flex w-full items-stretch gap-3 text-left hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className={`w-1.5 shrink-0 ${bar}`} aria-hidden="true" />
                    <span className="flex min-w-0 flex-1 flex-col gap-2 py-3 pr-3 sm:flex-row sm:items-center sm:justify-between">
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground" translate="no">{campagne.nom}</span>
                          <span className="text-xs text-muted-foreground">{MODE_LABELS[campagne.mode_planification]}</span>
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {`${(campagne.cibles || []).map((cible) => CIBLE_LABELS[cible]).join(' + ')} · ${campagne.nb_interventions} · ${PERIODICITE_LABELS[campagne.periodicite]} · ${formatDay(campagne.date_debut)} → ${formatDay(campagne.date_fin)}`}
                        </span>
                        <span className="mt-1.5 flex flex-wrap gap-1">
                          {counts.enRetard ? <StatusBadge tone="danger">{`${counts.enRetard} en retard`}</StatusBadge> : null}
                          {counts.aPlanifier ? <StatusBadge tone="warning">{`${counts.aPlanifier} à planifier`}</StatusBadge> : null}
                          {counts.planifiees ? <StatusBadge tone="info">{`${counts.planifiees} planifiée(s)`}</StatusBadge> : null}
                          {counts.realisees ? <StatusBadge tone="success">{`${counts.realisees} réalisée(s)`}</StatusBadge> : null}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-3">
                        <span className="w-36">
                          <span className="flex justify-between text-xs"><span className="text-muted-foreground">Réalisation</span><span className="font-semibold text-foreground">{`${taux} %`}</span></span>
                          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-success" style={{ width: `${taux}%` }} /></span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">{`${counts.realisees} / ${total} intervention(s)`}</span>
                        </span>
                        <ChevronDown className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
                      </span>
                    </span>
                  </button>
                  {open ? (
                    <div className="space-y-4 border-t border-border p-3">
                      <Table className="responsive-cards" containerClassName="max-h-[420px]">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Date prévue</TableHead>
                            <TableHead>Terminaux</TableHead>
                            <TableHead>Agence / point de vente</TableHead>
                            {agence ? <TableHead>Technicien</TableHead> : null}
                            <TableHead>Période</TableHead>
                            <TableHead>État</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {rows.map(({ e, etat, prevue }) => (
                            <TableRow key={e.id} data-mon-intervention={e.code_point_vente || e.agence_nom}>
                              <TableCell data-label="Date prévue" data-date-prevue={prevue?.date || ''}>
                                {prevue?.date
                                  ? <><span className="font-medium text-foreground">{formatDay(prevue.date)}</span>{CRENEAU_LABELS[prevue.creneau] ? <span className="block text-xs text-muted-foreground">{CRENEAU_LABELS[prevue.creneau]}</span> : null}</>
                                  : <span className="text-muted-foreground">{agence ? 'À planifier' : parTechnicien ? 'À planifier' : "Planifiée par l'Exploitation"}</span>}
                              </TableCell>
                              <TableCell data-label="Terminaux">{CIBLE_LABELS[e.cible]}</TableCell>
                              <TableCell data-label="Agence / point de vente"><span translate="no">{e.agence_nom}</span>{e.code_point_vente ? <span className="block text-xs text-muted-foreground" translate="no">{e.code_point_vente}</span> : null}</TableCell>
                              {agence ? <TableCell data-label="Technicien" translate="no">{e.technicien_nom || '—'}</TableCell> : null}
                              <TableCell data-label="Période" className="text-xs text-muted-foreground">{`${formatDay(e.periode_debut)} → ${formatDay(e.periode_fin)}`}</TableCell>
                              <TableCell data-label="État"><StatusBadge tone={ECHEANCE_ETAT_META[etat].tone}>{ECHEANCE_ETAT_META[etat].label}</StatusBadge></TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                      {parTechnicien && aPlanifier.length ? (
                        <div className="space-y-2 rounded-xl border border-border p-3">
                          <p className="text-sm font-semibold text-foreground">Planifier mes interventions</p>
                          <PlanningProposalEditor
                            key={aPlanifier.length}
                            echeances={aPlanifier}
                            loadExisting={repository.existingPlanning}
                            campagneFin={campagne.date_fin}
                            onValidate={async (lignes) => {
                              await repository.planifier({ campagneId: campagne.id, lignes: lignes.map((ligne) => ({ ...ligne, technicien_id: me, technicien_nom: myName })), auteur: myName });
                              toast({ title: 'Planning enregistré', description: `${lignes.length} intervention(s) planifiée(s).`, className: 'bg-success text-success-foreground' });
                            }}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default CampagnesTechnicienPanel;
