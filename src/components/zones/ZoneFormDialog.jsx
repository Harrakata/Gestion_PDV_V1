import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Combobox } from '@/components/ui/Combobox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { describeError } from '@/lib/errors';
import { logAudit, AUDIT_ACTIONS, AUDIT_ENTITIES } from '@/lib/auditLog';
import { ELEMENT_TYPES, elementKey, normKey } from '@/features/zones/zonesModel';

const EMPTY = { nom: '', code: '', description: '', agences: [], pvms: [] };

/**
 * Création ou modification d'une zone : nom, code, description et périmètre (agences, points de
 * vente Mobi). Un élément déjà dans une autre zone y est retiré (signalé avant l'enregistrement).
 */
const ZoneFormDialog = ({ open, onOpenChange, zone = null, overview, repository, actor, onSaved }) => {
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const agences = overview?.reference?.agences || [];
  const pvms = overview?.reference?.pvms || [];
  const zonesById = useMemo(() => Object.fromEntries((overview?.rows || []).map((row) => [String(row.id), row])), [overview]);

  useEffect(() => {
    if (!open) return;
    const elements = zone?.elements || [];
    setForm({
      nom: zone?.nom || '',
      code: zone?.code || '',
      description: zone?.description || '',
      agences: elements.filter((row) => row.element_type === ELEMENT_TYPES.AGENCE).map((row) => row.element_cle),
      pvms: elements.filter((row) => row.element_type === ELEMENT_TYPES.PVM).map((row) => row.element_cle),
    });
  }, [open, zone]);

  // Élément → zone actuelle (toutes zones), pour signaler les déplacements.
  const owner = useMemo(() => new Map((overview?.perimetre || [])
    .filter((row) => !row.fin)
    .map((row) => [elementKey(row.element_type, row.element_cle), String(row.zone_id)])), [overview]);
  const ownerName = (type, cle) => {
    const zoneId = owner.get(elementKey(type, cle));
    return zoneId && zoneId !== String(zone?.id) ? zonesById[zoneId]?.nom || null : null;
  };

  const agenceOptions = agences.filter((agence) => normKey(agence.codePDV)).map((agence) => {
    const other = ownerName(ELEMENT_TYPES.AGENCE, agence.codePDV);
    return { value: normKey(agence.codePDV), label: `${agence.nom} (${agence.codePDV})${other ? ` — zone ${other}` : ''}`, searchValue: `${agence.nom} ${agence.codePDV} ${agence.secteur || ''} ${agence.region || ''}` };
  });
  const pvmOptions = pvms.filter((pvm) => normKey(pvm.codePointVente)).map((pvm) => {
    const other = ownerName(ELEMENT_TYPES.PVM, pvm.codePointVente);
    return { value: normKey(pvm.codePointVente), label: `${pvm.codePointVente} · ${pvm.agenceNom || '—'}${other ? ` — zone ${other}` : ''}`, searchValue: `${pvm.codePointVente} ${pvm.agenceNom || ''} ${pvm.terminalReference || ''} ${pvm.guichetiereNom || ''}` };
  });

  const moving = [
    ...form.agences.map((cle) => ({ cle, nom: agences.find((agence) => normKey(agence.codePDV) === cle)?.nom || cle, from: ownerName(ELEMENT_TYPES.AGENCE, cle) })),
    ...form.pvms.map((cle) => ({ cle, nom: cle, from: ownerName(ELEMENT_TYPES.PVM, cle) })),
  ].filter((item) => item.from);

  const submit = async () => {
    if (!form.nom.trim()) {
      toast({ title: 'Nom requis', description: 'Donnez un nom à la zone.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const saved = zone?.id
        ? (await repository.updateZone(zone.id, form, actor?.nom), zone)
        : await repository.createZone(form, actor?.nom);
      const wanted = [
        ...form.agences.map((cle) => {
          const agence = agences.find((row) => normKey(row.codePDV) === cle);
          return { element_type: ELEMENT_TYPES.AGENCE, element_cle: cle, element_nom: agence?.nom || cle, agence_nom: agence?.nom || null };
        }),
        ...form.pvms.map((cle) => {
          const pvm = pvms.find((row) => normKey(row.codePointVente) === cle);
          return { element_type: ELEMENT_TYPES.PVM, element_cle: cle, element_nom: cle, agence_nom: pvm?.agenceNom || null };
        }),
      ];
      const result = await repository.savePerimeter(saved.id, wanted, actor?.nom);
      logAudit({
        space: 'espace-exploitation',
        actorId: actor?.id, actorName: actor?.nom, actorRole: 'exploitation',
        action: zone?.id ? AUDIT_ACTIONS.UPDATE : AUDIT_ACTIONS.CREATE,
        entity: AUDIT_ENTITIES.ZONE, entityId: saved.id, entityLabel: form.nom.trim(),
        details: { agences: form.agences.length, pointsVente: form.pvms.length, deplaces: result.moved.length },
      });
      toast({
        title: zone?.id ? 'Zone enregistrée' : 'Zone créée',
        description: result.moved.length ? `${result.moved.length} élément(s) déplacé(s) depuis une autre zone.` : undefined,
      });
      onOpenChange(false);
      onSaved?.(saved.id);
    } catch (error) {
      toast({ title: "Échec de l'enregistrement", description: describeError(error, 'ZoneFormDialog'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !saving && onOpenChange(value)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{zone?.id ? 'Modifier la zone' : 'Nouvelle zone'}</DialogTitle>
          <DialogDescription>Une zone regroupe des agences (avec leurs terminaux) et des points de vente Mobi confiés à un technicien.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="zone-nom">Nom de la zone</Label>
              <Input id="zone-nom" value={form.nom} onChange={(event) => setForm((f) => ({ ...f, nom: event.target.value }))} placeholder="Exemple : Bamako rive gauche" disabled={saving} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="zone-code">Code</Label>
              <Input id="zone-code" value={form.code} onChange={(event) => setForm((f) => ({ ...f, code: event.target.value }))} placeholder="Exemple : Z01" disabled={saving} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="zone-description">Description</Label>
            <Textarea id="zone-description" rows={2} value={form.description} onChange={(event) => setForm((f) => ({ ...f, description: event.target.value }))} placeholder="Quartiers, consignes d'accès…" disabled={saving} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="zone-agences">Agences</Label>
            <Combobox
              id="zone-agences"
              multi
              modal
              options={agenceOptions}
              value={form.agences}
              onSelect={(values) => setForm((f) => ({ ...f, agences: values }))}
              placeholder="Choisir des agences"
              searchPlaceholder="Rechercher une agence..."
              emptyText="Aucune agence trouvée."
              disabled={saving}
            />
            <p className="text-xs text-muted-foreground">Les terminaux de chaque agence suivent l'agence. Les points de vente Mobi d'une agence lui sont rattachés, sauf s'ils sont listés dans une autre zone.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="zone-pvms">Points de vente Mobi</Label>
            <Combobox
              id="zone-pvms"
              multi
              modal
              options={pvmOptions}
              value={form.pvms}
              onSelect={(values) => setForm((f) => ({ ...f, pvms: values }))}
              placeholder="Choisir des points de vente"
              searchPlaceholder="Rechercher un point de vente..."
              emptyText="Aucun point de vente actif."
              disabled={saving}
            />
          </div>
          {moving.length > 0 && (
            <div className="flex gap-2 rounded-xl border border-warning/30 bg-warning-muted p-3 text-sm text-warning-muted-foreground">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-medium">Ces éléments seront retirés de leur zone actuelle :</p>
                <ul className="mt-1 list-disc pl-4">
                  {moving.map((item) => <li key={item.cle}>{item.nom} — zone {item.from}</li>)}
                </ul>
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Annuler</Button>
          <Button onClick={submit} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ZoneFormDialog;
