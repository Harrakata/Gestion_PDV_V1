import { useEffect, useState } from 'react';
import { CalendarCheck, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CIBLE_LABELS, ligneError, todayKey } from '@/features/campagnes/campagnesModel';
import { formatDay } from '@/components/campagnes/PlanningProposalEditor';

const CRENEAU_LABELS = { matin: 'Matin', apres_midi: 'Après-midi' };
export const technicienLabel = (technicien) => [technicien?.prenom, technicien?.nom].filter(Boolean).join(' ') || technicien?.matricule || '';

/**
 * Planifier ou modifier une intervention de campagne : date (de sa période jusqu'à la fin de la
 * campagne), créneau, technicien.
 * @param target  { mode: 'planifier' | 'modifier', echeance, initial: { date, creneau, technicien_id } } | null
 */
const InterventionEditDialog = ({ target, campagneFin, techniciens = [], saving, onClose, onSubmit }) => {
  const [form, setForm] = useState({ date: '', creneau: 'matin', technicien_id: '' });
  useEffect(() => {
    if (target) setForm({ date: target.initial?.date || '', creneau: target.initial?.creneau || 'matin', technicien_id: target.initial?.technicien_id ? String(target.initial.technicien_id) : '' });
  }, [target]);
  const today = todayKey();
  const e = target?.echeance;
  const error = e ? ligneError(form, e, today, campagneFin) : null;
  const max = e ? (campagneFin && campagneFin > e.periode_fin ? campagneFin : e.periode_fin) : undefined;
  const min = e ? (e.periode_debut > today ? e.periode_debut : today) : undefined;
  const modifier = target?.mode === 'modifier';

  const submit = () => {
    if (error) return;
    const technicien = techniciens.find((row) => String(row.id) === form.technicien_id);
    onSubmit({ ...form, technicien_nom: technicienLabel(technicien) || e?.technicien_nom || null });
  };

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{modifier ? "Modifier l'intervention" : "Planifier l'intervention"}</DialogTitle>
          <DialogDescription>
            {e ? <><span translate="no">{e.code_point_vente || e.agence_nom}</span>{` · ${CIBLE_LABELS[e.cible]} · période du ${formatDay(e.periode_debut)} au ${formatDay(e.periode_fin)}`}</> : null}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="intervention-date">Date</Label>
            <Input id="intervention-date" type="date" min={min} max={max} value={form.date} onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))} disabled={saving} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="intervention-creneau">Créneau</Label>
            <Select value={form.creneau} onValueChange={(creneau) => setForm((current) => ({ ...current, creneau }))} disabled={saving}>
              <SelectTrigger id="intervention-creneau"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(CRENEAU_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="intervention-technicien">Technicien</Label>
            <Select value={form.technicien_id} onValueChange={(technicien_id) => setForm((current) => ({ ...current, technicien_id }))} disabled={saving}>
              <SelectTrigger id="intervention-technicien"><SelectValue placeholder="Choisir" /></SelectTrigger>
              <SelectContent>
                {techniciens.map((technicien) => <SelectItem key={technicien.id} value={String(technicien.id)}>{technicienLabel(technicien)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {e && form.date > e.periode_fin && !error ? <p className="text-xs text-info-muted-foreground">Après la période prévue (jusqu'à la fin de la campagne).</p> : null}
          {error && form.date ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Fermer</Button>
          <Button type="button" onClick={submit} disabled={saving || Boolean(error)}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CalendarCheck className="mr-2 h-4 w-4" />} {modifier ? 'Enregistrer' : 'Planifier'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default InterventionEditDialog;
