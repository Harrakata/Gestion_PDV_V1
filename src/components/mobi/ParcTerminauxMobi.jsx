import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { describeError } from '@/lib/errors';
import { useOutletContext } from 'react-router-dom';
import { usePageState } from '@/hooks/usePageState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableCaption } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger, DialogClose } from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PlusCircle, Edit, Trash2, Search, FileUp, FileDown, Smartphone, Hash, ScanLine, CalendarDays, Power, Link2, PackageCheck, Wrench } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import StatusBadge from '@/components/ui/status-badge';
import { supabase } from '@/lib/supabaseClient';
import { EXPLOITATION_ACCESS_LEVELS } from '@/lib/exploitationProfiles';
import { isSupabaseAuthError } from '@/lib/guichetiereSpace';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { logAudit, AUDIT_ACTIONS, AUDIT_ENTITIES, buildImportAuditSummary } from '@/lib/auditLog';
import { assertCsvHeaders, downloadCsv, readCsvFile } from '@/lib/csv';
import { guardWriteAccess, resetFileInput } from '@/lib/permissionGuards';
import { fetchAllMobiTerminals } from '@/lib/terminauxMobi';
import { appLocale } from '@/i18n/language';
import { ASSIGNMENT_FILTERS, buildMobiAssignments, terminalAssignmentState } from '@/lib/mobiParc';

const DEFAULT_FORM_DATA = {
  reference: '',
  modele: '',
  imei1: '',
  imei2: '',
  dateMiseEnService: '',
  statut: 'Actif',
};

const STATUS_OPTIONS = ['Actif', 'Inactif'];

const formatServiceDate = (value) => {
  if (!value) return 'N/A';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleDateString(appLocale());
};

/**
 * Terminaux MOBI → Parc Terminaux MOBI : le parc des terminaux, avec leur état d'affectation
 * (assigné à un point de vente actif, ou disponible), comme le stock des terminaux 20XX assemblés.
 * @param {Array}    points     versions des points de vente Mobi (la page parente les charge)
 * @param {Function} onChanged  appelé après un ajout, une modification, un import ou une suppression
 */
const ParcTerminauxMobi = ({ points = [], onChanged }) => {
  const { toast } = useToast();
  const outletContext = useOutletContext() || {};
  const exploitationUser = outletContext.exploitationUser;
  const auditActor = exploitationUser?.email || [exploitationUser?.prenom, exploitationUser?.nom].filter(Boolean).join(' ') || 'Exploitation';
  const auditActorRole = outletContext.isExploitationAdmin ? 'Administrateur' : 'Exploitation';
  const auditActorId = exploitationUser?.id || exploitationUser?.email || null;
  const canWriteCurrentPage = outletContext.canWriteCurrentPage ?? true;
  const currentAccessLevel = outletContext.currentAccessLevel || EXPLOITATION_ACCESS_LEVELS.WRITE;
  const [terminauxMobi, setTerminauxMobi] = useState([]);
  const [searchTerm, setSearchTerm] = usePageState('parc-terminaux-mobi', 'searchTerm', '');
  const [currentPage, setCurrentPage] = useState(1);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [currentTerminalMobi, setCurrentTerminalMobi] = useState(null);
  const [formData, setFormData] = useState(DEFAULT_FORM_DATA);
  const [isLoading, setIsLoading] = useState(false);
  const [assignmentFilter, setAssignmentFilter] = usePageState('parc-terminaux-mobi', 'assignment', ASSIGNMENT_FILTERS.ALL);
  // Point de vente actif de chaque terminal (par référence).
  const assignments = useMemo(() => buildMobiAssignments(points), [points]);
  const stateOf = useCallback((terminal) => terminalAssignmentState(terminal, assignments), [assignments]);

  const loadData = useCallback(async () => {
    setIsLoading(true);

    // « * » : l'état technique (atelier) n'existe qu'après la migration de maintenance MOBI.
    const { data, error } = await fetchAllMobiTerminals(supabase, '*');

    if (error) {
      if (!isSupabaseAuthError(error)) {
        toast({ title: 'Erreur chargement terminaux mobi', description: describeError(error, 'ParcTerminauxMobi'), variant: 'destructive' });
      }
    } else {
      setTerminauxMobi(data || []);
    }

    setIsLoading(false);
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const resetFormData = useCallback(() => {
    setFormData(DEFAULT_FORM_DATA);
  }, []);

  const handleInputChange = (event) => {
    const { name, value } = event.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSelectChange = (value) => {
    setFormData((prev) => ({ ...prev, statut: value }));
  };

  const openDialog = (terminal = null) => {
    setCurrentTerminalMobi(terminal);

    if (terminal) {
      setFormData({
        reference: terminal.reference || '',
        modele: terminal.modele || '',
        imei1: terminal.imei1 || '',
        imei2: terminal.imei2 || '',
        dateMiseEnService: terminal.dateMiseEnService || '',
        statut: terminal.statut || 'Actif',
      });
    } else {
      resetFormData();
    }

    setIsDialogOpen(true);
  };

  const handleSubmit = async () => {
    if (!canWriteCurrentPage) {
      toast({ title: 'Accès insuffisant', description: 'Votre profil est en lecture seule sur cet onglet.', variant: 'destructive' });
      return;
    }

    if (!formData.reference || !formData.modele || !formData.imei1 || !formData.dateMiseEnService) {
      toast({
        title: 'Erreur',
        description: 'Veuillez remplir les champs obligatoires : Référence, Modèle, IMEI 1 et Date mise en service.',
        variant: 'destructive',
      });
      return;
    }

    setIsLoading(true);
    const dataToSave = {
      reference: formData.reference.trim(),
      modele: formData.modele.trim(),
      imei1: formData.imei1.trim(),
      imei2: formData.imei2.trim() || null,
      dateMiseEnService: formData.dateMiseEnService,
      statut: formData.statut || 'Actif',
    };

    let error;

    if (currentTerminalMobi) {
      const { error: updateError } = await supabase
        .from('terminaux_mobi')
        .update(dataToSave)
        .eq('id', currentTerminalMobi.id);
      error = updateError;
    } else {
      const { error: insertError } = await supabase
        .from('terminaux_mobi')
        .insert(dataToSave);
      error = insertError;
    }

    if (error) {
      toast({ title: "Erreur d'enregistrement", description: describeError(error, 'ParcTerminauxMobi'), variant: 'destructive' });
    } else {
      toast({
        title: 'Succès',
        description: `Terminal Mobi ${currentTerminalMobi ? 'modifié' : 'ajouté'} avec succès.`,
        className: 'bg-success text-success-foreground',
      });
      setIsDialogOpen(false);
      setCurrentTerminalMobi(null);
      resetFormData();
      loadData();
      onChanged?.();
    }

    setIsLoading(false);
  };

  const handleDelete = async (id) => {
    if (!canWriteCurrentPage) {
      toast({ title: 'Accès insuffisant', description: 'Votre profil est en lecture seule sur cet onglet.', variant: 'destructive' });
      return;
    }
    const terminal = terminauxMobi.find((row) => row.id === id);
    const assigned = terminal ? stateOf(terminal).point : null;
    if (assigned) {
      toast({ title: 'Terminal assigné', description: `Ce terminal équipe le point de vente ${assigned.codePointVente}. Remplacez-le ou clôturez le point de vente avant de le supprimer.`, variant: 'destructive' });
      return;
    }

    setIsLoading(true);
    const { error } = await supabase.from('terminaux_mobi').delete().eq('id', id);

    if (error) {
      toast({ title: 'Erreur de suppression', description: describeError(error, 'ParcTerminauxMobi'), variant: 'destructive' });
    } else {
      toast({ title: 'Succès', description: 'Terminal Mobi supprimé.', className: 'bg-destructive text-destructive-foreground' });
      loadData();
      onChanged?.();
    }

    setIsLoading(false);
  };

  const filteredTerminaux = terminauxMobi.filter((terminal) => {
    const state = stateOf(terminal);
    if (assignmentFilter !== ASSIGNMENT_FILTERS.ALL && state.key !== assignmentFilter) return false;
    return [
      terminal.reference,
      terminal.modele,
      terminal.imei1,
      terminal.imei2,
      terminal.dateMiseEnService,
      terminal.statut,
      state.point?.codePointVente,
      state.point?.agenceNom,
    ].some((value) => String(value ?? '').toLowerCase().includes(searchTerm.toLowerCase()));
  });
  const pageSize = 50;
  const pageCount = Math.max(1, Math.ceil(filteredTerminaux.length / pageSize));
  const page = Math.min(currentPage, pageCount);
  const displayedTerminaux = filteredTerminaux.slice((page - 1) * pageSize, page * pageSize);

  const counts = useMemo(() => {
    const result = { assigne: 0, disponible: 0, defectueux: 0, hors_service: 0, inactif: 0 };
    terminauxMobi.forEach((terminal) => { result[stateOf(terminal).key] += 1; });
    return result;
  }, [terminauxMobi, stateOf]);

  const CSV_COLUMNS = ['reference', 'modele', 'imei1', 'imei2', 'dateMiseEnService', 'statut'];

  const handleExport = () => {
    if (!downloadCsv(terminauxMobi, CSV_COLUMNS, 'pmu_terminaux_mobi.csv')) {
      toast({ title: 'Exportation échouée', description: 'Aucune donnée à exporter.', variant: 'destructive' });
      return;
    }

    toast({
      title: 'Exportation réussie',
      description: 'Les données des Terminaux Mobi ont été exportées au format CSV.',
      className: 'bg-success text-success-foreground',
    });
  };

  const handleImport = async (event) => {
    if (!guardWriteAccess(canWriteCurrentPage, toast, event)) return;

    const file = event.target.files[0];

    if (file) {
      setIsLoading(true);

      try {
          const { headers, records } = await readCsvFile(file);
          const requiredHeaders = ['reference', 'modele', 'imei1', 'dateMiseEnService'];
          assertCsvHeaders(headers, requiredHeaders);

          const dataToUpsert = records
            .map((item) => {
              const rawDate = item.dateMiseEnService || '';
              let isoDate = null;
              if (rawDate) {
                const ddmmyyyy = rawDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
                if (ddmmyyyy) {
                  isoDate = `${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}`;
                } else {
                  isoDate = rawDate;
                }
              }

              return {
                reference: item.reference,
                modele: item.modele,
                imei1: item.imei1,
                imei2: item.imei2 || null,
                dateMiseEnService: isoDate,
                statut: item.statut || 'Actif',
              };
            })
            .filter((item) => item.reference && item.modele && item.imei1 && item.dateMiseEnService);

          // Dédupliquer par imei1 (garder la dernière occurrence)
          const seen = new Map();
          for (const item of dataToUpsert) {
            seen.set(item.imei1, item);
          }
          const deduped = Array.from(seen.values());

          if (deduped.length > 0) {
            const CHUNK_SIZE = 500;
            for (let i = 0; i < deduped.length; i += CHUNK_SIZE) {
              const chunk = deduped.slice(i, i + CHUNK_SIZE);
              const { error } = await supabase.from('terminaux_mobi').upsert(chunk, { onConflict: 'reference', ignoreDuplicates: false });
              if (error) {
                if (error.code === '23505') {
                  throw new Error('Certains IMEI1 ou références existent déjà pour d\'autres terminaux. Vérifiez les doublons dans votre fichier.');
                }
                throw error;
              }
            }

            toast({
              title: 'Importation réussie',
              description: `${deduped.length} terminaux mobi importés/mis à jour.`,
              className: 'bg-success text-success-foreground',
            });
            const importSummary = buildImportAuditSummary({
              fileName: file.name,
              count: deduped.length,
              itemNames: deduped.map((item) => item.reference),
            });
            logAudit({
              space: 'espace-exploitation',
              actorId: auditActorId,
              actorName: auditActor,
              actorRole: auditActorRole,
              action: AUDIT_ACTIONS.IMPORT,
              entity: AUDIT_ENTITIES.TERMINAL,
              entityLabel: importSummary.entityLabel,
              details: importSummary.details,
            });
            loadData();
            onChanged?.();
          } else {
            toast({
              title: "Erreur d'importation",
              description: 'Aucune donnée valide trouvée dans le fichier CSV ou format incorrect.',
              variant: 'destructive',
            });
          }
        } catch (error) {
          toast({
            title: "Erreur d'importation",
            description: `Impossible de lire le fichier CSV: ${error.message}`,
            variant: 'destructive',
          });
        } finally {
          setIsLoading(false);
        }
    }

    resetFileInput(event);
  };

  const addButtonClassName = canWriteCurrentPage
    ? 'bg-primary text-primary-foreground hover:bg-primary/90'
    : 'bg-muted text-muted-foreground hover:bg-muted hover:text-muted-foreground cursor-not-allowed';

  const editButtonClassName = canWriteCurrentPage
    ? 'text-info hover:text-info-muted-foreground hover:bg-info-muted'
    : 'text-muted-foreground cursor-not-allowed';

  const deleteButtonClassName = canWriteCurrentPage
    ? 'text-destructive hover:text-destructive hover:bg-destructive/10'
    : 'text-muted-foreground cursor-not-allowed';

  return (
    <div className="space-y-6">
      <Card variant="accent">
        <CardHeader>
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <CardTitle className="flex items-center gap-2"><PackageCheck className="h-5 w-5 text-primary" /> Parc Terminaux MOBI</CardTitle>
              <CardDescription>Suivez chaque terminal mobi : assigné à un point de vente ou disponible pour une affectation.</CardDescription>
            </div>
            <Dialog
              open={isDialogOpen}
              onOpenChange={(isOpen) => {
                setIsDialogOpen(isOpen);
                if (!isOpen) resetFormData();
              }}
            >
              <DialogTrigger asChild>
                <Button
                  onClick={() => openDialog()}
                  className={addButtonClassName}
                  disabled={isLoading || !canWriteCurrentPage}
                >
                  <PlusCircle className="mr-2 h-5 w-5" /> Ajouter un Terminal Mobi
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-xl">
                <DialogHeader>
                  <DialogTitle className="text-2xl text-primary">
                    {currentTerminalMobi ? 'Modifier' : 'Ajouter'} un Terminal Mobi
                  </DialogTitle>
                </DialogHeader>

                <div className="grid gap-4 py-4">
                  {[
                    { id: 'reference', label: 'Référence', icon: <Hash className="h-4 w-4" />, required: true },
                    { id: 'modele', label: 'Modèle', icon: <Smartphone className="h-4 w-4" />, required: true },
                    { id: 'imei1', label: 'IMEI 1', icon: <ScanLine className="h-4 w-4" />, required: true },
                    { id: 'imei2', label: 'IMEI 2', icon: <ScanLine className="h-4 w-4" /> },
                    { id: 'dateMiseEnService', label: 'Date mise en service', type: 'date', icon: <CalendarDays className="h-4 w-4" />, required: true },
                  ].map((field) => (
                    <div className="grid grid-cols-4 items-center gap-4" key={field.id}>
                      <Label htmlFor={field.id} className="flex items-center justify-end text-right">
                        {React.cloneElement(field.icon, { className: 'mr-1' })}
                        {field.label}
                        {field.required ? ' *' : ''}
                      </Label>
                      <Input
                        id={field.id}
                        name={field.id}
                        type={field.type || 'text'}
                        value={formData[field.id] || ''}
                        onChange={handleInputChange}
                        className="col-span-3"
                        disabled={isLoading || !canWriteCurrentPage}
                      />
                    </div>
                  ))}

                  <div className="grid grid-cols-4 items-center gap-4">
                    <Label className="flex items-center justify-end text-right">
                      <Power className="mr-1 h-4 w-4" />
                      Status
                    </Label>
                    <div className="col-span-3">
                      <Select value={formData.statut} onValueChange={handleSelectChange} disabled={isLoading || !canWriteCurrentPage}>
                        <SelectTrigger>
                          <SelectValue placeholder="Choisir un status" />
                        </SelectTrigger>
                        <SelectContent>
                          {STATUS_OPTIONS.map((status) => (
                            <SelectItem key={status} value={status}>
                              {status}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>

                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline" type="button" onClick={resetFormData} disabled={isLoading}>
                      Annuler
                    </Button>
                  </DialogClose>
                  <Button
                    onClick={handleSubmit}
                    className={
                      canWriteCurrentPage
                        ? 'bg-primary hover:bg-primary/90'
                        : 'bg-muted text-muted-foreground hover:bg-muted hover:text-muted-foreground cursor-not-allowed'
                    }
                    disabled={isLoading || !canWriteCurrentPage}
                  >
                    {isLoading ? 'Enregistrement...' : currentTerminalMobi ? 'Sauvegarder' : 'Ajouter'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
            <KpiStatCard
              icon={Smartphone}
              label="Parc total"
              value={terminauxMobi.length}
              helper="Terminaux mobi enregistrés."
              tone="primary"
            />
            <KpiStatCard
              icon={Link2}
              label="Assignés"
              value={counts.assigne}
              helper="Équipent un point de vente actif."
              tone="emerald"
            />
            <KpiStatCard
              icon={PackageCheck}
              label="Disponibles"
              value={counts.disponible}
              helper="Actifs, sans point de vente : prêts pour une affectation."
              tone="blue"
            />
            <KpiStatCard
              icon={Wrench}
              label="Défectueux"
              value={counts.defectueux}
              helper="Retirés du terrain, à réparer à l'atelier."
              tone="red"
            />
            <KpiStatCard
              icon={Power}
              label="Inactifs"
              value={counts.inactif + counts.hors_service}
              helper="Désactivés ou hors service."
              tone="amber"
            />
          </div>

          {currentAccessLevel === EXPLOITATION_ACCESS_LEVELS.READ && (
            <div className="rounded-xl border border-warning/30 bg-warning-muted p-4 text-sm text-warning-muted-foreground">
              Votre profil est en lecture seule sur cet onglet. Les actions d’ajout, d’import, de modification et de suppression sont grisées.
            </div>
          )}

          <div className="mt-6 space-y-3">
            <div>
              <p className="text-lg font-semibold text-primary">Liste des Terminaux Mobi</p>
              <p className="text-sm text-muted-foreground">Recherchez par référence, modèle, IMEI, point de vente ou agence.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-full sm:w-48">
                <Label htmlFor="parc-mobi-etat">État</Label>
                <Select value={assignmentFilter} onValueChange={(value) => { setAssignmentFilter(value); setCurrentPage(1); }}>
                  <SelectTrigger id="parc-mobi-etat"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ASSIGNMENT_FILTERS.ALL}>Tous les états</SelectItem>
                    <SelectItem value={ASSIGNMENT_FILTERS.ASSIGNE}>Assignés</SelectItem>
                    <SelectItem value={ASSIGNMENT_FILTERS.DISPONIBLE}>Disponibles</SelectItem>
                    <SelectItem value={ASSIGNMENT_FILTERS.DEFECTUEUX}>Défectueux</SelectItem>
                    <SelectItem value={ASSIGNMENT_FILTERS.HORS_SERVICE}>Hors service</SelectItem>
                    <SelectItem value={ASSIGNMENT_FILTERS.INACTIF}>Inactifs</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="relative min-w-[14rem] flex-1">
                <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="text"
                  placeholder="Rechercher un terminal mobi..."
                  value={searchTerm}
                  onChange={(event) => { setSearchTerm(event.target.value); setCurrentPage(1); }}
                  className="w-full pl-10"
                  disabled={isLoading}
                />
              </div>
              <div className="flex gap-2">
                <Button variant="outline" asChild disabled={isLoading || !canWriteCurrentPage}>
                  <Label htmlFor="import-terminaux-mobi" className="flex cursor-pointer items-center">
                    <FileUp className="h-4 w-4" /><span className="sr-only sm:not-sr-only sm:ml-2">Importer (CSV)</span>
                    <Input type="file" id="import-terminaux-mobi" accept=".csv" onChange={handleImport} className="hidden" />
                  </Label>
                </Button>
                <Button variant="outline" onClick={handleExport} disabled={isLoading || terminauxMobi.length === 0}>
                  <FileDown className="h-4 w-4" /><span className="sr-only sm:not-sr-only sm:ml-2">Exporter (CSV)</span>
                </Button>
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {isLoading && terminauxMobi.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">Chargement des Terminaux Mobi...</p>
          ) : (
            <Table className="responsive-cards responsive-cards-dense" containerClassName="max-h-[520px]">
              <TableCaption>
                {filteredTerminaux.length === 0
                  ? 'Aucun terminal mobi trouvé.'
                  : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredTerminaux.length)} sur ${filteredTerminaux.length} terminal(s) mobi.`}
              </TableCaption>
              <TableHeader className="sticky top-0 z-10 bg-muted/50 backdrop-blur-sm">
                <TableRow>
                  <TableHead>Référence</TableHead>
                  <TableHead>Modèle</TableHead>
                  <TableHead>IMEI 1</TableHead>
                  <TableHead>IMEI 2</TableHead>
                  <TableHead>Date mise en service</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Affectation</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayedTerminaux.map((terminal) => (
                  <TableRow key={terminal.id}>
                    <TableCell data-label="Référence" className="font-medium">{terminal.reference}</TableCell>
                    <TableCell data-label="Modèle">{terminal.modele || 'N/A'}</TableCell>
                    <TableCell data-label="IMEI 1">{terminal.imei1 || 'N/A'}</TableCell>
                    <TableCell data-label="IMEI 2">{terminal.imei2 || 'N/A'}</TableCell>
                    <TableCell data-label="Mise en service">{formatServiceDate(terminal.dateMiseEnService)}</TableCell>
                    <TableCell data-label="Status">{terminal.statut || 'Actif'}</TableCell>
                    <TableCell data-label="Affectation">
                      {(() => {
                        const state = stateOf(terminal);
                        if (state.point) {
                          return (
                            <div className="space-y-0.5">
                              <StatusBadge tone="success">Assigné</StatusBadge>
                              <p className="text-xs text-muted-foreground"><span translate="no">{state.point.codePointVente}</span> · <span translate="no">{state.point.agenceNom}</span></p>
                            </div>
                          );
                        }
                        if (state.key === ASSIGNMENT_FILTERS.DEFECTUEUX) return <StatusBadge tone="danger">Défectueux</StatusBadge>;
                        if (state.key === ASSIGNMENT_FILTERS.HORS_SERVICE) return <StatusBadge tone="neutral">Hors service</StatusBadge>;
                        return state.key === ASSIGNMENT_FILTERS.INACTIF
                          ? <StatusBadge tone="neutral">Inactif</StatusBadge>
                          : <StatusBadge tone="info">Disponible</StatusBadge>;
                      })()}
                    </TableCell>
                    <TableCell data-label="" className="text-right">
                      <div className="inline-flex items-center overflow-hidden rounded-lg border border-border bg-background shadow-sm">
                        <Button aria-label={`Modifier le terminal ${terminal.reference}`}
                          variant="ghost"
                          size="icon"
                          onClick={() => openDialog(terminal)}
                          className={`h-8 w-8 rounded-none border-r border-border ${editButtonClassName}`}
                          disabled={isLoading || !canWriteCurrentPage}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button aria-label={`Supprimer le terminal ${terminal.reference}`} variant="ghost" size="icon" className={`h-8 w-8 rounded-none ${deleteButtonClassName}`} disabled={isLoading || !canWriteCurrentPage}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="sm:max-w-md">
                            <DialogHeader>
                              <DialogTitle>Confirmer la suppression</DialogTitle>
                            </DialogHeader>
                            <DialogFooter>
                              <DialogClose asChild>
                                <Button variant="outline" disabled={isLoading}>Annuler</Button>
                              </DialogClose>
                              <Button variant="destructive" onClick={() => handleDelete(terminal.id)} disabled={isLoading || !canWriteCurrentPage}>
                                {isLoading ? 'Suppression...' : 'Supprimer'}
                              </Button>
                            </DialogFooter>
                          </DialogContent>
                        </Dialog>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {filteredTerminaux.length > pageSize && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filteredTerminaux.length)} sur {filteredTerminaux.length} terminaux</span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" disabled={page === 1} onClick={() => setCurrentPage(page - 1)}>Précédent</Button>
              <span className="tabular-nums">{page} / {pageCount}</span>
              <Button type="button" variant="outline" size="sm" disabled={page === pageCount} onClick={() => setCurrentPage(page + 1)}>Suivant</Button>
            </div>
          </div>}
        </CardContent>
      </Card>
    </div>
  );
};

export default ParcTerminauxMobi;
