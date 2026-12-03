import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import MobileDetailsList from '@/components/ui/mobile-details-list';
import StatusBadge from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useIsPhone } from '@/hooks/useIsPhone';
import { appLocale } from '@/i18n/language';
import { formatDisplayDate, formatDisplayDateTime } from '@/lib/guichetiereSpace';
import { getMaintenancePlanningRequestStatusTone, getMaintenancePlanningRequestTypeLabel } from '@/lib/maintenancePlanningRequests';
import { INTERVENTION_TYPES, INTERVENTION_TYPE_LABELS } from '@/features/mobi/mobiMaintenanceModel';
import { CRENEAU_LABELS } from '@/features/mobi/mobiPlanningModel';

const formatDateTime = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString(appLocale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';
};

/**
 * Sous le planning MOBI du technicien, comme pour le 20XX : ses interventions effectuées ce mois-ci
 * et ses demandes de modification du planning (suivi chef d'agence puis Exploitation).
 *
 * @param history         interventions MOBI récentes du technicien (mobi_interventions)
 * @param demandes        ses demandes (mobi_planning_demandes), ou null tant qu'elles ne sont pas lues
 * @param demandesMissing la table des demandes n'existe pas encore (migration à appliquer)
 */
const MobiTechnicienSuivi = ({ history = [], demandes = null, demandesMissing = false }) => {
  const isPhone = useIsPhone();
  // Mois en cours, en date locale.
  const monthOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  const month = monthOf(new Date());
  const thisMonth = history.filter((row) => {
    const date = row.date_intervention ? new Date(row.date_intervention) : null;
    return date && !Number.isNaN(date.getTime()) && monthOf(date) === month;
  });

  return (
    <>
      <Card data-mobi-effectuees>
        <CardHeader className="pb-3">
          <CardTitle className="text-primary">Mes interventions effectuées</CardTitle>
          <CardDescription>Interventions MOBI réalisées ce mois-ci, avec leur signataire.</CardDescription>
        </CardHeader>
        <CardContent>
          {thisMonth.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune intervention effectuée ce mois.</p>
          ) : isPhone ? (
            <MobileDetailsList
              items={thisMonth}
              getKey={(row) => row.id}
              title={(row) => <span translate="no">{row.code_point_vente} · {row.agence_nom}</span>}
              status={(row) => ({ label: INTERVENTION_TYPE_LABELS[row.type], tone: row.type === INTERVENTION_TYPES.CURATIVE ? 'warning' : 'info' })}
              date={(row) => formatDisplayDate(row.date_intervention)}
              details={(row) => [
                ['Terminal', <span key="t" translate="no">{row.remplacement ? `${row.terminal_reference} → ${row.nouveau_terminal_reference}` : row.terminal_reference}</span>],
                ['Panne', row.panne_libelle || null],
                ['Signé par', <span key="s" translate="no">{row.signataire_nom}</span>],
              ]}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Point de vente</TableHead>
                  <TableHead>Terminal</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Panne</TableHead>
                  <TableHead>Signé par</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {thisMonth.map((row) => (
                  <TableRow key={row.id} data-mobi-effectuee={row.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(row.date_intervention)}</TableCell>
                    <TableCell translate="no">{row.code_point_vente} · {row.agence_nom}</TableCell>
                    <TableCell translate="no">{row.remplacement ? `${row.terminal_reference} → ${row.nouveau_terminal_reference}` : row.terminal_reference}</TableCell>
                    <TableCell><StatusBadge tone={row.type === INTERVENTION_TYPES.CURATIVE ? 'warning' : 'info'}>{INTERVENTION_TYPE_LABELS[row.type]}</StatusBadge></TableCell>
                    <TableCell>{row.panne_libelle || '—'}</TableCell>
                    <TableCell translate="no">{row.signataire_nom || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card data-mobi-mes-demandes>
          <CardHeader className="pb-3">
            <CardTitle className="text-primary">Mes demandes de modification</CardTitle>
            <CardDescription>Suivez le traitement de vos demandes par le chef d’agence puis l’Exploitation. Cliquez sur une intervention à venir du planning pour en faire une.</CardDescription>
          </CardHeader>
          <CardContent>
            {demandesMissing ? (
              <EmptyState compact plain title="Demandes de modification MOBI non installées" description="Appliquez la migration 202612071200_mobi_planning_demandes.sql." />
            ) : !demandes || demandes.length === 0 ? (
              <EmptyState compact plain title="Aucune demande de modification envoyée" />
            ) : isPhone ? (
              <MobileDetailsList
                items={demandes}
                getKey={(row) => row.id}
                title={(row) => <span><span translate="no">{row.code_point_vente}</span> · {formatDisplayDate(row.date_prevue)}</span>}
                status={(row) => ({ label: row.statut, tone: getMaintenancePlanningRequestStatusTone(row.statut) })}
                date={(row) => CRENEAU_LABELS[row.creneau]}
                details={(row) => [
                  ['Demande', getMaintenancePlanningRequestTypeLabel(row.type_demande), row.date_souhaitee ? `→ ${formatDisplayDate(row.date_souhaitee)}` : null],
                  ['Motif', row.motif || null],
                  ['Suivi', row.commentaire_exploitation || row.commentaire_chef || null],
                  ['Mise à jour', formatDisplayDateTime(row.updated_at || row.created_at)],
                ]}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date planifiée</TableHead>
                    <TableHead>Point de vente</TableHead>
                    <TableHead>Demande</TableHead>
                    <TableHead>Statut</TableHead>
                    <TableHead>Suivi</TableHead>
                    <TableHead>Dernière mise à jour</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {demandes.map((row) => (
                    <TableRow key={row.id} data-mobi-demande={row.id}>
                      <TableCell className="whitespace-nowrap">{formatDisplayDate(row.date_prevue)}<span className="block text-xs text-muted-foreground">{CRENEAU_LABELS[row.creneau]}</span></TableCell>
                      <TableCell translate="no">{row.code_point_vente} · {row.agence_nom}</TableCell>
                      <TableCell>{getMaintenancePlanningRequestTypeLabel(row.type_demande)}{row.date_souhaitee ? <span className="block text-xs text-muted-foreground">→ {formatDisplayDate(row.date_souhaitee)}</span> : null}</TableCell>
                      <TableCell><StatusBadge tone={getMaintenancePlanningRequestStatusTone(row.statut)}>{row.statut}</StatusBadge></TableCell>
                      <TableCell className="max-w-[260px] text-sm text-muted-foreground"><span className="line-clamp-2">{row.commentaire_exploitation || row.commentaire_chef || row.motif || '—'}</span></TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{formatDisplayDateTime(row.updated_at || row.created_at)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
    </>
  );
};

export default MobiTechnicienSuivi;
