import { useCallback, useEffect, useState } from 'react';
import { Archive, ArchiveRestore, BellRing, CalendarPlus, History, Loader2, MapPinned, Pencil, Repeat, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import StatusBadge from '@/components/ui/status-badge';
import EmptyState from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/use-toast';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import { describeError } from '@/lib/errors';
import { logAudit, AUDIT_ACTIONS, AUDIT_ENTITIES } from '@/lib/auditLog';
import { ELEMENT_TYPES, ROLES, ZONE_STATUTS, describeEvent } from '@/features/zones/zonesModel';
import { formatZoneDate } from '@/hooks/useZonesTechniciens';
import { ActionLine, RoleBadge, TechnicienContact, ZoneEtatBadge, periodText } from '@/components/zones/zoneUi';
import ZoneAffectationDialog from '@/components/zones/ZoneAffectationDialog';
import ZoneReminderDialog from '@/components/zones/ZoneReminderDialog';

const PeriodList = ({ title, rows, canWrite, onEnd, endLabel, endingId, empty }) => (
  <div className="space-y-2">
    <p className="text-sm font-semibold text-foreground">{title}</p>
    {rows.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : rows.map((row) => (
      <div key={row.id} className="flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground" translate="no">{row.technicien_nom || row.technicien_id}</span>
            <RoleBadge role={row.role} />
            {row.annulee ? <StatusBadge tone="neutral">Annulée</StatusBadge> : null}
          </div>
          <p className="text-sm text-muted-foreground">{periodText(row)}</p>
          {row.motif ? <p className="text-xs text-muted-foreground">« {row.motif} »</p> : null}
        </div>
        {canWrite && onEnd ? (
          <Button size="sm" variant="outline" onClick={() => onEnd(row)} disabled={endingId === row.id}>
            {endingId === row.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}{endLabel}
          </Button>
        ) : null}
      </div>
    ))}
  </div>
);

/** Détail d'une zone pour l'Exploitation : suivi, techniciens, périmètre, historique. */
const ZoneDetailDialog = ({ open, onOpenChange, zone, overview, repository, canWrite, actor, onChanged, onEdit }) => {
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const [tab, setTab] = useState('suivi');
  const [affectationMode, setAffectationMode] = useState(null);
  const [reminder, setReminder] = useState(null); // { action } ; action null = rappel libre
  const [endingId, setEndingId] = useState(null);
  const [archiving, setArchiving] = useState(false);
  const [history, setHistory] = useState({ loading: false, events: [], readAt: {} });

  useEffect(() => { if (open) setTab('suivi'); }, [open, zone?.id]);

  const loadHistory = useCallback(async () => {
    if (!zone?.id) return;
    setHistory((previous) => ({ ...previous, loading: true }));
    try {
      const events = await repository.listEvents(zone.id);
      const reminders = events.filter((event) => event.type === 'rappel_envoye' && event.details?.message_id != null);
      const readers = await repository.readersOf(reminders.map((event) => event.details.message_id));
      const readAt = {};
      reminders.forEach((event) => {
        const read = readers.find((row) => String(row.message_id) === String(event.details.message_id) && String(row.reader_id) === String(event.details.technicien_id));
        if (read) readAt[event.id] = read.lu_at;
      });
      setHistory({ loading: false, events, readAt });
    } catch (error) {
      setHistory({ loading: false, events: [], readAt: {} });
      toast({ title: "Historique indisponible", description: describeError(error, 'ZoneDetailDialog'), variant: 'destructive' });
    }
  }, [repository, zone?.id, toast]);

  useEffect(() => { if (open && tab === 'historique') loadHistory(); }, [open, tab, loadHistory]);

  if (!zone) return null;
  const archived = zone.statut === ZONE_STATUTS.ARCHIVEE;
  const writable = canWrite && !archived;
  const responsable = zone.responsable;
  const techniciens = overview?.reference?.techniciens || [];
  const agencesElements = zone.elements.filter((row) => row.element_type === ELEMENT_TYPES.AGENCE);
  const listedPvms = zone.elements.filter((row) => row.element_type === ELEMENT_TYPES.PVM);
  const attachedPvms = zone.pvms.filter((pvm) => !pvm.explicit);

  const refreshAll = () => { onChanged?.(); if (tab === 'historique') loadHistory(); };

  const endPeriod = async (row) => {
    const started = new Date(row.debut).getTime() <= Date.now();
    const ok = await confirm({
      title: started ? 'Terminer cette période ?' : 'Annuler cette période programmée ?',
      description: started ? `${row.technicien_nom || 'Le technicien'} ne sera plus en charge de la zone à partir de maintenant.` : `${row.technicien_nom || 'Le technicien'} ne prendra pas la zone.`,
      confirmLabel: started ? 'Terminer' : 'Annuler la période',
      destructive: true,
    });
    if (!ok) return;
    setEndingId(row.id);
    try {
      await repository.endAffectation(row.id, actor?.nom);
      logAudit({
        space: 'espace-exploitation', actorId: actor?.id, actorName: actor?.nom, actorRole: 'exploitation',
        action: AUDIT_ACTIONS.UPDATE, entity: AUDIT_ENTITIES.ZONE, entityId: zone.id, entityLabel: zone.nom,
        details: { technicien: row.technicien_nom, role: row.role, annulee: !started },
      });
      toast({ title: started ? 'Période terminée' : 'Période annulée' });
      refreshAll();
    } catch (error) {
      toast({ title: 'Échec', description: describeError(error, 'ZoneDetailDialog'), variant: 'destructive' });
    } finally {
      setEndingId(null);
    }
  };

  const toggleArchive = async () => {
    const next = archived ? ZONE_STATUTS.ACTIVE : ZONE_STATUTS.ARCHIVEE;
    const ok = await confirm({
      title: archived ? 'Réactiver la zone ?' : 'Archiver la zone ?',
      description: archived
        ? 'La zone redevient active, sans périmètre ni technicien : à compléter ensuite.'
        : 'Ses agences et points de vente sont libérés, la période en cours se termine et les périodes programmées sont annulées. L’historique est conservé.',
      confirmLabel: archived ? 'Réactiver' : 'Archiver',
      destructive: !archived,
    });
    if (!ok) return;
    setArchiving(true);
    try {
      await repository.setZoneStatut(zone.id, next, actor?.nom);
      logAudit({
        space: 'espace-exploitation', actorId: actor?.id, actorName: actor?.nom, actorRole: 'exploitation',
        action: AUDIT_ACTIONS.UPDATE, entity: AUDIT_ENTITIES.ZONE, entityId: zone.id, entityLabel: zone.nom, details: { statut: next },
      });
      toast({ title: archived ? 'Zone réactivée' : 'Zone archivée' });
      refreshAll();
    } catch (error) {
      toast({ title: 'Échec', description: describeError(error, 'ZoneDetailDialog'), variant: 'destructive' });
    } finally {
      setArchiving(false);
    }
  };

  const responsableSubtitle = responsable
    ? [
      responsable.role === ROLES.REMPLACANT ? `Remplaçant de ${zone.titulaire?.technicien_nom || 'la zone'}` : 'Titulaire',
      responsable.fin ? `jusqu'au ${formatZoneDate(responsable.fin, { withTime: true })}` : null,
    ].filter(Boolean).join(' · ')
    : null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <MapPinned className="h-5 w-5 text-primary" /> {zone.nom}
              {zone.code ? <span className="text-sm font-normal text-muted-foreground">{zone.code}</span> : null}
              <ZoneEtatBadge etat={zone.etat} />
            </DialogTitle>
            <DialogDescription>
              {zone.agences.length} agence(s) · {zone.pvms.length} point(s) de vente Mobi · {zone.terminalCount} terminal(aux)
              {zone.description ? ` — ${zone.description}` : ''}
            </DialogDescription>
          </DialogHeader>

          {canWrite && (
            <div className="flex flex-wrap gap-2">
              {!archived && <Button size="sm" variant="outline" onClick={() => onEdit?.(zone)}><Pencil className="mr-1.5 h-4 w-4" /> Modifier</Button>}
              <Button size="sm" variant="outline" onClick={toggleArchive} disabled={archiving}>
                {archiving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : archived ? <ArchiveRestore className="mr-1.5 h-4 w-4" /> : <Archive className="mr-1.5 h-4 w-4" />}
                {archived ? 'Réactiver' : 'Archiver'}
              </Button>
            </div>
          )}

          <Tabs value={tab} onValueChange={setTab} className="space-y-4">
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="suivi">Suivi</TabsTrigger>
              <TabsTrigger value="techniciens">Techniciens</TabsTrigger>
              <TabsTrigger value="perimetre">Périmètre</TabsTrigger>
              <TabsTrigger value="historique">Historique</TabsTrigger>
            </TabsList>

            <TabsContent value="suivi" className="space-y-4">
              <div className="rounded-xl border border-border p-4">
                <p className="mb-3 text-sm font-semibold text-foreground">Technicien en charge</p>
                {responsable ? (
                  <TechnicienContact technicien={zone.responsableContact} fallbackName={responsable.technicien_nom} subtitle={responsableSubtitle} />
                ) : (
                  <EmptyState compact icon={Users} title="Aucun technicien en charge" description={archived ? 'Zone archivée.' : 'Changez ou programmez un technicien dans l’onglet Techniciens.'} />
                )}
                {zone.next ? (
                  <p className="mt-3 text-sm text-muted-foreground">
                    Prochain changement : {zone.next.type === 'debut'
                      ? `${zone.next.affectation.technicien_nom || '—'} (${zone.next.affectation.role === ROLES.REMPLACANT ? 'remplaçant' : 'titulaire'}) à partir du ${formatZoneDate(zone.next.at, { withTime: true })}`
                      : `fin de la période de ${zone.next.affectation.technicien_nom || '—'} le ${formatZoneDate(zone.next.at, { withTime: true })}`}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-foreground">Actions en attente ({zone.summary.total})</p>
                {writable && responsable ? (
                  <Button size="sm" variant="outline" onClick={() => setReminder({ action: null })}><BellRing className="mr-1.5 h-4 w-4" /> Rappel général</Button>
                ) : null}
              </div>
              {zone.actions.length === 0 ? (
                <EmptyState compact title="Aucune action en attente" description="Pas d'incident actif, de maintenance planifiée proche ou de préventive due dans la zone." />
              ) : (
                <div className="space-y-2">
                  {zone.actions.map((action) => (
                    <ActionLine key={action.key} action={action}>
                      {writable && responsable ? (
                        <Button size="sm" variant="outline" onClick={() => setReminder({ action })}><BellRing className="mr-1.5 h-4 w-4" /> Rappeler</Button>
                      ) : null}
                    </ActionLine>
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="techniciens" className="space-y-4">
              {writable && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setAffectationMode('change')}><Repeat className="mr-1.5 h-4 w-4" /> Changer maintenant</Button>
                  <Button size="sm" variant="outline" onClick={() => setAffectationMode('program')}><CalendarPlus className="mr-1.5 h-4 w-4" /> Programmer une période</Button>
                </div>
              )}
              <PeriodList title="En cours" rows={zone.periods.enCours} canWrite={writable} onEnd={endPeriod} endLabel="Terminer" endingId={endingId} empty="Aucune période en cours." />
              <PeriodList title="Programmées" rows={zone.periods.programmees} canWrite={writable} onEnd={endPeriod} endLabel="Annuler" endingId={endingId} empty="Aucune période programmée." />
              <PeriodList title="Passées" rows={[...zone.periods.passees, ...zone.periods.annulees]} empty="Aucune période passée." />
            </TabsContent>

            <TabsContent value="perimetre" className="space-y-4">
              <div className="space-y-2">
                <p className="text-sm font-semibold text-foreground">Agences ({agencesElements.length})</p>
                {agencesElements.length === 0 ? <p className="text-sm text-muted-foreground">Aucune agence.</p> : (
                  <div className="flex flex-wrap gap-2">
                    {agencesElements.map((row) => {
                      const agence = zone.agences.find((item) => String(item.codePDV).trim() === row.element_cle);
                      return <StatusBadge key={row.id} tone={agence ? 'neutral' : 'warning'}>{agence?.nom || row.element_nom || row.element_cle} · {row.element_cle}{agence ? '' : ' (introuvable)'}</StatusBadge>;
                    })}
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <p className="text-sm font-semibold text-foreground">Points de vente Mobi listés ({listedPvms.length})</p>
                {listedPvms.length === 0 ? <p className="text-sm text-muted-foreground">Aucun.</p> : (
                  <div className="flex flex-wrap gap-2">{listedPvms.map((row) => <StatusBadge key={row.id} tone="info">{row.element_cle}{row.agence_nom ? ` · ${row.agence_nom}` : ''}</StatusBadge>)}</div>
                )}
              </div>
              <div className="space-y-2">
                <p className="text-sm font-semibold text-foreground">Points de vente Mobi rattachés par leur agence ({attachedPvms.length})</p>
                {attachedPvms.length === 0 ? <p className="text-sm text-muted-foreground">Aucun.</p> : (
                  <div className="flex flex-wrap gap-2">{attachedPvms.map((pvm) => <StatusBadge key={pvm.codePointVente} tone="neutral">{pvm.codePointVente} · {pvm.agenceNom}</StatusBadge>)}</div>
                )}
              </div>
            </TabsContent>

            <TabsContent value="historique" className="space-y-3">
              {history.loading ? (
                <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
              ) : history.events.length === 0 ? (
                <EmptyState compact icon={History} title="Aucun changement enregistré" />
              ) : (
                <ol className="space-y-2">
                  {history.events.map((event) => {
                    const { titre, detail } = describeEvent(event, (value) => formatZoneDate(value, { withTime: true }));
                    return (
                      <li key={event.id} className="rounded-xl border border-border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-medium text-foreground">{titre}</p>
                          <span className="text-xs text-muted-foreground">{formatZoneDate(event.created_at, { withTime: true })}</span>
                        </div>
                        {detail ? <p className="text-sm text-muted-foreground">{detail}</p> : null}
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {event.acteur_nom ? <span>Par <span translate="no">{event.acteur_nom}</span></span> : null}
                          {event.type === 'rappel_envoye' ? (
                            history.readAt[event.id]
                              ? <StatusBadge tone="success">Lu le {formatZoneDate(history.readAt[event.id], { withTime: true })}</StatusBadge>
                              : <StatusBadge tone="warning">Pas encore lu</StatusBadge>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      <ZoneAffectationDialog
        open={!!affectationMode}
        onOpenChange={(value) => !value && setAffectationMode(null)}
        mode={affectationMode || 'change'}
        zone={zone}
        techniciens={techniciens}
        repository={repository}
        actor={actor}
        onDone={refreshAll}
      />
      <ZoneReminderDialog
        open={!!reminder}
        onOpenChange={(value) => !value && setReminder(null)}
        zone={zone}
        action={reminder?.action || null}
        technicien={responsable}
        repository={repository}
        actor={actor}
        onSent={refreshAll}
      />
    </>
  );
};

export default ZoneDetailDialog;
