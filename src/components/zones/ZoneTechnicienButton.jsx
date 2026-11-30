import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, HardHat, Loader2, MapPinned, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import EmptyState from '@/components/ui/empty-state';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { triggerMessagePush } from '@/lib/pushNotifications';
import { isNotifTypeEnabled, isRoleNotifEnabled } from '@/lib/notificationSettings';
import { supabase } from '@/lib/supabaseClient';
import { describeError, reportError } from '@/lib/errors';
import { resources } from '@/lib/resourceMode';
import { useFeature } from '@/hooks/useFeatureFlags';
import { createZonesRepository } from '@/features/zones/zonesRepository';
import { ROLES } from '@/features/zones/zonesModel';
import { formatZoneDate } from '@/hooks/useZonesTechniciens';
import { TechnicienContact } from '@/components/zones/zoneUi';

// La zone change rarement : relue à l'ouverture si la dernière lecture date un peu.
const STALE_MS = resources.blockedDevices || 15 * 60 * 1000;

/**
 * Bouton d'en-tête des espaces d'agence (chef d'agence, guichetière) : nom de la zone et
 * technicien en charge, à qui l'on envoie une notification (cloche et push). Rien n'est affiché
 * (ni lu) si la fonctionnalité est désactivée ou si l'agence n'est dans aucune zone.
 * @param sender { id, nom, role } : la personne connectée (auteur du message)
 */
const ZoneTechnicienButton = ({ agenceNom, sender = {}, className = '' }) => {
  const { toast } = useToast();
  const [composing, setComposing] = useState(false);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const enabled = useFeature('zones-techniciens');
  const repository = useMemo(() => createZonesRepository(supabase), []);
  const [info, setInfo] = useState(undefined); // undefined : pas encore lu ; null : aucune zone
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const readAt = useRef(0);

  const load = useCallback(async () => {
    if (!enabled || !agenceNom) return;
    setLoading(true);
    try {
      setInfo(await repository.zoneOfAgence(agenceNom));
      readAt.current = Date.now();
    } catch (error) {
      reportError(error, { where: 'ZoneTechnicienButton' });
      setInfo((previous) => (previous === undefined ? null : previous));
    } finally {
      setLoading(false);
    }
  }, [enabled, agenceNom, repository]);

  useEffect(() => { load(); }, [load]);

  if (!enabled || !info) return null;

  const openDialog = () => {
    setOpen(true);
    setComposing(false);
    setMessage('');
    if (Date.now() - readAt.current > STALE_MS) load();
  };
  const send = async () => {
    setSending(true);
    try {
      const { messageId } = await repository.notifyFromAgence({
        zone: info.zone,
        technicien: info.technicien || info.responsable,
        message,
        sender: { id: sender.id, nom: sender.nom, role: sender.role, agence: agenceNom },
      });
      if (messageId != null && isNotifTypeEnabled('message') && isRoleNotifEnabled('technicien')) triggerMessagePush(messageId, ['technicien']);
      toast({ title: 'Notification envoyée', description: `${info.responsable?.technicien_nom || 'Le technicien'} la verra dans ses notifications.` });
      setComposing(false);
      setMessage('');
      setOpen(false);
    } catch (error) {
      toast({ title: "Échec de l'envoi", description: describeError(error, 'ZoneTechnicienButton'), variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };
  const { zone, responsable, titulaire, technicien, next } = info;
  const subtitle = responsable
    ? [
      responsable.role === ROLES.REMPLACANT ? `Remplace ${titulaire?.technicien_nom || 'le titulaire'}` : 'Technicien titulaire',
      responsable.fin ? `jusqu'au ${formatZoneDate(responsable.fin, { withTime: true })}` : null,
    ].filter(Boolean).join(' · ')
    : null;

  return (
    <>
      <Button variant="outline" size="sm" className={className} onClick={openDialog} title={`Technicien de la zone ${zone.nom}`} aria-label="Technicien de ma zone">
        <HardHat className="h-4 w-4" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><MapPinned className="h-5 w-5 text-primary" /> Zone {zone.nom}</DialogTitle>
            <DialogDescription>Technicien en charge de la maintenance de votre agence. Envoyez-lui une notification : il la reçoit dans son espace et sur son téléphone.</DialogDescription>
          </DialogHeader>
          {loading && !technicien && !responsable ? (
            <div className="flex justify-center py-6"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : responsable ? (
            <div className="space-y-3">
              <TechnicienContact technicien={technicien} fallbackName={responsable.technicien_nom} subtitle={subtitle} onNotify={composing ? null : () => setComposing(true)} actions={false} />
              {composing ? (
                <div className="space-y-2 rounded-xl border border-border p-3">
                  <Label htmlFor="zone-notification" className="flex items-center gap-1.5"><BellRing className="h-4 w-4 text-primary" /> Message au technicien</Label>
                  <Textarea id="zone-notification" rows={4} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Ex. : le terminal ne s'allume plus, merci de passer dès que possible." disabled={sending} autoFocus />
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => { setComposing(false); setMessage(''); }} disabled={sending}>Annuler</Button>
                    <Button type="button" size="sm" onClick={send} disabled={sending || !message.trim()}>
                      {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />} Envoyer
                    </Button>
                  </div>
                </div>
              ) : null}
              {next?.type === 'debut' ? (
                <p className="text-sm text-muted-foreground">
                  À partir du {formatZoneDate(next.at, { withTime: true })} : <span translate="no">{next.affectation.technicien_nom || '—'}</span>
                  {next.affectation.role === ROLES.REMPLACANT ? ' (remplaçant)' : ''}.
                </p>
              ) : null}
            </div>
          ) : (
            <EmptyState compact icon={HardHat} title="Aucun technicien en charge actuellement" description="Pour une urgence, contactez l'exploitation." />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ZoneTechnicienButton;
