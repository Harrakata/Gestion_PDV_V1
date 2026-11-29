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

          <Section icon={Ticket} title="Incidents en cours dans ma zone" count={mine.tickets.length}>
            {mine.tickets.length === 0 ? <EmptyState compact plain title="Aucun incident actif" /> : mine.tickets.map((action) => (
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
          </Section>

          <Section icon={CalendarClock} title="Maintenances planifiées" count={mine.planning.length}>
            {mine.planning.length === 0 ? <EmptyState compact plain title="Aucune maintenance planifiée sur les deux prochaines semaines" /> : mine.planning.map((action) => (
              <ActionLine key={action.key} action={action}>
                {action.assigneNom ? <span className="text-xs text-muted-foreground" translate="no">{action.assigneNom}</span> : null}
              </ActionLine>
            ))}
          </Section>

          <Section icon={Wrench} title="Maintenances préventives à faire" count={mine.preventives.length}>
            {mine.preventives.length === 0 ? <EmptyState compact plain title="Tous les terminaux de la zone sont à jour" /> : mine.preventives.map((action) => <ActionLine key={action.key} action={action} />)}
          </Section>
        </>
      ) : null}

      <Section icon={BellRing} title="Rappels de l'exploitation" count={rappels.length}>
        {rappels.length === 0 ? <EmptyState compact plain title={`Aucun rappel sur les ${REMINDER_DAYS} derniers jours`} /> : rappels.map((rappel) => (
          <div key={rappel.id} className="rounded-xl border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-foreground">{rappel.action_libelle || 'Rappel'}</p>
              <span className="text-xs text-muted-foreground">{formatZoneDate(rappel.created_at, { withTime: true })}</span>
            </div>
            <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{rappel.message}</p>
            {rappel.maj_par_nom ? <p className="mt-1 text-xs text-muted-foreground">Par <span translate="no">{rappel.maj_par_nom}</span></p> : null}
          </div>
        ))}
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
