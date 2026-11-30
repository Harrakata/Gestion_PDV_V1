import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardList, Hammer, Loader2, Pencil, PlusCircle, Power, Stethoscope, Wrench } from 'lucide-react';
import { motion } from 'framer-motion';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import { Combobox } from '@/components/ui/Combobox';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { useToast } from '@/components/ui/use-toast';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import { usePageState } from '@/hooks/usePageState';
import { supabase } from '@/lib/supabaseClient';
import { describeError } from '@/lib/errors';
import { rowEntrance } from '@/lib/rowEntrance';
import { logAudit, AUDIT_ACTIONS, AUDIT_ENTITIES } from '@/lib/auditLog';
import { appLocale } from '@/i18n/language';
import {
  CODE_TYPES, CODE_TYPE_LABELS, INTERVENTION_TYPE_LABELS, REPARATION_RESULTATS, REPARATION_RESULTAT_LABELS,
  activeCodes, codeError, defectiveStock, reparationError,
} from '@/features/mobi/mobiMaintenanceModel';
import { createMobiMaintenanceRepository, isMobiMaintenanceNotInstalledError } from '@/features/mobi/mobiMaintenanceRepository';

const formatDate = (value, withTime = false) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '—';
  return withTime
    ? date.toLocaleString(appLocale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString(appLocale());
};

const EMPTY_CODE = { id: null, type: CODE_TYPES.PANNE, code: '', libelle: '', description: '', actif: true };
const EMPTY_REPAIR = { terminal: '', diagnosticCode: '', diagnosticNote: '', actions: [], resultat: REPARATION_RESULTATS.REPARE };

// ── Code panne ───────────────────────────────────────────────────────────────
const CodesSection = ({ codes, canWrite, onEdit, onToggle, busyId }) => (
  <div className="space-y-6">
    {Object.values(CODE_TYPES).map((type) => {
      const rows = codes.filter((code) => code.type === type);
      return (
        <Card key={type}>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-3">
            <div>
              <CardTitle>{type === CODE_TYPES.PANNE ? 'Codes panne' : 'Actions de réparation'}</CardTitle>
              <CardDescription>
                {type === CODE_TYPES.PANNE
                  ? "Pannes constatées par le technicien (intervention curative) et au diagnostic de l'atelier."
                  : "Actions proposées à l'atelier pour réparer un terminal (redémarrer, remplacer la batterie…)."}
              </CardDescription>
            </div>
            <Button type="button" onClick={() => onEdit({ ...EMPTY_CODE, type })} disabled={!canWrite}>
              <PlusCircle className="mr-2 h-4 w-4" /> {type === CODE_TYPES.PANNE ? 'Nouveau code panne' : 'Nouvelle action'}
            </Button>
          </CardHeader>
          <CardContent>
            {rows.length === 0 ? <EmptyState compact plain title="Aucun code" /> : (
              <Table className="responsive-cards">
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Libellé</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>État</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((code) => (
                    <TableRow key={code.id} data-code={code.code}>
                      <TableCell data-label="Code" className="font-medium" translate="no">{code.code}</TableCell>
                      <TableCell data-label="Libellé">{code.libelle}</TableCell>
                      <TableCell data-label="Description" className="text-muted-foreground">{code.description || '—'}</TableCell>
                      <TableCell data-label="État">{code.actif ? <StatusBadge tone="success">Actif</StatusBadge> : <StatusBadge tone="neutral">Désactivé</StatusBadge>}</TableCell>
                      <TableCell data-label="" className="text-right">
                        <div className="inline-flex gap-1">
                          <Button type="button" size="icon" variant="ghost" aria-label={`Modifier ${code.code}`} onClick={() => onEdit(code)} disabled={!canWrite}><Pencil className="h-4 w-4" /></Button>
                          <Button type="button" size="icon" variant="ghost" aria-label={code.actif ? `Désactiver ${code.code}` : `Réactiver ${code.code}`} onClick={() => onToggle(code)} disabled={!canWrite || busyId === code.id}>
                            {busyId === code.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      );
    })}
  </div>
);

const CodeDialog = ({ draft, onClose, onSave, saving, codes }) => {
  const [form, setForm] = useState(draft || EMPTY_CODE);
  useEffect(() => { setForm(draft || EMPTY_CODE); }, [draft]);
  const error = codeError(form, codes);
  return (
    <Dialog open={Boolean(draft)} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{form.id ? 'Modifier' : 'Ajouter'} : {CODE_TYPE_LABELS[form.type]}</DialogTitle>
          <DialogDescription>Le code reste visible dans l'historique même s'il est désactivé.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="mobi-code-code">Code</Label>
            <Input id="mobi-code-code" value={form.code} onChange={(event) => setForm((f) => ({ ...f, code: event.target.value }))} disabled={saving} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mobi-code-libelle">Libellé</Label>
            <Input id="mobi-code-libelle" value={form.libelle} onChange={(event) => setForm((f) => ({ ...f, libelle: event.target.value }))} disabled={saving} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mobi-code-description">Description</Label>
            <Textarea id="mobi-code-description" rows={2} value={form.description || ''} onChange={(event) => setForm((f) => ({ ...f, description: event.target.value }))} disabled={saving} />
          </div>
          {error && (form.code || form.libelle) ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Annuler</Button>
          <Button type="button" onClick={() => onSave(form)} disabled={saving || Boolean(error)}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// ── Stock défectueux ─────────────────────────────────────────────────────────
const StockSection = ({ stock, canWrite, onRepair }) => (
  <div className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-2">
      <KpiStatCard icon={Wrench} label="Terminaux défectueux" value={stock.length} helper="Retirés du terrain par un remplacement, à réparer." tone="red" />
      <KpiStatCard icon={ClipboardList} label="Sans intervention d'origine" value={stock.filter((row) => !row.origine).length} helper="Déclarés défectueux hors remplacement." tone="amber" />
    </div>
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Stock défectueux</CardTitle>
        <CardDescription>Terminaux remplacés sur un point de vente : d'où ils viennent et pourquoi.</CardDescription>
      </CardHeader>
      <CardContent>
        {stock.length === 0 ? <EmptyState compact plain icon={CheckCircle2} title="Aucun terminal défectueux" /> : (
          <Table className="responsive-cards">
            <TableHeader>
              <TableRow>
                <TableHead>Terminal</TableHead>
                <TableHead>Retiré le</TableHead>
                <TableHead>Point de vente</TableHead>
                <TableHead>Panne</TableHead>
                <TableHead>Technicien</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stock.map(({ terminal, origine }, index) => (
                <motion.tr key={terminal.id || terminal.reference} {...rowEntrance(index, { y: 8 })} className="border-b border-border" data-terminal={terminal.reference}>
                  <TableCell data-label="Terminal"><span className="font-medium" translate="no">{terminal.reference}</span><br /><span className="text-xs text-muted-foreground">{terminal.modele}</span></TableCell>
                  <TableCell data-label="Retiré le">{formatDate(origine?.date_intervention, true)}</TableCell>
                  <TableCell data-label="Point de vente">{origine ? <><span translate="no">{origine.code_point_vente}</span> · <span translate="no">{origine.agence_nom}</span></> : '—'}</TableCell>
                  <TableCell data-label="Panne">{origine?.panne_libelle || (origine ? INTERVENTION_TYPE_LABELS[origine.type] : '—')}</TableCell>
                  <TableCell data-label="Technicien"><span translate="no">{origine?.technicien_nom || '—'}</span></TableCell>
                  <TableCell data-label="" className="text-right">
                    <Button type="button" size="sm" variant="outline" onClick={() => onRepair(terminal.reference, origine?.code_panne)} disabled={!canWrite}>
                      <Hammer className="mr-1.5 h-4 w-4" /> Réparer
                    </Button>
                  </TableCell>
                </motion.tr>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  </div>
);

// ── Réparer ──────────────────────────────────────────────────────────────────
const RepairSection = ({ stock, codes, reparations, draft, setDraft, canWrite, saving, onSubmit }) => {
  const pannes = activeCodes(codes, CODE_TYPES.PANNE);
  const actions = activeCodes(codes, CODE_TYPES.REPARATION);
  const error = reparationError(draft);
  const toggleAction = (code) => setDraft((current) => ({
    ...current,
    actions: current.actions.includes(code) ? current.actions.filter((value) => value !== code) : [...current.actions, code],
  }));
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2"><Hammer className="h-5 w-5 text-primary" /> Réparer un terminal</CardTitle>
          <CardDescription>Diagnostic, actions réalisées, puis résultat : remis en stock disponible ou hors service.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="mobi-repair-terminal">Terminal défectueux</Label>
            <Combobox
              id="mobi-repair-terminal"
              options={stock.map(({ terminal, origine }) => ({ value: terminal.reference, label: `${terminal.reference}${origine ? ` · ${origine.code_point_vente}` : ''}` }))}
              value={draft.terminal}
              onSelect={(value) => {
                const origine = stock.find((row) => row.terminal.reference === value)?.origine;
                setDraft((current) => ({ ...current, terminal: value, diagnosticCode: current.diagnosticCode || origine?.code_panne || '' }));
              }}
              placeholder={stock.length ? 'Choisir un terminal' : 'Aucun terminal défectueux'}
              searchPlaceholder="Référence..."
              emptyText="Aucun terminal défectueux."
              disabled={saving || !canWrite || !stock.length}
            />
          </div>

          <fieldset className="space-y-3 rounded-xl border border-border p-3" disabled={saving || !canWrite}>
            <legend className="flex items-center gap-2 px-1 text-sm font-medium text-foreground"><Stethoscope className="h-4 w-4 text-primary" /> 1. Diagnostic</legend>
            <div className="space-y-1.5">
              <Label htmlFor="mobi-repair-diagnostic">Panne constatée</Label>
              <Combobox
                id="mobi-repair-diagnostic"
                options={pannes.map((code) => ({ value: code.code, label: `${code.code} · ${code.libelle}` }))}
                value={draft.diagnosticCode}
                onSelect={(value) => setDraft((current) => ({ ...current, diagnosticCode: value }))}
                placeholder="Choisir la panne constatée"
                searchPlaceholder="Rechercher un code..."
                emptyText="Aucun code panne."
                disabled={saving || !canWrite}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mobi-repair-note">Observations</Label>
              <Textarea id="mobi-repair-note" rows={2} value={draft.diagnosticNote} onChange={(event) => setDraft((current) => ({ ...current, diagnosticNote: event.target.value }))} />
            </div>
          </fieldset>

          <fieldset className="space-y-2 rounded-xl border border-border p-3" disabled={saving || !canWrite}>
            <legend className="flex items-center gap-2 px-1 text-sm font-medium text-foreground"><Wrench className="h-4 w-4 text-primary" /> 2. Actions réalisées</legend>
            {actions.length === 0 ? <p className="text-sm text-muted-foreground">Aucune action de réparation : ajoutez-en dans Code panne.</p> : actions.map((action) => (
              <label key={action.id} className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-input" checked={draft.actions.includes(action.code)} onChange={() => toggleAction(action.code)} />
                <span><span className="font-medium text-foreground">{action.libelle}</span>{action.description ? <span className="block text-muted-foreground">{action.description}</span> : null}</span>
              </label>
            ))}
          </fieldset>

          <fieldset className="space-y-2 rounded-xl border border-border p-3" disabled={saving || !canWrite}>
            <legend className="flex items-center gap-2 px-1 text-sm font-medium text-foreground"><CheckCircle2 className="h-4 w-4 text-primary" /> 3. Résultat</legend>
            <div role="radiogroup" aria-label="Résultat" className="grid gap-2 sm:grid-cols-2">
              {Object.values(REPARATION_RESULTATS).map((value) => (
                <Button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={draft.resultat === value}
                  variant={draft.resultat === value ? (value === REPARATION_RESULTATS.HORS_SERVICE ? 'destructive' : 'default') : 'outline'}
                  onClick={() => setDraft((current) => ({ ...current, resultat: value }))}
                >
                  {REPARATION_RESULTAT_LABELS[value]}
                </Button>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-end gap-3">
            {error && draft.terminal ? <p className="text-sm text-muted-foreground">{error}</p> : null}
            <Button type="button" onClick={onSubmit} disabled={saving || !canWrite || Boolean(error)}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />} Enregistrer la réparation
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Historique des réparations</CardTitle>
        </CardHeader>
        <CardContent>
          {reparations.length === 0 ? <EmptyState compact plain title="Aucune réparation enregistrée" /> : (
            <Table className="responsive-cards">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Terminal</TableHead>
                  <TableHead>Diagnostic</TableHead>
                  <TableHead>Actions</TableHead>
                  <TableHead>Résultat</TableHead>
                  <TableHead>Par</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reparations.map((row, index) => (
                  <motion.tr key={row.id} {...rowEntrance(index, { y: 8 })} className="border-b border-border">
                    <TableCell data-label="Date">{formatDate(row.created_at, true)}</TableCell>
                    <TableCell data-label="Terminal" className="font-medium" translate="no">{row.terminal_reference}</TableCell>
                    <TableCell data-label="Diagnostic">{row.diagnostic_libelle || '—'}{row.diagnostic_note ? <span className="block text-xs text-muted-foreground">{row.diagnostic_note}</span> : null}</TableCell>
                    <TableCell data-label="Actions">{(row.actions || []).map((action) => action.libelle).join(', ') || '—'}</TableCell>
                    <TableCell data-label="Résultat">{row.resultat === REPARATION_RESULTATS.REPARE ? <StatusBadge tone="success">Réparé</StatusBadge> : <StatusBadge tone="neutral">Hors service</StatusBadge>}</TableCell>
                    <TableCell data-label="Par"><span translate="no">{row.acteur_nom || '—'}</span></TableCell>
                  </motion.tr>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

/**
 * Terminaux MOBI → Atelier : codes panne et actions de réparation, stock défectueux, réparation.
 * @param {object}   visible    { codes, stock, reparer } : sous-onglets autorisés
 * @param {object}   actor      { id, nom } : auteur des écritures (journal d'audit)
 * @param {Function} onChanged  appelé après une réparation (le parc change)
 */
const AtelierMobi = ({ canWrite = false, actor, visible = { codes: true, stock: true, reparer: true }, onChanged }) => {
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const repository = useMemo(() => createMobiMaintenanceRepository(supabase), []);
  const [data, setData] = useState({ codes: [], terminals: [], interventions: [], reparations: [] });
  const [loading, setLoading] = useState(true);
  const [notInstalled, setNotInstalled] = useState(false);
  const [codeDraft, setCodeDraft] = useState(null);
  const [savingCode, setSavingCode] = useState(false);
  const [busyCodeId, setBusyCodeId] = useState(null);
  const [repair, setRepair] = useState(EMPTY_REPAIR);
  const [savingRepair, setSavingRepair] = useState(false);
  const tabs = [
    visible.reparer && { value: 'reparer', label: 'Réparer' },
    visible.codes && { value: 'codes', label: 'Code panne' },
    visible.stock && { value: 'stock', label: 'Stock défectueux' },
  ].filter(Boolean);
  const [tab, setTab] = usePageState('points-vente-mobi', 'atelierTab', tabs[0]?.value || 'codes');
  const currentTab = tabs.some((item) => item.value === tab) ? tab : tabs[0]?.value;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [codes, terminals, interventions, reparations] = await Promise.all([
        repository.listCodes(),
        repository.listTerminals(),
        repository.listInterventions({ remplacementsOnly: true, limit: 500 }),
        repository.listReparations({ limit: 100 }),
      ]);
      setData({ codes: codes || [], terminals: terminals || [], interventions: interventions || [], reparations: reparations || [] });
      setNotInstalled(false);
    } catch (error) {
      if (isMobiMaintenanceNotInstalledError(error)) setNotInstalled(true);
      else toast({ title: 'Chargement impossible', description: describeError(error, 'AtelierMobi'), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [repository, toast]);

  useEffect(() => { load(); }, [load]);

  const stock = useMemo(() => defectiveStock(data.terminals, data.interventions), [data.terminals, data.interventions]);

  const audit = (action, entityLabel, details) => logAudit({
    space: 'espace-exploitation', actorId: actor?.id, actorName: actor?.nom, actorRole: 'exploitation',
    action, entity: AUDIT_ENTITIES.TERMINAL, entityLabel, details,
  });

  const saveCode = async (form) => {
    if (!canWrite) return;
    setSavingCode(true);
    try {
      await repository.saveCode(form);
      audit(form.id ? AUDIT_ACTIONS.UPDATE : AUDIT_ACTIONS.CREATE, `${CODE_TYPE_LABELS[form.type]} ${form.code}`, { libelle: form.libelle });
      toast({ title: 'Code enregistré', description: `${form.code} · ${form.libelle}` });
      setCodeDraft(null);
      load();
    } catch (error) {
      toast({ title: 'Échec', description: describeError(error, 'AtelierMobi'), variant: 'destructive' });
    } finally {
      setSavingCode(false);
    }
  };

  const toggleCode = async (code) => {
    if (!canWrite) return;
    setBusyCodeId(code.id);
    try {
      await repository.setCodeActif(code.id, !code.actif);
      audit(AUDIT_ACTIONS.UPDATE, `${CODE_TYPE_LABELS[code.type]} ${code.code}`, { actif: !code.actif });
      load();
    } catch (error) {
      toast({ title: 'Échec', description: describeError(error, 'AtelierMobi'), variant: 'destructive' });
    } finally {
      setBusyCodeId(null);
    }
  };

  const submitRepair = async () => {
    if (!canWrite || reparationError(repair)) return;
    if (repair.resultat === REPARATION_RESULTATS.HORS_SERVICE) {
      const ok = await confirm({
        title: 'Mettre ce terminal hors service ?',
        description: `${repair.terminal} sera désactivé et ne pourra plus être affecté.`,
        confirmLabel: 'Hors service',
        destructive: true,
      });
      if (!ok) return;
    }
    setSavingRepair(true);
    try {
      await repository.enregistrerReparation({
        terminal_reference: repair.terminal,
        diagnostic_code: repair.diagnosticCode || null,
        diagnostic_note: repair.diagnosticNote || null,
        actions: repair.actions,
        resultat: repair.resultat,
        acteur_nom: actor?.nom || null,
      });
      audit(AUDIT_ACTIONS.UPDATE, `Terminal Mobi ${repair.terminal}`, { reparation: repair.resultat, actions: repair.actions });
      toast({
        title: 'Réparation enregistrée',
        description: repair.resultat === REPARATION_RESULTATS.REPARE ? `${repair.terminal} est de retour au stock disponible.` : `${repair.terminal} est hors service.`,
        className: 'bg-success text-success-foreground',
      });
      setRepair(EMPTY_REPAIR);
      load();
      onChanged?.();
    } catch (error) {
      toast({ title: 'Échec', description: describeError(error, 'AtelierMobi'), variant: 'destructive' });
    } finally {
      setSavingRepair(false);
    }
  };

  if (notInstalled) {
    return <Card><CardContent className="p-6"><EmptyState compact title="Atelier MOBI non installé" description="Appliquez la migration 202612011200_mobi_maintenance.sql." /></CardContent></Card>;
  }
  if (loading && !data.codes.length) {
    return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  }
  if (!tabs.length) {
    return <Card><CardContent className="p-6"><EmptyState compact title="Aucun sous-onglet Atelier n’est disponible pour votre profil." /></CardContent></Card>;
  }

  return (
    <>
      <Tabs value={currentTab} onValueChange={setTab} className="space-y-4">
        <TabsList className="grid w-full" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((item) => <TabsTrigger key={item.value} value={item.value}>{item.label}</TabsTrigger>)}
        </TabsList>
        {visible.codes && (
          <TabsContent value="codes">
            <CodesSection codes={data.codes} canWrite={canWrite} onEdit={setCodeDraft} onToggle={toggleCode} busyId={busyCodeId} />
          </TabsContent>
        )}
        {visible.stock && (
          <TabsContent value="stock">
            <StockSection
              stock={stock}
              canWrite={canWrite && visible.reparer}
              onRepair={(terminal, codePanne) => {
                setRepair({ ...EMPTY_REPAIR, terminal, diagnosticCode: codePanne || '' });
                setTab('reparer');
              }}
            />
          </TabsContent>
        )}
        {visible.reparer && (
          <TabsContent value="reparer">
            <RepairSection
              stock={stock}
              codes={data.codes}
              reparations={data.reparations}
              draft={repair}
              setDraft={setRepair}
              canWrite={canWrite}
              saving={savingRepair}
              onSubmit={submitRepair}
            />
          </TabsContent>
        )}
      </Tabs>
      <CodeDialog draft={codeDraft} onClose={() => setCodeDraft(null)} onSave={saveCode} saving={savingCode} codes={data.codes} />
    </>
  );
};

export default AtelierMobi;
