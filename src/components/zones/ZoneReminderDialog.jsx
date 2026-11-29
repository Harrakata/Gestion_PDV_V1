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
import { actionLabel, reminderMessage } from '@/features/zones/zonesModel';
import { formatZoneDate } from '@/hooks/useZonesTechniciens';

/**
 * Rappel au technicien en charge d'une zone, à propos d'une action en attente (ou libre). Il le
 * reçoit dans sa cloche et en notification push ; l'envoi est inscrit dans l'historique de la zone.
 */
const ZoneReminderDialog = ({ open, onOpenChange, zone, action = null, technicien, repository, actor, onSent }) => {
  const { toast } = useToast();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (open) setMessage(reminderMessage(action, zone?.nom, formatZoneDate));
  }, [open, action, zone?.nom]);

  const submit = async () => {
    setSending(true);
    try {
      const { messageId } = await repository.sendReminder({
        zone,
        technicien,
        action,
        actionLibelle: action ? actionLabel(action, formatZoneDate) : null,
        message,
        sender: { id: actor?.id, nom: actor?.nom },
      });
      if (isNotifTypeEnabled('message') && isRoleNotifEnabled('technicien')) triggerMessagePush(messageId, ['technicien']);
      toast({ title: 'Rappel envoyé', description: `${technicien?.technicien_nom || 'Le technicien'} le verra dans ses notifications.` });
      onOpenChange(false);
      onSent?.();
    } catch (error) {
      toast({ title: "Échec de l'envoi", description: describeError(error, 'ZoneReminderDialog'), variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !sending && onOpenChange(value)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><BellRing className="h-5 w-5 text-primary" /> Envoyer un rappel</DialogTitle>
          <DialogDescription>
            À <span translate="no">{technicien?.technicien_nom || '—'}</span>, en charge de la zone {zone?.nom}.
            {action ? ` ${actionLabel(action, formatZoneDate)}` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="zone-rappel">Message</Label>
          <Textarea id="zone-rappel" rows={5} value={message} onChange={(event) => setMessage(event.target.value)} disabled={sending} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={sending}>Annuler</Button>
          <Button onClick={submit} disabled={sending || !message.trim()}>{sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Envoyer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ZoneReminderDialog;
