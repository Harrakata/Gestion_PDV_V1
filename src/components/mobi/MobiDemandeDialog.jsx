import { useEffect, useState } from 'react';
import { Loader2, PlayCircle, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ChoiceButtons from '@/components/ui/choice-buttons';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import StatusBadge from '@/components/ui/status-badge';
import { useToast } from '@/components/ui/use-toast';
import { describeError } from '@/lib/errors';
import { appLocale } from '@/i18n/language';
import { CRENEAU_LABELS, localDate } from '@/features/mobi/mobiPlanningModel';
import { DEMANDE_TYPES, canRequestModification, demandeError, demandePayload } from '@/features/mobi/mobiDemandesModel';
import { getMaintenancePlanningRequestStatusTone, getMaintenancePlanningRequestTypeLabel } from '@/lib/maintenancePlanningRequests';

const EMPTY_FORM = { type: DEMANDE_TYPES.UNAVAILABILITY, dateSouhaitee: '', motif: '' };
const formatDay = (value) => {
  const [y, m, d] = String(value || '').slice(0, 10).split('-').map(Number);
  return y ? new Date(y, m - 1, d).toLocaleDateString(appLocale(), { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
};

/**
 * Clic du technicien sur une intervention MOBI planifiée : la réaliser, ou demander une modification
 * (indisponibilité, changement de date) au chef d'agence puis à l'Exploitation — comme pour le 20XX.
 *
 * @param row        intervention planifiée (mobi_planning) ou null (fermé)
 * @param pending    demande en cours pour cette intervention, ou undefined
 * @param onRealize  (row) => ouvrir la fiche d'intervention
 * @param repository dépôt des demandes (createMobiDemandesRepository)
 * @param onCreated  () => relire les demandes
 */
const MobiDemandeDialog = ({ row, pending, technicien, repository, onClose, onRealize, onCreated }) => {
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY_FORM);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setForm(EMPTY_FORM); setAsking(false); }, [row?.id]);
  const today = localDate();
  const canAsk = Boolean(row) && canRequestModification(row, today) && !pending;
  const error = row ? demandeError(form, row, today) : null;
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  const send = async () => {
    if (error) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast({ title: 'Connexion requise', description: 'La demande part au chef d’agence : reconnectez-vous puis réessayez.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      await repository.create(demandePayload(form, row, technicien));
      toast({ title: 'Demande envoyée', description: 'Votre chef d’agence va la traiter, puis l’Exploitation.', className: 'bg-success text-success-foreground' });
      onCreated?.();
      onClose();
    } catch (failure) {
      toast({ title: 'Envoi impossible', description: describeError(failure, 'MobiDemandeDialog'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(row)} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-lg" data-mobi-demande-dialog>
        <DialogHeader>
          <DialogTitle className="text-primary">
            <span translate="no">{row?.code_point_vente}</span> · <span translate="no">{row?.agence_nom}</span>
          </DialogTitle>
          <DialogDescription>
            <span className="capitalize">{formatDay(row?.date_prevue)}</span> · <span>{CRENEAU_LABELS[row?.creneau]}</span>
          </DialogDescription>
        </DialogHeader>

        {pending ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning-muted px-3 py-2 text-sm text-warning-muted-foreground" data-demande-en-cours>
            <span>Demande en cours</span> : <span>{getMaintenancePlanningRequestTypeLabel(pending.type_demande)}</span>
            <StatusBadge tone={getMaintenancePlanningRequestStatusTone(pending.statut)}>{pending.statut}</StatusBadge>
          </div>
        ) : null}

        {asking ? (
          <div className="space-y-3">
            <ChoiceButtons
              label="Type de demande"
              value={form.type}
              onChange={(type) => set({ type })}
              options={Object.values(DEMANDE_TYPES).map((value) => ({ value, label: getMaintenancePlanningRequestTypeLabel(value) }))}
              disabled={saving}
            />
            {form.type === DEMANDE_TYPES.DATE_CHANGE ? (
              <div className="space-y-1">
                <Label htmlFor="mobi-demande-date">Nouvelle date souhaitée</Label>
                <Input id="mobi-demande-date" type="date" min={today} value={form.dateSouhaitee} onChange={(event) => set({ dateSouhaitee: event.target.value })} disabled={saving} />
              </div>
            ) : null}
            <div className="space-y-1">
              <Label htmlFor="mobi-demande-motif">Motif</Label>
              <Textarea id="mobi-demande-motif" rows={3} value={form.motif} onChange={(event) => set({ motif: event.target.value })} placeholder="Expliquez la raison de la demande..." disabled={saving} />
            </div>
            {error ? <p className="text-xs text-muted-foreground">{error}</p> : null}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setAsking(false)} disabled={saving}>Retour</Button>
              <Button type="button" onClick={send} disabled={saving || Boolean(error)}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Envoyer la demande
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {canAsk ? <Button type="button" variant="outline" onClick={() => setAsking(true)}>Demander une modification</Button> : null}
            <Button type="button" onClick={() => onRealize(row)}><PlayCircle className="mr-2 h-4 w-4" />Réaliser l'intervention</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default MobiDemandeDialog;
