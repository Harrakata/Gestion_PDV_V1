import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Combobox } from '@/components/ui/Combobox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { describeError } from '@/lib/errors';
import { logAudit, AUDIT_ACTIONS, AUDIT_ENTITIES } from '@/lib/auditLog';
import { triggerPush } from '@/lib/pushNotifications';
import { isNotifTypeEnabled, isRoleNotifEnabled } from '@/lib/notificationSettings';
import { ROLES, ROLE_LABELS, technicienName } from '@/features/zones/zonesModel';
import { formatZoneDate } from '@/hooks/useZonesTechniciens';

// Valeur d'un champ « date et heure » (heure locale) pour un instant.
const localInput = (ms) => {
  const date = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const tomorrowMorning = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(8, 0, 0, 0);
  return date.getTime();
};

/**
 * Technicien en charge d'une zone.
 *  - mode 'change'  : change maintenant (la période en cours du même rôle se termine).
 *  - mode 'program' : programme une période (titulaire ou remplaçant), avec ou sans fin.
 */
const ZoneAffectationDialog = ({ open, onOpenChange, mode = 'change', zone, techniciens = [], repository, actor, onDone }) => {
  const { toast } = useToast();
  const [form, setForm] = useState({ technicienId: '', role: ROLES.TITULAIRE, debut: '', fin: '', motif: '' });
  const [saving, setSaving] = useState(false);
  const isProgram = mode === 'program';

  useEffect(() => {
    if (!open) return;
    setForm({ technicienId: '', role: isProgram ? ROLES.REMPLACANT : ROLES.TITULAIRE, debut: localInput(tomorrowMorning()), fin: '', motif: '' });
  }, [open, isProgram]);

  const options = techniciens.map((technicien) => ({
    value: String(technicien.id),
    label: `${technicienName(technicien)}${technicien.matricule ? ` (${technicien.matricule})` : ''}`,
  }));

  const submit = async () => {
    const technicien = techniciens.find((row) => String(row.id) === form.technicienId);
    if (!technicien) {
      toast({ title: 'Technicien requis', description: 'Choisissez un technicien.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const saved = isProgram
        ? await repository.addAffectation(zone.id, { technicien, role: form.role, debut: form.debut ? new Date(form.debut) : null, fin: form.fin ? new Date(form.fin) : null, motif: form.motif }, actor?.nom)
        : await repository.changeNow(zone.id, { technicien, role: form.role, motif: form.motif }, actor?.nom);
      const when = saved?.fin ? `du ${formatZoneDate(saved.debut, { withTime: true })} au ${formatZoneDate(saved.fin, { withTime: true })}` : `à partir du ${formatZoneDate(saved?.debut, { withTime: true })}`;
      logAudit({
        space: 'espace-exploitation',
        actorId: actor?.id, actorName: actor?.nom, actorRole: 'exploitation',
        action: AUDIT_ACTIONS.UPDATE, entity: AUDIT_ENTITIES.ZONE, entityId: zone.id, entityLabel: zone.nom,
        details: { technicien: technicienName(technicien), role: form.role, debut: saved?.debut, fin: saved?.fin || null },
      });
      if (isNotifTypeEnabled('zone_affectation') && isRoleNotifEnabled('technicien')) {
        triggerPush(
          { role: 'technicien', user_id: String(technicien.id) },
          {
            title: form.role === ROLES.REMPLACANT ? `Remplacement programmé : zone ${zone.nom}` : `Zone confiée : ${zone.nom}`,
            body: `Vous êtes ${form.role === ROLES.REMPLACANT ? 'remplaçant' : 'titulaire'} ${when}.`,
            url: '/espace-technicien',
          },
        );
      }
      toast({ title: isProgram ? 'Période programmée' : 'Technicien changé', description: `${technicienName(technicien)} · ${ROLE_LABELS[form.role]} · ${when}` });
      onOpenChange(false);
      onDone?.();
    } catch (error) {
      toast({ title: "Échec de l'enregistrement", description: describeError(error, 'ZoneAffectationDialog'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !saving && onOpenChange(value)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isProgram ? 'Programmer une période' : 'Changer le technicien maintenant'}</DialogTitle>
          <DialogDescription>
            {isProgram
              ? 'Un remplaçant prend la main pendant sa période (congé, absence) ; un titulaire programmé prend la suite à la date choisie.'
              : 'La période en cours se termine maintenant ; le technicien choisi prend la zone dès maintenant.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="zone-technicien">Technicien</Label>
            <Combobox
              id="zone-technicien"
              modal
              options={options}
              value={form.technicienId}
              onSelect={(technicienId) => setForm((f) => ({ ...f, technicienId }))}
              placeholder="Choisir un technicien"
              searchPlaceholder="Rechercher un technicien..."
              emptyText="Aucun technicien trouvé."
              disabled={saving}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Rôle</Label>
            <Select value={form.role} onValueChange={(role) => setForm((f) => ({ ...f, role }))} disabled={saving}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ROLES.TITULAIRE}>Titulaire</SelectItem>
                <SelectItem value={ROLES.REMPLACANT}>Remplaçant</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {isProgram && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="zone-debut">Début</Label>
                <Input id="zone-debut" type="datetime-local" value={form.debut} onChange={(event) => setForm((f) => ({ ...f, debut: event.target.value }))} disabled={saving} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="zone-fin">Fin (facultatif)</Label>
                <Input id="zone-fin" type="datetime-local" value={form.fin} onChange={(event) => setForm((f) => ({ ...f, fin: event.target.value }))} disabled={saving} />
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="zone-motif">Motif (facultatif)</Label>
            <Textarea id="zone-motif" rows={2} value={form.motif} onChange={(event) => setForm((f) => ({ ...f, motif: event.target.value }))} placeholder="Exemple : congé annuel du titulaire" disabled={saving} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Annuler</Button>
          <Button onClick={submit} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {isProgram ? 'Programmer' : 'Changer maintenant'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ZoneAffectationDialog;
