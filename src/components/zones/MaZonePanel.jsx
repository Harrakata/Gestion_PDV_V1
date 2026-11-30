import { useMemo, useState } from 'react';
import { AlertTriangle, BellRing, Building2, CalendarClock, CalendarDays, Hand, Info, Loader2, MapPinned, MonitorSmartphone, Settings2, Store, Ticket, Wrench } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { useToast } from '@/components/ui/use-toast';
import TicketProcessDialog from '@/components/tickets/TicketProcessDialog';
import { describeError, reportError } from '@/lib/errors';
import { updateTicket, TICKET_STATUSES } from '@/lib/tickets';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { ACTION_KINDS, ELEMENT_TYPES, ROLES, ZONE_TABLES, normKey, technicienName, zonesOfTechnicien } from '@/features/zones/zonesModel';
import { formatZoneDate, useZonesTechniciens } from '@/hooks/useZonesTechniciens';
import { ActionLine, RoleBadge, periodText } from '@/components/zones/zoneUi';

const REMINDER_DAYS = 30;
const ACTION_TABS = [
  { key: 'tickets', label: 'Incidents', icon: Ticket },
  { key: 'planning', label: 'Maintenances planifiées', icon: CalendarClock },
  { key: 'preventives', label: 'Préventives', icon: Wrench },
];
// Rôle d'origine d'un message d'agence (anciens messages : clé brute).
const ROLE_LABELS = { chef_agence: "chef d'agence", guichetiere: 'guichetière' };
const rappelTitle = (rappel) => String(rappel.action_libelle || 'Rappel').replace(/\((chef_agence|guichetiere)\)/, (_, role) => `(${ROLE_LABELS[role]})`);

const ZoneStat = ({ icon: Icon, value, label }) => (
  <div className="flex items-center gap-2.5 rounded-xl border border-border px-3 py-2">
    <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
    <span className="flex flex-col leading-tight">
      <span className="text-base font-bold text-foreground">{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </span>
  </div>
);

// Détails d'une zone en charge, ouverts depuis son nom dans l'en-tête.
const ZoneDetailsDialog = ({ item, onClose }) => {
  const zone = item?.zone;
  const elements = zone?.elements || [];
  const agences = elements.filter((row) => row.element_type === ELEMENT_TYPES.AGENCE);
  const pvms = elements.filter((row) => row.element_type === ELEMENT_TYPES.PVM);
  return (
    <Dialog open={Boolean(zone)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        {zone ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2">{zone.nom} <RoleBadge role={item.affectation.role} /></DialogTitle>
              <DialogDescription className="inline-flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5" /> {periodText(item.affectation)}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 text-sm">
              {item.remplacePar ? (
                <p className="rounded-lg border border-info/30 bg-info-muted px-3 py-2 text-info-muted-foreground">
                  Vous êtes remplacé par <span translate="no">{item.remplacePar.technicien_nom}</span>{item.remplacePar.fin ? ` jusqu'au ${formatZoneDate(item.remplacePar.fin, { withTime: true })}` : ''}.
                </p>
              ) : null}
              {item.responsable && item.affectation.role === ROLES.REMPLACANT && zone.titulaire ? (
                <p className="text-muted-foreground">Vous remplacez <span translate="no">{zone.titulaire.technicien_nom}</span>.</p>
              ) : null}
              <div className="grid grid-cols-3 gap-2">
                <ZoneStat icon={Building2} value={zone.agences.length} label="Agences" />
                <ZoneStat icon={Store} value={zone.pvms.length} label="Points de vente Mobi" />
                <ZoneStat icon={MonitorSmartphone} value={zone.terminalCount} label="Terminaux" />
              </div>
              {agences.length ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Agences</p>
                  <div className="flex flex-wrap gap-1.5">{agences.map((row) => <StatusBadge key={row.id} tone="neutral">{row.element_nom || row.element_cle}</StatusBadge>)}</div>
                </div>
              ) : null}
              {pvms.length ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Points de vente Mobi</p>
                  <div className="flex flex-wrap gap-1.5">{pvms.map((row) => <StatusBadge key={row.id} tone="neutral">{row.element_nom || row.element_cle}</StatusBadge>)}</div>
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

const Section = ({ icon: Icon, title, count, children }) => (
  <Card>
    <CardHeader className="pb-3">
      <CardTitle className="flex items-center gap-2"><Icon className="h-5 w-5 text-primary" /> {title}{count != null ? ` (${count})` : ''}</CardTitle>
    </CardHeader>
    <CardContent className="space-y-2">{children}</CardContent>
  </Card>
);

/**
 * Tableau de bord du technicien : ses zones, les actions attendues (incidents, maintenances
 * planifiées, préventives), les rappels de l'exploitation et ses prochaines périodes.
 */
const MaZonePanel = ({ technicien }) => {
  const { toast } = useToast();
  const { overview, loading, notInstalled, reload, repository } = useZonesTechniciens();
  const [rappels, setRappels] = useState([]);
  const [processTicket, setProcessTicket] = useState(null);
  const [takingId, setTakingId] = useState(null);
  const [detailZone, setDetailZone] = useState(null);
  const me = normKey(technicien?.id);
  const myName = technicienName(technicien) || 'Technicien';

  useLiveRefresh('ma-zone-rappels', [{
    key: 'rappels',
    tables: [ZONE_TABLES.RAPPELS],
    load: async () => {
      try {
        setRappels(await repository.listRappels({ technicienId: me, since: new Date(Date.now() - REMINDER_DAYS * 24 * 3600 * 1000).toISOString(), limit: 20 }));
      } catch (error) {
        reportError(error, { where: 'MaZonePanelRappels' });
      }
    },
  }], { enabled: Boolean(me) });

  const mine = useMemo(() => {
    if (!overview) return null;
    const affectations = overview.rows.flatMap((row) => row.affectations);
    const { current, upcoming } = zonesOfTechnicien(affectations, me, overview.at);
    const zoneOf = (zoneId) => overview.rows.find((row) => String(row.id) === zoneId);
    const zones = current.map((item) => ({ ...item, zone: zoneOf(item.zoneId) })).filter((item) => item.zone && item.zone.statut !== 'archivee');
    // Actions : celles des zones dont il est responsable maintenant.
    const actions = zones.filter((item) => item.responsable).flatMap((item) => item.zone.actions.map((action) => ({ ...action, zoneNom: item.zone.nom })));
    return {
      zones,
      upcoming: upcoming.map((item) => ({ ...item, zone: zoneOf(item.zoneId) })).filter((item) => item.zone),
      tickets: actions.filter((action) => action.kind === ACTION_KINDS.TICKET),
      planning: actions.filter((action) => action.kind === ACTION_KINDS.PLANNING),
      preventives: actions.filter((action) => action.kind === ACTION_KINDS.PREVENTIVE),
      retard: actions.filter((action) => action.retard).length,
      total: actions.length,
    };
  }, [overview, me]);

  // Onglet des actions : le premier qui contient quelque chose (incidents, puis planifiées, puis préventives).
  const [tabChoice, setTab] = useState(null);
  const actionTab = tabChoice || (mine ? (ACTION_TABS.find(({ key }) => mine[key].length)?.key || 'tickets') : 'tickets');
  const planningByDay = useMemo(() => {
    if (!mine) return [];
    const groups = new Map();
    mine.planning.forEach((action) => {
      const day = String(action.date || '').slice(0, 10);
      const key = action.retard ? `0-retard` : `1-${day}`;
      if (!groups.has(key)) groups.set(key, { key, late: Boolean(action.retard), label: action.retard ? 'Non effectuées (date passée)' : formatZoneDate(day), items: [] });
      groups.get(key).items.push(action);
    });
    return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
  }, [mine]);

  const takeTicket = async (action) => {
    setTakingId(action.ref);
    const { error } = await updateTicket(action.row.id, { assigne_a_id: me, assigne_a_nom: myName, statut: TICKET_STATUSES.IN_PROGRESS });
    setTakingId(null);
    if (error) {
      toast({ title: 'Échec', description: describeError(error, 'MaZonePanel'), variant: 'destructive' });
      return;
    }
    toast({ title: 'Ticket pris en charge', description: action.code || action.titre });
    reload();
  };

  // En-tête : titre de l'écran à gauche ; à droite, le nom de chaque zone et une icône qui ouvre ses détails.
  const header = (zones) => (
    <Card variant="accent">
      <CardHeader>
        <PageHeader icon={<MapPinned />} title="Ma zone" description="Vos zones, les actions attendues et les rappels de l'exploitation." actions={zones} />
      </CardHeader>
    </Card>
  );

  if (notInstalled) {
    return <div className="space-y-4">{header(<p className="text-sm"><span className="font-medium text-foreground">Zones techniciens non installées</span> <span className="text-muted-foreground">Contactez l'exploitation.</span></p>)}</div>;
  }
  if (loading && !mine) {
    return <div className="space-y-4">{header(<Loader2 className="h-6 w-6 animate-spin text-primary" />)}</div>;
  }

  const zonesBlock = !mine?.zones.length ? (
    <span className="text-sm text-muted-foreground">Aucune zone ne vous est confiée pour le moment</span>
  ) : mine.zones.map((item) => (
    <span key={item.zone.id} className="inline-flex items-center gap-1">
      <span data-zone={item.zone.nom} className="text-xl font-bold leading-tight text-primary sm:text-2xl">{item.zone.nom}</span>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-9 w-9 rounded-full text-primary hover:bg-primary/15"
        aria-label={`Détails de la zone ${item.zone.nom}`}
        title="Détails de la zone"
        onClick={() => setDetailZone(item)}
      >
        <Info className="h-5 w-5" />
      </Button>
    </span>
  ));

  return (
    <div className="space-y-4">
      {header(zonesBlock)}

      {mine?.zones.length ? (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <KpiStatCard icon={AlertTriangle} label="Actions attendues" value={mine.total} tone="amber" />
            <KpiStatCard icon={AlertTriangle} label="En retard" value={mine.retard} tone="red" />
            <KpiStatCard icon={Ticket} label="Incidents en cours" value={mine.tickets.length} tone="blue" />
            <KpiStatCard icon={CalendarDays} label="Maintenances planifiées" value={mine.planning.length} tone="primary" />
          </div>

          <Card data-mes-actions>
            <CardHeader className="space-y-3 pb-3">
              <CardTitle className="flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-primary" /> Mes actions</CardTitle>
              <div className="inline-flex w-full overflow-hidden rounded-lg border border-border text-sm sm:w-auto" role="tablist" aria-label="Mes actions">
                {ACTION_TABS.map(({ key, label, icon: Icon }, index) => {
                  const list = mine[key];
                  const late = list.some((action) => action.retard);
                  const active = actionTab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(key)}
                      className={`flex flex-1 items-center justify-center gap-1.5 px-3 py-2 font-medium transition-colors sm:flex-none ${index > 0 ? 'border-l border-border' : ''} ${active ? 'bg-primary text-primary-foreground' : 'bg-card text-muted-foreground hover:text-foreground'}`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{label}</span>
                      <span className={`rounded-pill px-1.5 text-xs font-semibold ${active ? 'bg-primary-foreground/20' : 'bg-muted'}`}>{list.length}</span>
                      {late ? <span className={`h-2 w-2 shrink-0 rounded-full ${active ? 'bg-primary-foreground' : 'bg-destructive'}`} aria-label="En retard" /> : null}
                    </button>
                  );
                })}
              </div>
            </CardHeader>
            <CardContent>
              {actionTab === 'tickets' ? (
                mine.tickets.length === 0 ? <EmptyState compact plain title="Aucun incident actif" /> : (
                  <div className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
                    {mine.tickets.map((action) => (
                      <ActionLine key={action.key} action={action}>
                        {action.assigneId === me ? (
                          <Button size="sm" variant="outline" onClick={() => setProcessTicket(action.row)}><Settings2 className="mr-1.5 h-4 w-4" /> Traiter</Button>
                        ) : action.aAssigner ? (
                          <Button size="sm" onClick={() => takeTicket(action)} disabled={takingId === action.ref}>
                            {takingId === action.ref ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Hand className="mr-1.5 h-4 w-4" />} Prendre en charge
                          </Button>
                        ) : null}
                      </ActionLine>
                    ))}
                  </div>
                )
              ) : actionTab === 'planning' ? (
                mine.planning.length === 0 ? <EmptyState compact plain title="Aucune maintenance planifiée sur les deux prochaines semaines" /> : (
                  // Groupées par jour, le retard en premier : l'agence et le technicien sur chaque ligne.
                  <div className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
                    {planningByDay.map(({ key, label, late, items }) => (
                      <div key={key} data-planning-jour-zone={key}>
                        <p className={`mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide ${late ? 'text-destructive' : 'text-muted-foreground'}`}>
                          <CalendarClock className="h-3.5 w-3.5" /> {label}
                        </p>
                        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
                          {items.map((action) => (
                            <li key={action.key} className="flex flex-wrap items-center justify-between gap-2 bg-card px-3 py-2 text-sm" data-planning-zone={action.agenceNom}>
                              <span className="flex min-w-0 items-center gap-2">
                                <Building2 className={`h-4 w-4 shrink-0 ${action.retard ? 'text-destructive' : 'text-muted-foreground'}`} />
                                <span className="truncate font-medium text-foreground" translate="no">{action.agenceNom || '—'}</span>
                                {action.retard ? <StatusBadge tone="danger">Non effectuée</StatusBadge> : null}
                              </span>
                              {action.assigneNom ? <span className="text-xs text-muted-foreground" translate="no">{action.assigneNom}</span> : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                mine.preventives.length === 0 ? <EmptyState compact plain title="Tous les terminaux de la zone sont à jour" /> : (
                  <ul className="max-h-[28rem] divide-y divide-border overflow-y-auto rounded-xl border border-border">
                    {mine.preventives.map((action) => (
                      <li key={action.key} className="flex flex-wrap items-center justify-between gap-2 bg-card px-3 py-2 text-sm" data-preventive-zone={action.reference}>
                        <span className="flex min-w-0 items-center gap-2">
                          <Wrench className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <span className="font-medium text-foreground" translate="no">{action.reference ? `Terminal ${action.reference}` : action.titre}</span>
                          <span className="truncate text-muted-foreground" translate="no">{action.agenceNom}</span>
                        </span>
                        {action.detail ? <span className="text-xs text-muted-foreground">{action.detail}</span> : null}
                      </li>
                    ))}
                  </ul>
                )
              )}
            </CardContent>
          </Card>
        </>
      ) : null}

      <Section icon={BellRing} title="Messages et rappels" count={rappels.length}>
        {rappels.length === 0 ? <EmptyState compact plain title={`Aucun message ni rappel sur les ${REMINDER_DAYS} derniers jours`} /> : (
          <ul className="max-h-[24rem] divide-y divide-border overflow-y-auto rounded-xl border border-border">
            {rappels.map((rappel) => {
              const fromAgence = rappel.action_type === 'agence';
              return (
                <li key={rappel.id} className="bg-card px-3 py-2.5 text-sm" data-rappel={rappel.id}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <StatusBadge tone={fromAgence ? 'info' : 'warning'}>{fromAgence ? 'Agence' : 'Exploitation'}</StatusBadge>
                      <span className="truncate font-medium text-foreground">{rappelTitle(rappel)}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">{formatZoneDate(rappel.created_at, { withTime: true })}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-line text-foreground">{rappel.message}</p>
                  {rappel.maj_par_nom ? <p className="mt-0.5 text-xs text-muted-foreground">Par <span translate="no">{rappel.maj_par_nom}</span></p> : null}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {mine?.upcoming.length ? (
        <Section icon={CalendarDays} title="Mes prochaines périodes" count={mine.upcoming.length}>
          {mine.upcoming.map(({ zone, affectation }) => (
            <div key={affectation.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3">
              <div>
                <p className="font-medium text-foreground">{zone.nom}</p>
                <p className="text-sm text-muted-foreground">{periodText(affectation)}</p>
              </div>
              <RoleBadge role={affectation.role} />
            </div>
          ))}
        </Section>
      ) : null}

      <ZoneDetailsDialog item={detailZone} onClose={() => setDetailZone(null)} />

      <TicketProcessDialog
        open={!!processTicket}
        onOpenChange={(open) => !open && setProcessTicket(null)}
        ticket={processTicket}
        mode="technicien"
        actor={{ id: technicien?.id, name: myName, role: 'Technicien' }}
        spaceKey="espace-technicien"
        onSaved={reload}
      />
    </div>
  );
};

export default MaZonePanel;
