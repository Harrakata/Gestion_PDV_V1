import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/ui/status-badge';
import MobileDetailsList from '@/components/ui/mobile-details-list';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useIsPhone } from '@/hooks/useIsPhone';
import { formatDisplayDate, formatDisplayDateTime } from '@/lib/guichetiereSpace';
import { getMaintenancePlanningShiftLabel } from '@/lib/maintenancePlanning';
import { getMaintenancePlanningRequestStatusTone, getMaintenancePlanningRequestTypeLabel } from '@/lib/maintenancePlanningRequests';

/**
 * Demandes de modification du planning 20XX (chef d'agence, Exploitation), en format compact :
 * technicien et agence, créneau planifié, demande, statut et suivi ; liste dépliable sur téléphone.
 *
 * @param requests     demandes à afficher
 * @param showAgence   afficher la région et l'agence (Exploitation)
 * @param canProcess   (demande) => true si elle attend ce profil (boutons Valider / Refuser)
 * @param onProcess    (demande, approuvée) => traitement
 * @param disabled     boutons désactivés (chargement, lecture seule)
 * @param commentFirst 'chef' | 'exploitation' : commentaire affiché en premier
 * @param emptyText    texte sans demande
 * @param pointOf      (demande) => point de vente concerné (planning MOBI), facultatif
 */
const PlanningRequestsTable = ({ requests, showAgence = false, canProcess, onProcess, disabled = false, commentFirst = 'chef', emptyText, pointOf = null }) => {
  const isPhone = useIsPhone();
  const technicienOf = (request) => request.technicien_nom || request.technicien_matricule || '—';
  const comment = (request) => (commentFirst === 'exploitation'
    ? request.commentaire_exploitation || request.commentaire_chef || request.motif
    : request.commentaire_chef || request.commentaire_exploitation || request.motif) || '';
  const demande = (request) => [
    getMaintenancePlanningRequestTypeLabel(request.type_demande),
    request.date_souhaitee ? `→ ${formatDisplayDate(request.date_souhaitee)}` : null,
  ].filter(Boolean).join(' ');
  const traitements = (request) => [
    request.date_traitement_chef ? `Chef : ${formatDisplayDateTime(request.date_traitement_chef)}` : null,
    request.date_traitement_exploitation ? `Exploitation : ${formatDisplayDateTime(request.date_traitement_exploitation)}` : null,
  ].filter(Boolean);
  const actions = (request) => (canProcess(request) ? (
    <div className="flex justify-end gap-1.5">
      <Button size="sm" className="h-8" onClick={() => onProcess(request, true)} disabled={disabled}>Valider</Button>
      <Button size="sm" className="h-8" variant="destructive" onClick={() => onProcess(request, false)} disabled={disabled}>Refuser</Button>
    </div>
  ) : (
    <span className="text-xs text-muted-foreground">{request.traitee_par_exploitation || request.traitee_par_chef || 'Traitée'}</span>
  ));

  if (isPhone) {
    return (
      <MobileDetailsList
        data-demandes-planning
        items={requests}
        getKey={(request) => request.id}
        title={(request) => <span translate="no">{technicienOf(request)}</span>}
        status={(request) => ({ label: request.statut, tone: getMaintenancePlanningRequestStatusTone(request.statut) })}
        date={(request) => formatDisplayDate(request.date_planification)}
        details={(request) => [
          showAgence ? ['Agence', <span key="a" translate="no">{request.agence_nom || '—'}</span>, request.region] : null,
          pointOf ? ['Point de vente', <span key="p" translate="no">{pointOf(request) || '—'}</span>] : null,
          ['Créneau', getMaintenancePlanningShiftLabel(request.creneau)],
          ['Demande', demande(request)],
          ['Suivi', comment(request) || null, traitements(request).join(' · ') || null],
          ['Actions', actions(request)],
        ].filter(Boolean)}
        empty={emptyText}
        count={requests.length ? `${requests.length} demande(s) affichée(s).` : null}
      />
    );
  }

  if (!requests.length) return <p className="py-4 text-center text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <div className="space-y-2">
      <Table data-demandes-planning>
        <TableHeader>
          <TableRow>
            <TableHead>Technicien</TableHead>
            <TableHead>Créneau planifié</TableHead>
            <TableHead>Demande</TableHead>
            <TableHead>Statut</TableHead>
            <TableHead>Suivi</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {requests.map((request) => (
            <TableRow key={request.id} data-demande-planning={request.id}>
              <TableCell className="py-2">
                <span className="font-medium" translate="no">{technicienOf(request)}</span>
                {showAgence ? (
                  <span className="block text-xs text-muted-foreground" translate="no">{[request.region, request.agence_nom].filter(Boolean).join(' · ') || '—'}</span>
                ) : null}
                {pointOf ? <span className="block text-xs text-muted-foreground" translate="no">{pointOf(request) || '—'}</span> : null}
              </TableCell>
              <TableCell className="whitespace-nowrap py-2">
                {formatDisplayDate(request.date_planification)}
                <span className="block text-xs text-muted-foreground">{getMaintenancePlanningShiftLabel(request.creneau)}</span>
              </TableCell>
              <TableCell className="py-2">{demande(request)}</TableCell>
              <TableCell className="py-2">
                <StatusBadge tone={getMaintenancePlanningRequestStatusTone(request.statut)}>{request.statut}</StatusBadge>
                {traitements(request).map((line) => <span key={line} className="block whitespace-nowrap text-xs text-muted-foreground">{line}</span>)}
              </TableCell>
              <TableCell className="max-w-[280px] py-2 text-sm text-muted-foreground">
                <span className="line-clamp-2" title={comment(request) || undefined}>{comment(request) || '—'}</span>
              </TableCell>
              <TableCell className="py-2 text-right">{actions(request)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-center text-xs text-muted-foreground">{requests.length} demande(s) affichée(s).</p>
    </div>
  );
};

export default PlanningRequestsTable;
