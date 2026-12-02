import { ClipboardCheck, PenLine } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/ui/status-badge';
import { appLocale } from '@/i18n/language';
import { CIBLES, VALIDATION_STATUTS } from '@/features/validationIntervention/validationInterventionModel';

const formatDateTime = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString(appLocale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '';
};

/**
 * Interventions envoyées par les techniciens, à signer et valider (chef d'agence, guichetière).
 * Rien n'est affiché s'il n'y en a pas.
 */
const InterventionsAValider = ({ rows = [], onOpen, description }) => {
  const pending = rows.filter((row) => row.statut === VALIDATION_STATUTS.EN_ATTENTE);
  if (!pending.length) return null;
  return (
    <Card className="border-warning/40" data-interventions-a-valider>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" /> {`Interventions à valider (${pending.length})`}</CardTitle>
        <CardDescription>{description || 'Envoyées par les techniciens : relisez, signez et validez, ou refusez avec un motif.'}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {pending.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm" data-a-valider={row.id}>
            <div className="min-w-0">
              <p className="font-medium text-foreground">
                <StatusBadge tone="info" className="mr-2 text-xs">{row.cible === CIBLES.MOBI ? 'MOBI' : '20XX'}</StatusBadge>
                <span translate="no">{row.cible === CIBLES.MOBI ? row.code_point_vente : row.terminal_reference}</span>
                {row.resume ? <span className="font-normal text-muted-foreground"> · {row.resume}</span> : null}
              </p>
              <p className="text-xs text-muted-foreground">
                <span translate="no">{row.technicien_nom}</span> · <span>{formatDateTime(row.date_intervention)}</span>
                {row.rappels > 0 ? <> · <span className="font-medium text-warning-muted-foreground">{`${row.rappels} rappel(s)`}</span></> : null}
              </p>
            </div>
            <Button type="button" size="sm" onClick={() => onOpen(row.id)}>
              <PenLine className="mr-1.5 h-4 w-4" /> Signer et valider
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
};

export default InterventionsAValider;
