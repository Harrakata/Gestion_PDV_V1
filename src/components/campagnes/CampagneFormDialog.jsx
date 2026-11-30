import { useEffect, useMemo, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Combobox } from '@/components/ui/Combobox';
import AgencesPerimetrePicker from '@/components/campagnes/AgencesPerimetrePicker';
import {
  CIBLES, CIBLE_LABELS, MODES, MODE_LABELS, PERIODICITES, PERIODICITE_LABELS,
  agenceKey, campagneError, campaignPeriods, normalizeAgenceKeys, perimeterAgencies, perimeterOptions, todayKey, updatePerimeter,
} from '@/features/campagnes/campagnesModel';

const ALL = '__all__';
export const EMPTY_CAMPAGNE = {
  id: null, nom: '', description: '', date_debut: '', date_fin: '', cibles: [CIBLES.T20XX], type_intervention: 'preventive',
  nb_interventions: 1, periodicite: 'mois', mode_planification: MODES.EXPLOITATION, perimetre: { regions: [], secteurs: [], agences: [] },
};
const uniqueSorted = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));

/**
 * Nouvelle campagne ou modification d'un brouillon : période, cibles, type, fréquence, mode de
 * planification, périmètre (régions, secteurs, agences), avec l'aperçu du volume d'interventions.
 */
const CampagneFormDialog = ({ draft, onClose, onSave, saving, agences = [], points = [], zonesEnabled }) => {
  // Ancien brouillon (régions ou secteurs sans liste d'agences) : la liste est remplie à l'ouverture.
  const withAgencies = (value) => {
    const next = value || EMPTY_CAMPAGNE;
    const perimetre = { regions: [], secteurs: [], agences: [], ...(next.perimetre || {}) };
    perimetre.agences = normalizeAgenceKeys(perimetre.agences);
    if (!perimetre.agences.length && (perimetre.regions.length || perimetre.secteurs.length)) {
      perimetre.agences = perimeterAgencies(agences, perimetre).map(agenceKey);
    }
    return { ...next, perimetre };
  };
  const [form, setForm] = useState(() => withAgencies(draft));
  useEffect(() => { setForm(withAgencies(draft)); }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  // Régions et secteurs remplissent ou vident la liste des agences ; la liste reste modifiable.
  const setZones = (patch) => setForm((current) => ({ ...current, perimetre: updatePerimeter(agences, current.perimetre, patch) }));
  const setAgences = (codes) => setForm((current) => ({ ...current, perimetre: { ...current.perimetre, agences: normalizeAgenceKeys(codes) } }));
  const multi = (values) => (values || []).filter((value) => value !== ALL);

  const regions = useMemo(() => uniqueSorted(agences.map((agence) => agence.region)), [agences]);
  const secteurs = useMemo(() => uniqueSorted(agences.map((agence) => agence.secteur)), [agences]);
  const agenceOptions = useMemo(() => perimeterOptions(agences), [agences]);
  const selected = useMemo(() => perimeterAgencies(agences, form.perimetre), [agences, form.perimetre]);
  const pdvCount = useMemo(() => {
    const codes = new Set(selected.map((agence) => String(agence.codePDV)));
    const names = new Set(selected.map((agence) => String(agence.nom).toLowerCase()));
    return points.filter((point) => codes.has(String(point.agenceCodePDV)) || names.has(String(point.agenceNom).toLowerCase())).length;
  }, [selected, points]);
  const periods = campaignPeriods(form.date_debut, form.date_fin, form.periodicite).filter((period) => period.fin >= todayKey()).length;
  const n = Number(form.nb_interventions) || 0;
  const volume = periods * n * ((form.cibles.includes(CIBLES.T20XX) ? selected.length : 0) + (form.cibles.includes(CIBLES.MOBI) ? pdvCount : 0));
  const error = campagneError(form);

  const toggleCible = (cible) => set({ cibles: form.cibles.includes(cible) ? form.cibles.filter((value) => value !== cible) : [...form.cibles, cible] });

  return (
    <Dialog open={Boolean(draft)} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{form.id ? 'Modifier la campagne' : 'Nouvelle campagne'}</DialogTitle>
          <DialogDescription>La campagne reste en brouillon jusqu'à son lancement : rien n'est planifié avant.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="campagne-nom">Nom</Label>
            <Input id="campagne-nom" value={form.nom} onChange={(event) => set({ nom: event.target.value })} disabled={saving} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="campagne-description">Description</Label>
            <Textarea id="campagne-description" rows={2} value={form.description || ''} onChange={(event) => set({ description: event.target.value })} disabled={saving} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="campagne-debut">Début</Label>
              <Input id="campagne-debut" type="date" value={form.date_debut} onChange={(event) => set({ date_debut: event.target.value })} disabled={saving} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="campagne-fin">Fin</Label>
              <Input id="campagne-fin" type="date" min={form.date_debut || undefined} value={form.date_fin} onChange={(event) => set({ date_fin: event.target.value })} disabled={saving} />
            </div>
          </div>

          <fieldset className="space-y-2 rounded-xl border border-border p-3" disabled={saving}>
            <legend className="px-1 text-sm font-medium text-foreground">Terminaux concernés</legend>
            {Object.values(CIBLES).map((cible) => (
              <label key={cible} className="flex items-center gap-3 text-sm">
                <input type="checkbox" className="h-4 w-4 rounded border-input" checked={form.cibles.includes(cible)} onChange={() => toggleCible(cible)} />
                <span>{CIBLE_LABELS[cible]}</span>
                <span className="text-xs text-muted-foreground">{cible === CIBLES.T20XX ? 'interventions par agence' : 'interventions par point de vente'}</span>
              </label>
            ))}
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="campagne-type">Type d'intervention</Label>
              <Select value={form.type_intervention} onValueChange={(type_intervention) => set({ type_intervention })} disabled={saving}>
                <SelectTrigger id="campagne-type"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="preventive">Préventive</SelectItem>
                  <SelectItem value="curative">Curative</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="campagne-nb">Interventions</Label>
              <Input id="campagne-nb" type="number" min={1} max={31} value={form.nb_interventions} onChange={(event) => set({ nb_interventions: event.target.value })} disabled={saving} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="campagne-periodicite">Périodicité</Label>
              <Select value={form.periodicite} onValueChange={(periodicite) => set({ periodicite })} disabled={saving}>
                <SelectTrigger id="campagne-periodicite"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PERIODICITES.map((value) => <SelectItem key={value} value={value}>{PERIODICITE_LABELS[value]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <fieldset className="space-y-2 rounded-xl border border-border p-3" disabled={saving}>
            <legend className="px-1 text-sm font-medium text-foreground">Qui planifie ?</legend>
            {Object.values(MODES).map((mode) => {
              const unavailable = mode === MODES.TECHNICIEN && !zonesEnabled;
              return (
                <label key={mode} className={`flex items-start gap-3 text-sm ${unavailable ? 'opacity-60' : ''}`}>
                  <input type="radio" name="campagne-mode" className="mt-0.5 h-4 w-4" checked={form.mode_planification === mode} onChange={() => set({ mode_planification: mode })} disabled={unavailable} />
                  <span>
                    <span className="font-medium text-foreground">{MODE_LABELS[mode]}</span>
                    <span className="block text-muted-foreground">
                      {mode === MODES.EXPLOITATION
                        ? "L'Exploitation valide une proposition de planning, puis suit l'exécution."
                        : unavailable ? 'Nécessite la fonctionnalité Zones techniciens.' : 'Chaque technicien planifie les interventions de sa zone ; l’Exploitation suit la planification et l’exécution.'}
                    </span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          <fieldset className="space-y-3 rounded-xl border border-border p-3" disabled={saving}>
            <legend className="px-1 text-sm font-medium text-foreground">Périmètre</legend>
            <div className="space-y-1.5">
              <Label htmlFor="campagne-regions">Régions</Label>
              <Combobox id="campagne-regions" multi modal options={regions.map((value) => ({ value, label: value }))} value={form.perimetre.regions || []}
                onSelect={(values) => setZones({ regions: multi(values) })} placeholder="Ajouter les agences d'une région" searchPlaceholder="Rechercher une région..." emptyText="Aucune région." />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="campagne-secteurs">Secteurs</Label>
              <Combobox id="campagne-secteurs" multi modal options={secteurs.map((value) => ({ value, label: value }))} value={form.perimetre.secteurs || []}
                onSelect={(values) => setZones({ secteurs: multi(values) })} placeholder="Ajouter les agences d'un secteur" searchPlaceholder="Rechercher un secteur..." emptyText="Aucun secteur." />
            </div>
            <AgencesPerimetrePicker options={agenceOptions} value={form.perimetre.agences || []} onChange={setAgences} disabled={saving} />
            <p className="text-xs text-muted-foreground">Choisir une région ou un secteur coche ses agences ; décochez ensuite celles qui ne sont pas concernées.</p>
            <p className="text-sm text-muted-foreground" data-apercu>
              {`${selected.length} agence(s), ${pdvCount} point(s) de vente Mobi · ${periods} période(s) · ${volume} intervention(s) à prévoir`}
            </p>
          </fieldset>

          {error && form.nom ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Annuler</Button>
          <Button type="button" onClick={() => onSave(form)} disabled={saving || Boolean(error)}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Enregistrer le brouillon
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CampagneFormDialog;
