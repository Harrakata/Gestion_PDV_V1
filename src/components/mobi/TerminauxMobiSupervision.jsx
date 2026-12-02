import { useEffect, useMemo, useState } from 'react';
import { Building2, CalendarDays, MapPin, Search, Smartphone } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import EmptyState from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import PlanificationMobi from '@/components/mobi/PlanificationMobi';
import { usePageState } from '@/hooks/usePageState';
import { useIsPhone } from '@/hooks/useIsPhone';
import MobileDetailsList from '@/components/ui/mobile-details-list';
import { useSpaceTabEnabled } from '@/hooks/useSpaceTabEnabled';
import { supabase } from '@/lib/supabaseClient';
import { reportError } from '@/lib/errors';
import { activePoints, agenceNamesInPerimeter, pointMatches, pointsInPerimeter } from '@/features/mobi/mobiMaintenanceModel';
import { createMobiMaintenanceRepository } from '@/features/mobi/mobiMaintenanceRepository';
import { formatDay } from '@/components/campagnes/PlanningProposalEditor';

const ALL = '__all__';
const LIST_LIMIT = 300;

/**
 * Terminaux MOBI en supervision (chef de secteur, directeur régional ou général), en lecture :
 * points de vente Mobi actifs du périmètre et leur planning d'interventions. Sous-onglets
 * activables : `mobi.points-vente`, `mobi.planification`.
 * @param perimetre { kind: 'secteur' | 'region' | 'tout', value }
 * @param spaceKey  espace (réglage des sous-onglets) ; profile : profil d'espace de l'utilisateur
 */
const TerminauxMobiSupervision = ({ perimetre, spaceKey, profile = null }) => {
  const repository = useMemo(() => createMobiMaintenanceRepository(supabase), []);
  const isPhone = useIsPhone();
  const tabEnabled = useSpaceTabEnabled(spaceKey, profile);
  const views = [
    ...(tabEnabled('mobi.points-vente') ? ['points'] : []),
    ...(tabEnabled('mobi.planification') ? ['planification'] : []),
  ];
  const [tab, setTab] = usePageState(`${spaceKey}-mobi`, 'onglet', 'points');
  const current = views.includes(tab) ? tab : views[0];
  const [reference, setReference] = useState({ points: [], agences: [] });
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState('');
  const [agenceFilter, setAgenceFilter] = useState(ALL);

  useEffect(() => {
    let active = true;
    Promise.all([repository.listActivePoints(), repository.listAgences()])
      .then(([points, agences]) => { if (active) setReference({ points: activePoints(points || []), agences: agences || [] }); })
      .catch((error) => reportError(error, { where: 'TerminauxMobiSupervision' }))
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [repository]);

  const agenceNoms = useMemo(() => agenceNamesInPerimeter(reference.agences, perimetre), [reference.agences, perimetre]);
  const points = useMemo(() => pointsInPerimeter(reference.points, reference.agences, perimetre), [reference, perimetre]);
  const agencesAvecMobi = useMemo(() => [...new Set(points.map((point) => point.agenceNom).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')), [points]);
  const visible = useMemo(() => points.filter((point) => (agenceFilter === ALL || point.agenceNom === agenceFilter) && pointMatches(point, search)), [points, agenceFilter, search]);
  const terminaux = useMemo(() => new Set(points.map((point) => point.terminalReference).filter(Boolean)).size, [points]);
  const sansGuichetiere = useMemo(() => points.filter((point) => !point.guichetiereNom && !point.guichetiereMatricule).length, [points]);

  const scopeText = perimetre?.kind === 'tout'
    ? 'Points de vente Mobi du réseau et leur planning d’interventions, en lecture.'
    : perimetre?.kind === 'secteur'
      ? `Points de vente Mobi des agences du secteur ${perimetre?.value || '—'} et leur planning d’interventions, en lecture.`
      : `Points de vente Mobi des agences de la région ${perimetre?.value || '—'} et leur planning d’interventions, en lecture.`;

  return (
    <div className="space-y-6">
      <Card variant="accent">
        <CardHeader>
          <PageHeader icon={<Smartphone />} title="Terminaux MOBI" description={scopeText} />
        </CardHeader>
      </Card>

      {views.length === 0 ? (
        <Card><CardContent className="p-6"><EmptyState compact title="Aucun sous-onglet activé" /></CardContent></Card>
      ) : (
        <Tabs value={current} onValueChange={setTab} className="space-y-4">
          {views.length > 1 ? (
            <TabsList className="grid h-auto w-full" style={{ gridTemplateColumns: `repeat(${views.length}, minmax(0, 1fr))` }}>
              {views.includes('points') ? <TabsTrigger value="points">Points de vente</TabsTrigger> : null}
              {views.includes('planification') ? <TabsTrigger value="planification">Planification</TabsTrigger> : null}
            </TabsList>
          ) : null}

          {views.includes('points') ? (
            <TabsContent value="points" className="space-y-6">
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" data-mobi-supervision-kpi>
                <KpiStatCard icon={MapPin} label="Points de vente actifs" value={points.length} helper="Dans votre périmètre." tone="blue" />
                <KpiStatCard icon={Building2} label="Agences équipées" value={agencesAvecMobi.length} helper={agenceNoms ? `Sur ${agenceNoms.length} agence(s) du périmètre.` : 'Avec au moins un point de vente Mobi.'} tone="primary" />
                <KpiStatCard icon={Smartphone} label="Terminaux affectés" value={terminaux} helper="Terminaux MOBI en service." tone="emerald" />
                <KpiStatCard icon={MapPin} label="Sans guichetière" value={sansGuichetiere} helper="Points de vente à compléter." tone="amber" />
              </div>
              <Card>
                <CardHeader className="space-y-3 pb-3">
                  <div>
                    <CardTitle className="flex items-center gap-2"><MapPin className="h-5 w-5 text-primary" /> Points de vente Mobi actifs</CardTitle>
                    <CardDescription>{`${visible.length} / ${points.length} point(s) de vente affiché(s).`}</CardDescription>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-2 sm:grid-cols-[minmax(0,1fr)_16rem] sm:gap-3">
                    <div className="relative min-w-0">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Point de vente, agence, terminal, guichetière..." aria-label="Rechercher un point de vente" className="pl-9" />
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="mobi-supervision-agence">Agence</Label>
                      <Select value={agenceFilter} onValueChange={setAgenceFilter}>
                        <SelectTrigger id="mobi-supervision-agence" className="min-w-0 whitespace-nowrap [&>span]:truncate"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={ALL}>Toutes les agences</SelectItem>
                          {agencesAvecMobi.map((nom) => <SelectItem key={nom} value={nom}>{nom}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {!loaded ? null : visible.length === 0 ? <EmptyState compact plain icon={MapPin} title="Aucun point de vente Mobi" /> : isPhone ? (
                    <MobileDetailsList
                      data-mobi-points-mobile
                      items={visible.slice(0, LIST_LIMIT)}
                      getKey={(point) => point.pointVenteUid || point.id}
                      title={(point) => <span translate="no">{`${point.codePointVente} · ${point.agenceNom || '—'}`}</span>}
                      date={(point) => <span translate="no">{point.terminalReference || '—'}</span>}
                      details={(point) => [
                        ['Agence', <span key="a" translate="no">{point.agenceNom || '—'}</span>, point.region || null],
                        ['Terminal', <span key="t" translate="no">{point.terminalReference || '—'}</span>, point.terminalModele || null],
                        ['Guichetière', <span key="g" translate="no">{point.guichetiereNom || point.guichetiereMatricule || '—'}</span>],
                        ['Début validité', formatDay(point.dateDebutValidite)],
                      ]}
                    />
                  ) : (
                    <Table className="responsive-cards" containerClassName="max-h-[560px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Point de vente</TableHead>
                          <TableHead>Agence</TableHead>
                          <TableHead>Terminal</TableHead>
                          <TableHead>Guichetière</TableHead>
                          <TableHead>Début validité</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visible.slice(0, LIST_LIMIT).map((point) => (
                          <TableRow key={point.pointVenteUid || point.id} data-mobi-point={point.codePointVente}>
                            <TableCell data-label="Point de vente" className="font-medium" translate="no">{point.codePointVente}</TableCell>
                            <TableCell data-label="Agence" translate="no">{point.agenceNom || '—'}<span className="block text-xs text-muted-foreground">{point.region || ''}</span></TableCell>
                            <TableCell data-label="Terminal" translate="no">{point.terminalReference || '—'}{point.terminalModele ? <span className="block text-xs text-muted-foreground">{point.terminalModele}</span> : null}</TableCell>
                            <TableCell data-label="Guichetière" translate="no">{point.guichetiereNom || point.guichetiereMatricule || '—'}</TableCell>
                            <TableCell data-label="Début validité">{formatDay(point.dateDebutValidite)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          ) : null}

          {views.includes('planification') ? (
            <TabsContent value="planification">
              {current === 'planification' && (perimetre?.kind === 'tout' || loaded) ? (
                agenceNoms && !agenceNoms.length
                  ? <Card><CardContent className="p-6"><EmptyState compact plain icon={CalendarDays} title="Aucune agence dans votre périmètre" /></CardContent></Card>
                  : <PlanificationMobi supervision agenceNoms={agenceNoms} />
              ) : null}
            </TabsContent>
          ) : null}
        </Tabs>
      )}
    </div>
  );
};

export default TerminauxMobiSupervision;
