import { useMemo, useState } from 'react';
import { AlertTriangle, CalendarCheck, Loader2, Plus, Wand2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import { useToast } from '@/components/ui/use-toast';
import { describeError } from '@/lib/errors';
import { appLocale } from '@/i18n/language';
import { CIBLE_LABELS, ligneError, proposePlanning, todayKey } from '@/features/campagnes/campagnesModel';

const CRENEAU_LABELS = { matin: 'Matin', apres_midi: 'Après-midi' };
export const formatDay = (value) => {
  const [y, m, d] = String(value || '').slice(0, 10).split('-').map(Number);
  return y ? new Date(y, m - 1, d).toLocaleDateString(appLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
};
const technicienLabel = (technicien) => [technicien?.prenom, technicien?.nom].filter(Boolean).join(' ') || technicien?.matricule || '';

/**
 * Proposition de planning des interventions de campagne à planifier, modifiable ligne à ligne
 * (date, créneau, technicien), puis validée en une fois (fonction campagne_planifier).
 * @param echeances      interventions « à planifier »
 * @param loadExisting   ({ from, to }) => { existing20xx, existingMobi } : planning déjà en place
 * @param onValidate     (lignes) => Promise : enregistre
 * @param techniciens    liste proposée pour changer de technicien (null = technicien fixé)
 * @param campagneFin    fin de la campagne : une période trop courte peut déborder jusque-là
 */
const PlanningProposalEditor = ({ echeances = [], loadExisting, onValidate, techniciens = null, canWrite = true, campagneFin = null }) => {
  const { toast } = useToast();
  const [lignes, setLignes] = useState(null);
  const [nonPlacees, setNonPlacees] = useState([]);
  const [busy, setBusy] = useState(false);
  const [defaultTech, setDefaultTech] = useState('');
  const [existing, setExisting] = useState({ existing20xx: [], existingMobi: [] });
  const byId = useMemo(() => new Map(echeances.map((e) => [e.id, e])), [echeances]);
  const today = todayKey();

  const propose = async () => {
    if (!echeances.length) return;
    setBusy(true);
    try {
      const from = echeances.reduce((min, e) => (e.periode_debut < min ? e.periode_debut : min), echeances[0].periode_debut);
      const to = echeances.reduce((max, e) => (e.periode_fin > max ? e.periode_fin : max), echeances[0].periode_fin);
      const end = campagneFin && campagneFin > to ? campagneFin : to;
      const loaded = await loadExisting({ from: from < today ? today : from, to: end });
      setExisting({ existing20xx: loaded?.existing20xx || [], existingMobi: loaded?.existingMobi || [] });
      const fallback = techniciens?.find((technicien) => String(technicien.id) === defaultTech);
      const result = proposePlanning(echeances, {
        ...loaded, today, campagneFin,
        technicienParDefaut: fallback ? { id: String(fallback.id), nom: technicienLabel(fallback) } : null,
      });
      setLignes(result.lignes);
      setNonPlacees(result.nonPlacees);
    } catch (error) {
      toast({ title: 'Proposition impossible', description: describeError(error, 'PlanningProposalEditor'), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const update = (index, patch) => setLignes((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const errors = (lignes || []).map((ligne) => ligneError(ligne, byId.get(ligne.echeance_id), today, campagneFin));
  const invalid = errors.filter(Boolean).length;

  // Retirer une ligne : l'intervention revient dans la liste des non placées.
  const removeLigne = (index) => {
    const ligne = lignes[index];
    setLignes((rows) => rows.filter((_, i) => i !== index));
    const echeance = byId.get(ligne.echeance_id);
    if (echeance) setNonPlacees((rows) => [...rows, { echeance, raison: 'Retirée de la proposition.' }]);
  };
  // Ajouter à la main des interventions non placées : dates réparties sur leur période comme la
  // proposition, en tenant compte du planning en place ET des lignes déjà proposées. Sans technicien,
  // les dates sont quand même étalées (technicien à choisir sur la ligne).
  const takenBy = (current) => ({
    existing20xx: [...existing.existing20xx, ...current.filter((ligne) => byId.get(ligne.echeance_id)?.cible === '20xx').map((ligne) => ({
      date_planification: ligne.date, creneau: ligne.creneau, technicien_id: ligne.technicien_id, agence_id: byId.get(ligne.echeance_id)?.agence_id, statut: 'planifiee',
    }))],
    existingMobi: [...existing.existingMobi, ...current.filter((ligne) => byId.get(ligne.echeance_id)?.cible !== '20xx').map((ligne) => ({
      date_prevue: ligne.date, creneau: ligne.creneau, technicien_id: ligne.technicien_id, point_vente_uid: byId.get(ligne.echeance_id)?.point_vente_uid, statut: 'planifiee',
    }))],
  });
  const addLignes = (toAdd) => {
    if (!toAdd.length) return;
    const current = lignes || [];
    const taken = takenBy(current);
    const fallback = techniciens?.find((technicien) => String(technicien.id) === defaultTech);
    const SANS = '__sans_technicien__';
    const result = proposePlanning(toAdd, {
      ...taken, today, campagneFin,
      technicienParDefaut: fallback ? { id: String(fallback.id), nom: technicienLabel(fallback) } : { id: SANS, nom: null },
    });
    const added = result.lignes.map((ligne) => (ligne.technicien_id === SANS ? { ...ligne, technicien_id: '', technicien_nom: null } : ligne));
    const placed = new Set(added.map((ligne) => ligne.echeance_id));
    setLignes([...current, ...added].sort((a, b) => String(a.date).localeCompare(String(b.date))));
    // Ce qui ne peut vraiment pas être placé (élément déjà planifié chaque jour) reste listé, avec la raison.
    const reasons = new Map(result.nonPlacees.map((item) => [item.echeance.id, item.raison]));
    setNonPlacees((rows) => rows
      .filter((row) => !placed.has(row.echeance.id))
      .map((row) => (reasons.has(row.echeance.id) ? { ...row, raison: reasons.get(row.echeance.id) } : row)));
  };
  const addLigne = (echeance) => addLignes([echeance]);
  // Changer de technicien : s'il a déjà une intervention ce jour-là, la ligne passe à son meilleur jour.
  const changeTechnicien = (index, value) => {
    const technicien = techniciens.find((row) => String(row.id) === value);
    const nom = technicienLabel(technicien);
    const ligne = lignes[index];
    const others = lignes.filter((_, i) => i !== index);
    const busyThatDay = loadByTechDay.get(`${value}|${ligne.date}`) || 0;
    const echeance = byId.get(ligne.echeance_id);
    if (!busyThatDay || !echeance) {
      update(index, { technicien_id: value, technicien_nom: nom });
      return;
    }
    const { lignes: placed } = proposePlanning([{ ...echeance, technicien_id: value, technicien_nom: nom }], { ...takenBy(others), today, campagneFin });
    update(index, placed[0] ? { ...placed[0], technicien_nom: nom } : { technicien_id: value, technicien_nom: nom });
  };
  const addAll = () => addLignes(nonPlacees.map(({ echeance }) => echeance));

  // Charge de chaque technicien par jour (planning en place + lignes proposées), pour signaler les doublons.
  const loadByTechDay = useMemo(() => {
    const counts = new Map();
    const add = (technicienId, day) => {
      if (!technicienId || !day) return;
      const key = `${technicienId}|${day}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    };
    existing.existing20xx.filter((row) => row.statut !== 'annulee').forEach((row) => add(String(row.technicien_id), String(row.date_planification).slice(0, 10)));
    existing.existingMobi.filter((row) => row.statut === 'planifiee').forEach((row) => add(String(row.technicien_id), String(row.date_prevue).slice(0, 10)));
    (lignes || []).forEach((ligne) => add(String(ligne.technicien_id), ligne.date));
    return counts;
  }, [existing, lignes]);

  const validate = async () => {
    if (!lignes?.length || invalid) return;
    setBusy(true);
    try {
      await onValidate(lignes);
      setLignes(null);
      setNonPlacees([]);
    } catch (error) {
      toast({ title: 'Planning non enregistré', description: describeError(error, 'PlanningProposalEditor'), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  if (!echeances.length) return <EmptyState compact plain title="Aucune intervention à planifier" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {`${echeances.length} intervention(s) à planifier. La proposition répartit une intervention par jour et par technicien, régulièrement sur toute la période (jours ouvrés, sans conflit avec le planning existant) ; si la période est trop courte, les interventions en trop sont réparties sur la suite de la campagne. Ajustez, ajoutez ou retirez des lignes avant de valider.`}
        </p>
        <div className="flex flex-wrap items-end gap-2">
          {techniciens ? (
            <div className="w-56">
              <label htmlFor="campagne-default-tech" className="mb-1 block text-xs text-muted-foreground">Technicien si la zone n'en a pas</label>
              <Select value={defaultTech || '__none__'} onValueChange={(value) => setDefaultTech(value === '__none__' ? '' : value)}>
                <SelectTrigger id="campagne-default-tech"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Aucun</SelectItem>
                  {techniciens.map((technicien) => <SelectItem key={technicien.id} value={String(technicien.id)}>{technicienLabel(technicien)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <Button type="button" variant="outline" onClick={propose} disabled={busy || !canWrite}>
            {busy && !lignes ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Wand2 className="mr-2 h-4 w-4" />} Proposer le planning
          </Button>
        </div>
      </div>

      {nonPlacees.length ? (
        <div className="rounded-xl border border-warning/30 bg-warning-muted p-3 text-sm text-warning-muted-foreground" data-non-placees>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4" /> {`${nonPlacees.length} intervention(s) hors proposition : ajoutez-les pour les planifier à la main`}</p>
            {canWrite && nonPlacees.length > 1 ? (
              <Button type="button" size="sm" variant="outline" onClick={addAll} disabled={busy}><Plus className="mr-1.5 h-4 w-4" /> Tout ajouter</Button>
            ) : null}
          </div>
          <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
            {nonPlacees.map(({ echeance, raison }) => (
              <li key={echeance.id} className="flex flex-wrap items-center justify-between gap-2" data-non-placee={echeance.code_point_vente || echeance.agence_nom}>
                <span>
                  <span className="font-medium" translate="no">{echeance.code_point_vente || echeance.agence_nom}</span>
                  <span>{` · ${formatDay(echeance.periode_debut)} → ${formatDay(echeance.periode_fin)} · `}</span>
                  <span>{raison}</span>
                </span>
                {canWrite ? (
                  <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => addLigne(echeance)} disabled={busy} aria-label={`Ajouter ${echeance.code_point_vente || echeance.agence_nom}`}>
                    <Plus className="mr-1 h-4 w-4" /> Ajouter
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {lignes ? (
        <>
          <Table className="responsive-cards" containerClassName="max-h-[480px]">
            <TableHeader>
              <TableRow>
                <TableHead>Cible</TableHead>
                <TableHead>Agence / point de vente</TableHead>
                <TableHead>Période</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Créneau</TableHead>
                <TableHead>Technicien</TableHead>
                <TableHead className="w-10"><span className="sr-only">Retirer</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lignes.map((ligne, index) => {
                const e = byId.get(ligne.echeance_id);
                const sameDay = loadByTechDay.get(`${ligne.technicien_id}|${ligne.date}`) || 0;
                return (
                  <TableRow key={ligne.echeance_id} data-proposition={e?.code_point_vente || e?.agence_nom}>
                    <TableCell data-label="Cible">{CIBLE_LABELS[e?.cible]}</TableCell>
                    <TableCell data-label="Agence / point de vente"><span translate="no">{e?.agence_nom}</span>{e?.code_point_vente ? <span className="block text-xs text-muted-foreground" translate="no">{e.code_point_vente}</span> : null}</TableCell>
                    <TableCell data-label="Période" className="text-xs text-muted-foreground">{`${formatDay(e?.periode_debut)} → ${formatDay(e?.periode_fin)}`}</TableCell>
                    <TableCell data-label="Date">
                      <Input type="date" aria-label="Date" className="w-40" min={e?.periode_debut > today ? e?.periode_debut : today} max={campagneFin && campagneFin > e?.periode_fin ? campagneFin : e?.periode_fin} value={ligne.date} onChange={(event) => update(index, { date: event.target.value })} disabled={busy} />
                      {errors[index] ? <span className="mt-1 block text-xs text-destructive">{errors[index]}</span> : null}
                      {!errors[index] && e && ligne.date > e.periode_fin ? <span className="mt-1 block text-xs text-info-muted-foreground" data-hors-periode>Après la période prévue (période trop courte)</span> : null}
                      {!errors[index] && sameDay > 1 ? <span className="mt-1 block text-xs text-warning-muted-foreground" data-surcharge>{`${sameDay} interventions ce jour pour ce technicien`}</span> : null}
                    </TableCell>
                    <TableCell data-label="Créneau">
                      <Select value={ligne.creneau} onValueChange={(creneau) => update(index, { creneau })} disabled={busy}>
                        <SelectTrigger aria-label="Créneau" className="w-36"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {Object.entries(CRENEAU_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell data-label="Technicien">
                      {techniciens ? (
                        <Select value={ligne.technicien_id ? String(ligne.technicien_id) : ''} onValueChange={(value) => changeTechnicien(index, value)} disabled={busy}>
                          <SelectTrigger aria-label="Technicien" className="w-44"><SelectValue placeholder="Choisir" /></SelectTrigger>
                          <SelectContent>
                            {techniciens.map((technicien) => <SelectItem key={technicien.id} value={String(technicien.id)}>{technicienLabel(technicien)}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      ) : <span translate="no">{ligne.technicien_nom}</span>}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => removeLigne(index)} disabled={busy}
                        aria-label={`Retirer ${e?.code_point_vente || e?.agence_nom || ''}`} title="Retirer de la proposition">
                        <X className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {invalid ? <StatusBadge tone="danger">{`${invalid} ligne(s) à corriger`}</StatusBadge> : null}
            <Button type="button" variant="outline" onClick={() => { setLignes(null); setNonPlacees([]); }} disabled={busy}>Abandonner</Button>
            <Button type="button" onClick={validate} disabled={busy || !lignes.length || Boolean(invalid) || !canWrite}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CalendarCheck className="mr-2 h-4 w-4" />}
              {`Valider le planning (${lignes.length})`}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
};

export default PlanningProposalEditor;
