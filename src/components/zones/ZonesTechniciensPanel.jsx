import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, ClipboardList, Loader2, MapPinned, Plus, Search, UserX } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { rowEntrance } from '@/lib/rowEntrance';
import { ROLES, ZONE_ETATS, ZONE_ETAT_META, ZONE_STATUTS, normName } from '@/features/zones/zonesModel';
import { formatZoneDate, useZonesTechniciens } from '@/hooks/useZonesTechniciens';
import { ZoneEtatBadge } from '@/components/zones/zoneUi';
import ZoneFormDialog from '@/components/zones/ZoneFormDialog';
import ZoneDetailDialog from '@/components/zones/ZoneDetailDialog';

const ALL = '__all__';
const ARCHIVED = '__archived__';

/**
 * Zones techniciens (Espace Exploitation → Maintenance Terminaux → Zones) : composition des zones,
 * techniciens en charge et état des maintenances, rappels et historique.
 */
const ZonesTechniciensPanel = ({ canWrite = false, actor }) => {
  const { overview, loading, error, notInstalled, reload, repository } = useZonesTechniciens();
  const [search, setSearch] = useState('');
  const [etat, setEtat] = useState(ALL);
  const [form, setForm] = useState({ open: false, zone: null });
  const [detailId, setDetailId] = useState(null);

  const rows = overview?.rows || [];
  const active = rows.filter((row) => row.statut !== ZONE_STATUTS.ARCHIVEE);
  const kpis = useMemo(() => ({
    zones: active.length,
    sansTechnicien: active.filter((row) => row.etat === ZONE_ETATS.SANS_TECHNICIEN).length,
    actions: active.reduce((total, row) => total + row.summary.total, 0),
    retard: active.reduce((total, row) => total + row.summary.retard, 0),
  }), [active]);

  const term = normName(search);
  const visible = rows.filter((row) => {
    if (etat === ARCHIVED) { if (row.statut !== ZONE_STATUTS.ARCHIVEE) return false; }
    else if (row.statut === ZONE_STATUTS.ARCHIVEE) return false;
    else if (etat !== ALL && row.etat !== etat) return false;
    if (!term) return true;
    return normName([row.nom, row.code, row.responsable?.technicien_nom, row.titulaire?.technicien_nom, ...row.agences.map((agence) => agence.nom)].join(' ')).includes(term);
  });
  const detailZone = rows.find((row) => String(row.id) === String(detailId)) || null;

  return (
    <div className="space-y-4">
      <Card variant="accent">
        <CardHeader>
          <PageHeader
            icon={<MapPinned />}
            title="Zones techniciens"
            description="Regroupez agences et points de vente Mobi en zones, confiez-les à un technicien sur des périodes, suivez les maintenances et relancez si une action attend."
            actions={canWrite && !notInstalled ? (
              <Button onClick={() => setForm({ open: true, zone: null })}><Plus className="mr-2 h-4 w-4" /> Nouvelle zone</Button>
            ) : null}
          />
        </CardHeader>
      </Card>

      {notInstalled ? (
        <Card><CardContent className="p-6"><EmptyState compact title="Zones techniciens non installées" description="Appliquer la migration 202611301200_zones_techniciens.sql sur la base de ce client, puis recharger." /></CardContent></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <KpiStatCard icon={MapPinned} label="Zones actives" value={kpis.zones} tone="primary" />
            <KpiStatCard icon={UserX} label="Sans technicien" value={kpis.sansTechnicien} tone={kpis.sansTechnicien ? 'red' : 'emerald'} />
            <KpiStatCard icon={ClipboardList} label="Actions en attente" value={kpis.actions} tone="amber" />
            <KpiStatCard icon={AlertTriangle} label="En retard" value={kpis.retard} tone="red" helper="Tickets hors délai, maintenances non effectuées" />
          </div>

          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher une zone, une agence, un technicien" className="pl-9" />
              </div>
              <div className="w-full space-y-1.5 sm:w-56">
                <Label>État</Label>
                <Select value={etat} onValueChange={setEtat}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Tous les états</SelectItem>
                    {[ZONE_ETATS.EN_RETARD, ZONE_ETATS.SANS_TECHNICIEN, ZONE_ETATS.EN_ATTENTE, ZONE_ETATS.A_JOUR].map((key) => (
                      <SelectItem key={key} value={key}>{ZONE_ETAT_META[key].label}</SelectItem>
                    ))}
                    <SelectItem value={ARCHIVED}>Zones archivées</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent>
              {loading && !overview ? (
                <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
              ) : error && !overview ? (
                <EmptyState compact title="Zones indisponibles" description="La lecture a échoué. Vérifiez la connexion puis rechargez." />
              ) : visible.length === 0 ? (
                <EmptyState
                  compact
                  icon={MapPinned}
                  title={rows.length ? 'Aucune zone pour ces critères' : 'Aucune zone pour le moment'}
                  description={rows.length ? null : 'Créez une zone, choisissez ses agences et points de vente, puis confiez-la à un technicien.'}
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Zone</TableHead>
                        <TableHead>Périmètre</TableHead>
                        <TableHead>Technicien en charge</TableHead>
                        <TableHead>Prochain changement</TableHead>
                        <TableHead>Actions en attente</TableHead>
                        <TableHead>État</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visible.map((row, index) => (
                        <motion.tr
                          key={row.id}
                          {...rowEntrance(index, { y: 12 })}
                          className="cursor-pointer border-b transition-colors hover:bg-muted/50"
                          onClick={() => setDetailId(row.id)}
                          data-zone={row.nom}
                        >
                          <TableCell>
                            <button type="button" className="text-left font-medium text-primary hover:underline" onClick={(event) => { event.stopPropagation(); setDetailId(row.id); }}>{row.nom}</button>
                            {row.code ? <p className="text-xs text-muted-foreground">{row.code}</p> : null}
                          </TableCell>
                          <TableCell className="text-sm">
                            {row.agences.length} agence(s) · {row.pvms.length} PDV Mobi
                            <p className="text-xs text-muted-foreground">{row.terminalCount} terminal(aux)</p>
                          </TableCell>
                          <TableCell>
                            {row.responsable ? (
                              <div>
                                <span className="font-medium" translate="no">{row.responsable.technicien_nom || row.responsable.technicien_id}</span>
                                {row.responsable.role === ROLES.REMPLACANT ? (
                                  <p className="text-xs text-muted-foreground">Remplace <span translate="no">{row.titulaire?.technicien_nom || '—'}</span>{row.responsable.fin ? ` jusqu'au ${formatZoneDate(row.responsable.fin)}` : ''}</p>
                                ) : null}
                              </div>
                            ) : <span className="text-sm text-muted-foreground">—</span>}
                          </TableCell>
                          <TableCell className="text-sm">
                            {row.next ? (
                              <>
                                {formatZoneDate(row.next.at)}
                                <p className="text-xs text-muted-foreground" translate="no">{row.next.type === 'debut' ? row.next.affectation.technicien_nom : `Fin : ${row.next.affectation.technicien_nom || ''}`}</p>
                              </>
                            ) : '—'}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1.5">
                              {row.summary.retard ? <StatusBadge tone="danger">{row.summary.retard} en retard</StatusBadge> : null}
                              {row.summary.total ? <StatusBadge tone="warning">{row.summary.total} en attente</StatusBadge> : <span className="text-sm text-muted-foreground">Aucune</span>}
                            </div>
                          </TableCell>
                          <TableCell><ZoneEtatBadge etat={row.etat} /></TableCell>
                        </motion.tr>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <ZoneFormDialog
        open={form.open}
        onOpenChange={(open) => setForm((previous) => ({ ...previous, open }))}
        zone={form.zone}
        overview={overview}
        repository={repository}
        actor={actor}
        onSaved={(zoneId) => { reload(); if (!form.zone) setDetailId(zoneId); }}
      />
      <ZoneDetailDialog
        open={!!detailZone && !form.open}
        onOpenChange={(open) => !open && setDetailId(null)}
        zone={detailZone}
        overview={overview}
        repository={repository}
        canWrite={canWrite}
        actor={actor}
        onChanged={reload}
        onEdit={(zone) => setForm({ open: true, zone })}
      />
    </div>
  );
};

export default ZonesTechniciensPanel;
