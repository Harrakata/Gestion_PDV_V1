import { useEffect, useState } from 'react';
import { BellRing, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { describeError } from '@/lib/errors';
import { triggerMessagePush } from '@/lib/pushNotifications';
import { isNotifTypeEnabled, isRoleNotifEnabled } from '@/lib/notificationSettings';
import { CRENEAU_LABELS } from '@/features/mobi/mobiPlanningModel';
import { ECHEANCE_ETATS, ECHEANCE_ETAT_META, campaignReminderMessage } from '@/features/campagnes/campagnesModel';
import { formatDay } from '@/components/campagnes/PlanningProposalEditor';

/**
 * Rappel au technicien d'une intervention de campagne (comme dans Zones techniciens) : il le reçoit
 * dans sa cloche et en notification push ; l'envoi est inscrit dans l'historique de sa zone.
 * @param target { echeance, etat, prevue } | null
 */
const CampagneReminderDialog = ({ target, campagne, repository, actor, onClose, onSent }) => {
  const { toast } = useToast();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const e = target?.echeance;

  useEffect(() => {
    if (target) setMessage(campaignReminderMessage({ campagne, echeance: target.echeance, etat: target.etat, prevue: target.prevue, formatDay, creneauLabel: (value) => CRENEAU_LABELS[value] || value }));
  }, [target, campagne]);

  const submit = async () => {
    setSending(true);
    try {
      const label = e.code_point_vente || e.agence_nom;
      const { messageId } = await repository.sendReminder({
        campagne,
        echeance: e,
        message,
        retard: target.etat === ECHEANCE_ETATS.EN_RETARD || target.etat === ECHEANCE_ETATS.NON_PLANIFIEE,
        actionLibelle: `Campagne ${campagne.nom} — ${label}`,
        sender: { id: actor?.id, nom: actor?.nom },
      });
      if (messageId != null && isNotifTypeEnabled('message') && isRoleNotifEnabled('technicien')) triggerMessagePush(messageId, ['technicien']);
      toast({ title: 'Rappel envoyé', description: `${e.technicien_nom || 'Le technicien'} le verra dans ses notifications.` });
      onSent?.();
      onClose();
    } catch (error) {
      toast({ title: "Échec de l'envoi", description: describeError(error, 'CampagneReminderDialog'), variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && !sending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><BellRing className="h-5 w-5 text-primary" /> Envoyer un rappel</DialogTitle>
          <DialogDescription>
            À <span translate="no">{e?.technicien_nom || '—'}</span>{' · '}<span translate="no">{e?.code_point_vente || e?.agence_nom}</span>
            {target?.etat ? <>{' · '}{ECHEANCE_ETAT_META[target.etat]?.label}</> : null}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="campagne-rappel">Message</Label>
          <Textarea id="campagne-rappel" rows={5} value={message} onChange={(event) => setMessage(event.target.value)} disabled={sending} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={sending}>Annuler</Button>
          <Button onClick={submit} disabled={sending || !message.trim()}>{sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Envoyer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CampagneReminderDialog;
