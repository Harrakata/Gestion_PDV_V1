import { useCallback, useEffect, useMemo, useState } from 'react';
import { describeError } from '@/lib/errors';
import { useOutletContext } from 'react-router-dom';
import { isMobiPointCurrent, mobiPointDisplayStatus, mobiToday } from '@/lib/mobiPointValidity';
import { motion } from 'framer-motion';
import { ArrowRight, History, Loader2, MapPin, Send } from 'lucide-react';
import MobileDetailsList from '@/components/ui/mobile-details-list';
import { useIsPhone } from '@/hooks/useIsPhone';
import StatusBadge from '@/components/ui/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Combobox } from '@/components/ui/Combobox';
import FormField from '@/components/ui/form-field';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import EmptyState from '@/components/ui/empty-state';
import { supabase } from '@/lib/supabaseClient';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import {
  REQUEST_STATUS,
  formatDisplayDate,
  formatDisplayDateTime,
  getRequestStatusTone,
  isMissingSupabaseTableError,
  isSupabaseAuthError,
  normalizeText,
} from '@/lib/guichetiereSpace';
import { buildRegionOptions, fetchRegions, resolveRegionName } from '@/lib/regions';
import { availableMobiTerminals } from '@/lib/mobiParc';
import { createMobiMaintenanceRepository } from '@/features/mobi/mobiMaintenanceRepository';
import { reportError } from '@/lib/errors';
import { fetchAllMobiTerminals } from '@/lib/terminauxMobi';
import { useFeature } from '@/hooks/useFeatureFlags';
import { useInterventionValidations } from '@/hooks/useInterventionValidations';
import InterventionsAValider from '@/components/validationIntervention/InterventionsAValider';
import ValidationInterventionDialog from '@/components/validationIntervention/ValidationInterventionDialog';
import { DESTINATAIRES, VALIDATION_FEATURES, VALIDATION_STATUTS } from '@/features/validationIntervention/validationInterventionModel';

const defaultRequestForm = {
  requested_region: '',
  requested_agence_nom: '',
  requested_terminal_reference: '',
  commentaire: '',
};

const MesPointsVenteMobiPage = () => {
  const { guichetiereInfo, guichetiereDetails } = useOutletContext();
  // Validation des interventions MOBI : celles que les techniciens lui ont envoyées, à signer.
  const validationEnabled = useFeature(VALIDATION_FEATURES.mobi) && Boolean(guichetiereInfo?.matricule);
  const validations = useInterventionValidations(
    { matricule: guichetiereInfo?.matricule, role: DESTINATAIRES.GUICHETIERE, statuts: [VALIDATION_STATUTS.EN_ATTENTE] },
    { enabled: validationEnabled, name: 'validations-guichetiere' },
  );
  const [validationOpenId, setValidationOpenId] = useState(null);
  const signataireNom = [guichetiereDetails?.prenom, guichetiereDetails?.nom].filter(Boolean).join(' ') || guichetiereInfo?.nom || '';
  const { toast } = useToast();
  const isPhone = useIsPhone();
  const [pointsVente, setPointsVente] = useState([]);
  const [regions, setRegions] = useState([]);
  const [agences, setAgences] = useState([]);
  const [terminaux, setTerminaux] = useState([]);
  const [requests, setRequests] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedPointVente, setSelectedPointVente] = useState(null);
  const [historyDialogUid, setHistoryDialogUid] = useState(null);
  const [requestForm, setRequestForm] = useState(defaultRequestForm);
  // Terminaux affectables (règle du parc : disponibles), lus à l'ouverture de la demande ; null = non chargés.
  const [availableTerminals, setAvailableTerminals] = useState(null);
  const [isLoadingTerminals, setIsLoadingTerminals] = useState(false);

  const loadData = useCallback(async () => {
    if (!guichetiereInfo?.matricule) return;

    setIsLoading(true);

    const [
      { data: pointsData, error: pointsError },
      { data: regionsData, error: regionsError },
      { data: agencesData, error: agencesError },
      { data: terminauxData, error: terminauxError },
      { data: requestsData, error: requestsError },
    ] = await Promise.all([
      supabase
        .from('points_vente_mobi')
        .select('*')
        .eq('guichetiereMatricule', guichetiereInfo.matricule)
        .order('created_at', { ascending: false }),
      fetchRegions(),
      supabase.from('agences').select('id, nom, codePDV, region').eq('is_current', true).order('nom', { ascending: true }),
      fetchAllMobiTerminals(supabase, 'id, reference, modele, statut'),
      supabase
        .from('points_vente_mobi_change_requests')
        .select('*')
        .eq('guichetiere_matricule', guichetiereInfo.matricule)
        .order('created_at', { ascending: false }),
    ]);

    if (pointsError) {
      if (!isSupabaseAuthError(pointsError)) {
        toast({ title: 'Erreur chargement points de vente', description: describeError(pointsError, 'MesPointsVenteMobiPage'), variant: 'destructive' });
      }
      setPointsVente([]);
    } else {
      setPointsVente(pointsData || []);
    }

    if (regionsError && !isSupabaseAuthError(regionsError)) {
      toast({ title: 'Erreur chargement régions', description: describeError(regionsError, 'MesPointsVenteMobiPage'), variant: 'destructive' });
      setRegions([]);
    } else {
      setRegions(regionsData || []);
    }

    if (agencesError) {
      if (!isSupabaseAuthError(agencesError)) {
        toast({ title: 'Erreur chargement agences', description: describeError(agencesError, 'MesPointsVenteMobiPage'), variant: 'destructive' });
      }
      setAgences([]);
    } else {
      setAgences(agencesData || []);
    }

    if (terminauxError) {
      if (!isSupabaseAuthError(terminauxError)) {
        toast({ title: 'Erreur chargement terminaux', description: describeError(terminauxError, 'MesPointsVenteMobiPage'), variant: 'destructive' });
      }
      setTerminaux([]);
    } else {
      setTerminaux(terminauxData || []);
    }

    if (requestsError) {
      if (
        !isMissingSupabaseTableError(requestsError, 'points_vente_mobi_change_requests') &&
        !isSupabaseAuthError(requestsError)
      ) {
        toast({
          title: 'Erreur chargement demandes',
          description: describeError(requestsError, 'MesPointsVenteMobiPage'),
          variant: 'destructive',
        });
      }
      setRequests([]);
    } else {
      setRequests(requestsData || []);
    }

    setIsLoading(false);
  }, [guichetiereInfo?.matricule, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activePoints = useMemo(
    () => pointsVente.filter((pointVente) => isMobiPointCurrent(pointVente, mobiToday())),
    [pointsVente]
  );

  const regionOptions = buildRegionOptions(regions);
  const agenceOptions = useMemo(
    () =>
      agences
        .filter(
          (agence) =>
            !requestForm.requested_region ||
            normalizeText(agence.region) === normalizeText(requestForm.requested_region)
        )
        .map((agence) => ({
          value: agence.nom,
          label: `${agence.nom}${agence.codePDV ? ` • ${agence.codePDV}` : ''}`,
        })),
    [agences, requestForm.requested_region]
  );

  const terminalOptions = useMemo(() => {
    const current = selectedPointVente?.terminalReference || '';
    const source = availableTerminals ?? terminaux.filter((terminal) => terminal.statut === 'Actif');
    const options = source
      .filter((terminal) => normalizeText(terminal.reference) !== normalizeText(current))
      .map((terminal) => ({
        value: terminal.reference,
        label: `${terminal.reference}${terminal.modele ? ` • ${terminal.modele}` : ''}`,
      }));
    return current ? [{ value: current, label: `${current} (actuel)` }, ...options] : options;
  }, [availableTerminals, selectedPointVente?.terminalReference, terminaux]);

  // Changements demandés par rapport à l'affectation actuelle.
  const requestedChanges = useMemo(() => {
    if (!selectedPointVente) return [];
    return [
      ['Région', selectedPointVente.region, requestForm.requested_region],
      ['Agence', selectedPointVente.agenceNom, requestForm.requested_agence_nom],
      ['Terminal', selectedPointVente.terminalReference, requestForm.requested_terminal_reference],
    ].filter(([, current, requested]) => normalizeText(current) !== normalizeText(requested)).map(([label]) => label);
  }, [requestForm, selectedPointVente]);

  const openDialog = (pointVente) => {
    setSelectedPointVente(pointVente);
    const agence = agences.find((item) => normalizeText(item.nom) === normalizeText(pointVente.agenceNom));
    setRequestForm({
      requested_region: resolveRegionName(regions, pointVente.region) || pointVente.region || '',
      requested_agence_nom: agence?.nom || pointVente.agenceNom || '',
      requested_terminal_reference: pointVente.terminalReference || '',
      commentaire: '',
    });
    setIsDialogOpen(true);
    if (availableTerminals === null && !isLoadingTerminals) {
      setIsLoadingTerminals(true);
      const repository = createMobiMaintenanceRepository(supabase);
      Promise.all([repository.listTerminals(), repository.listActivePoints()])
        .then(([allTerminals, activeMobiPoints]) => setAvailableTerminals(availableMobiTerminals(allTerminals, activeMobiPoints)))
        .catch((error) => reportError(error, { where: 'MesPointsVenteMobiPage.availableTerminals' }))
        .finally(() => setIsLoadingTerminals(false));
    }
  };

  const handleSubmitRequest = async () => {
    if (!selectedPointVente || !guichetiereInfo?.matricule) return;

    if (
      normalizeText(requestForm.requested_region) === normalizeText(selectedPointVente.region) &&
      normalizeText(requestForm.requested_agence_nom) === normalizeText(selectedPointVente.agenceNom) &&
      normalizeText(requestForm.requested_terminal_reference) === normalizeText(selectedPointVente.terminalReference)
    ) {
      toast({
        title: 'Aucune modification',
        description: 'Veuillez modifier au moins une information avant d’envoyer la demande.',
      });
      return;
    }

    const hasPendingRequest = requests.some(
      (request) =>
        request.point_vente_uid === selectedPointVente.pointVenteUid &&
        request.statut === REQUEST_STATUS.PENDING
    );

    if (hasPendingRequest) {
      toast({
        title: 'Demande déjà en attente',
        description: 'Une demande de modification est déjà en cours pour ce point de vente.',
        variant: 'destructive',
      });
      return;
    }

    setIsLoading(true);

    const payload = {
      point_vente_uid: selectedPointVente.pointVenteUid,
      code_point_vente: selectedPointVente.codePointVente,
      guichetiere_matricule: guichetiereInfo.matricule,
      guichetiere_nom: guichetiereInfo.nomComplet,
      current_region: selectedPointVente.region,
      current_agence_nom: selectedPointVente.agenceNom,
      current_terminal_reference: selectedPointVente.terminalReference,
      requested_region: requestForm.requested_region,
      requested_agence_nom: requestForm.requested_agence_nom,
      requested_terminal_reference: requestForm.requested_terminal_reference,
      commentaire: requestForm.commentaire?.trim() || null,
      statut: REQUEST_STATUS.PENDING,
    };

    const { error } = await supabase.from('points_vente_mobi_change_requests').insert(payload);

    if (error) {
      if (isMissingSupabaseTableError(error, 'points_vente_mobi_change_requests')) {
        toast({
          title: 'Table Supabase manquante',
          description:
            "La table 'points_vente_mobi_change_requests' n'existe pas encore dans Supabase. Exécutez d'abord le SQL de création puis rechargez la page.",
          variant: 'destructive',
        });
        setIsLoading(false);
        return;
      }

      toast({
        title: 'Erreur d’envoi',
        description: describeError(error, 'MesPointsVenteMobiPage'),
        variant: 'destructive',
      });
    } else {
      toast({
        title: 'Demande envoyée',
        description: 'La demande de modification a été transmise à l’exploitation.',
        className: 'bg-success text-success-foreground',
      });
      setIsDialogOpen(false);
      setSelectedPointVente(null);
      setRequestForm(defaultRequestForm);
      loadData();
    }

    setIsLoading(false);
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      {validationEnabled ? (
        <>
          <InterventionsAValider rows={validations.rows} onOpen={setValidationOpenId} description="Interventions faites sur vos points de vente : relisez, signez et validez, ou refusez avec un motif." />
          <ValidationInterventionDialog
            repository={validations.repository}
            validationId={validationOpenId}
            signataireNom={signataireNom}
            onClose={() => setValidationOpenId(null)}
            onDone={validations.reload}
          />
        </>
      ) : null}
      <Card variant="accent">
        <CardHeader>
          <CardTitle className="flex items-center text-3xl font-bold text-primary">
            <MapPin className="mr-3 h-8 w-8" />
            Mes Points de Vente Mobi
          </CardTitle>
          <CardDescription>
            Consultez vos affectations actives, leur historique et envoyez une demande de modification à
            l’exploitation.
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <KpiStatCard
          icon={MapPin}
          label="Affectations actives"
          value={activePoints.length}
          helper="Points de vente actuellement rattachés à votre profil."
          tone="primary"
        />
        <KpiStatCard
          icon={History}
          label="Historique total"
          value={pointsVente.length}
          helper="Versions et affectations enregistrées dans le temps."
          tone="blue"
        />
        <KpiStatCard
          icon={Send}
          label="Demandes en attente"
          value={requests.filter((request) => request.statut === REQUEST_STATUS.PENDING).length}
          helper="Demandes de modification encore en attente de traitement."
          tone="amber"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-2xl text-primary">Affectations actives</CardTitle>
          <CardDescription>Demandez une évolution si votre point de vente doit être réaffecté.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableCaption>
              {activePoints.length === 0 ? 'Aucune affectation active trouvée.' : `${activePoints.length} affectation(s) active(s).`}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Point de vente</TableHead>
                <TableHead>Région</TableHead>
                <TableHead>Agence</TableHead>
                <TableHead>Terminal</TableHead>
                <TableHead>Action</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {activePoints.map((pointVente) => (
                <TableRow key={pointVente.id}>
                  <TableCell>{pointVente.codePointVente}</TableCell>
                  <TableCell>{pointVente.region}</TableCell>
                  <TableCell>{pointVente.agenceNom}</TableCell>
                  <TableCell>{pointVente.terminalReference}</TableCell>
                  <TableCell>
                    <Button size="sm" variant="outline" onClick={() => openDialog(pointVente)}>
                      Demander une modification
                    </Button>
                  </TableCell>
                  <TableCell>
                    <button
                      onClick={() => setHistoryDialogUid(pointVente.pointVenteUid)}
                      title="Voir l'historique"
                      className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
                    >
                      <History className="h-4 w-4" />
                    </button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-2xl text-primary">Mes demandes de modification</CardTitle>
        </CardHeader>
        <CardContent>
          {isPhone ? (
            // Téléphone : une ligne par demande (point de vente, statut, date), détails à déplier.
            <MobileDetailsList
              data-demandes-mobile
              items={requests}
              getKey={(request) => request.id}
              title={(request) => request.code_point_vente}
              status={(request) => ({ label: request.statut, tone: getRequestStatusTone(request.statut) })}
              date={(request) => formatDisplayDate(request.date_traitement || request.created_at)}
              details={(request) => [
                ['Agence', request.requested_agence_nom || 'Aucune'],
                ['Terminal', request.requested_terminal_reference || 'Aucun'],
                ['Demande', request.commentaire],
                ['Traitement', request.commentaire_traitement || 'En attente de traitement', request.date_traitement ? formatDisplayDateTime(request.date_traitement) : null],
              ]}
              empty="Aucune demande envoyée."
              count={`${requests.length} demande(s) enregistrée(s).`}
            />
          ) : (
          <Table>
            <TableCaption>
              {requests.length === 0 ? 'Aucune demande envoyée.' : `${requests.length} demande(s) enregistrée(s).`}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Point de vente</TableHead>
                <TableHead>Nouvelle agence souhaitée</TableHead>
                <TableHead>Nouveau terminal</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead>Traitement</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {requests.map((request) => (
                <TableRow key={request.id}>
                  <TableCell>{request.code_point_vente}</TableCell>
                  <TableCell>{request.requested_agence_nom || 'Aucune'}</TableCell>
                  <TableCell>{request.requested_terminal_reference || 'Aucun'}</TableCell>
                  <TableCell>
                    <StatusBadge tone={getRequestStatusTone(request.statut)}>{request.statut}</StatusBadge>
                  </TableCell>
                  <TableCell className="max-w-[260px] whitespace-normal text-xs text-muted-foreground">
                    {request.commentaire_traitement || request.commentaire || 'En attente de traitement'}
                    <div>{formatDisplayDateTime(request.date_traitement)}</div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          )}
        </CardContent>
      </Card>

      {/* ── Dialog Historique PDV ───────────────────────────────────────── */}
      {(() => {
        const dialogPdv = historyDialogUid
          ? pointsVente.find((p) => p.pointVenteUid === historyDialogUid)
          : null;
        const dialogHistory = historyDialogUid
          ? pointsVente
              .filter((p) => p.pointVenteUid === historyDialogUid)
              .sort((a, b) => {
                const da = a.dateDebutValidite || a.created_at || '';
                const db = b.dateDebutValidite || b.created_at || '';
                return new Date(db) - new Date(da);
              })
          : [];

        return (
          <Dialog open={!!historyDialogUid} onOpenChange={(open) => { if (!open) setHistoryDialogUid(null); }}>
            <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-primary">
                  <History className="h-5 w-5" />
                  Historique — {dialogPdv?.codePointVente ?? ''}
                </DialogTitle>
                <DialogDescription>
                  {dialogPdv ? `${dialogPdv.agenceNom || 'N/A'} · ${dialogPdv.terminalReference || 'Sans terminal'}` : ''}
                </DialogDescription>
              </DialogHeader>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Point de vente</TableHead>
                    <TableHead>Agence</TableHead>
                    <TableHead>Terminal</TableHead>
                    <TableHead>Début validité</TableHead>
                    <TableHead>Fin validité</TableHead>
                    <TableHead>Statut</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dialogHistory.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="p-2"><EmptyState compact plain title="Aucun historique pour ce point de vente" /></TableCell>
                    </TableRow>
                  ) : (
                    dialogHistory.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-medium">{p.codePointVente}</TableCell>
                        <TableCell>{p.agenceNom || 'N/A'}</TableCell>
                        <TableCell>{p.terminalReference || 'N/A'}</TableCell>
                        <TableCell>{formatDisplayDate(p.dateDebutValidite)}</TableCell>
                        <TableCell>{formatDisplayDate(p.dateFinValidite)}</TableCell>
                        <TableCell>
                          <StatusBadge tone={mobiPointDisplayStatus(p, mobiToday()) === 'Actif' ? 'success' : 'neutral'}>
                            {mobiPointDisplayStatus(p, mobiToday())}
                          </StatusBadge>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
              <TableCaption className="mt-0 pb-1 text-xs">
                {dialogHistory.length} version(s) pour ce point de vente.
              </TableCaption>
            </DialogContent>
          </Dialog>
        );
      })()}

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-primary">Demander une modification d’affectation</DialogTitle>
            <DialogDescription>
              {selectedPointVente
                ? `Point de vente ${selectedPointVente.codePointVente} • ${selectedPointVente.agenceNom}`
                : 'Demande de modification'}
            </DialogDescription>
          </DialogHeader>
          {selectedPointVente ? (
            <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground" data-affectation-actuelle>
              <span className="font-semibold text-foreground">Actuel : </span>
              {[selectedPointVente.region, selectedPointVente.agenceNom, selectedPointVente.terminalReference].filter(Boolean).join(' · ') || '—'}
            </div>
          ) : null}
          {/* Compact : région et agence côte à côte, listes avec recherche ; sur téléphone, valeur sans son libellé. */}
          <div className="grid grid-cols-2 gap-2 sm:gap-3 max-sm:[&_.combobox-value-prefix]:hidden">
            <FormField inline label="Région souhaitée" id="demande-region">
              <Combobox
                options={regionOptions}
                value={requestForm.requested_region}
                onSelect={(value) => setRequestForm((prev) => ({ ...prev, requested_region: value, requested_agence_nom: '' }))}
                searchPlaceholder="Rechercher une région..."
                emptyText="Aucune région trouvée."
              />
            </FormField>
            <FormField inline label="Agence souhaitée" id="demande-agence">
              <Combobox
                options={agenceOptions}
                value={requestForm.requested_agence_nom}
                onSelect={(value) => setRequestForm((prev) => ({ ...prev, requested_agence_nom: value }))}
                searchPlaceholder="Nom ou code de l'agence..."
                emptyText="Aucune agence pour cette région."
              />
            </FormField>
            <div className="col-span-2 space-y-1">
              <FormField inline label="Terminal souhaité" id="demande-terminal">
                <Combobox
                  options={terminalOptions}
                  value={requestForm.requested_terminal_reference}
                  onSelect={(value) => setRequestForm((prev) => ({ ...prev, requested_terminal_reference: value }))}
                  searchPlaceholder="Référence ou modèle..."
                  emptyText="Aucun terminal disponible."
                />
              </FormField>
              <p className="flex items-center gap-1 px-1 text-xs text-muted-foreground">
                {isLoadingTerminals ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : null}
                Seuls les terminaux disponibles (sans point de vente) sont proposés.
              </p>
            </div>
            <div className="col-span-2">
              <Label htmlFor="commentaire-point-vente">Commentaire</Label>
              <Textarea
                id="commentaire-point-vente"
                rows={3}
                className="min-h-[4.5rem]"
                value={requestForm.commentaire}
                onChange={(event) => setRequestForm((prev) => ({ ...prev, commentaire: event.target.value }))}
                placeholder="Précisez la raison de cette demande..."
              />
            </div>
          </div>
          <p className="flex flex-wrap items-center gap-1 text-xs" data-changements>
            <ArrowRight className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            {requestedChanges.length
              ? <span><span className="font-semibold text-foreground">Changements : </span><span className="text-muted-foreground">{requestedChanges.join(', ')}</span></span>
              : <span className="text-muted-foreground">Modifiez au moins une information.</span>}
          </p>
          <DialogFooter className="flex-row gap-2">
            <Button variant="outline" size="sm" className="h-9 flex-1 sm:flex-none" onClick={() => setIsDialogOpen(false)} disabled={isLoading}>
              Annuler
            </Button>
            <Button size="sm" className="h-9 flex-1 sm:flex-none" onClick={handleSubmitRequest} disabled={isLoading || requestedChanges.length === 0}>
              <Send className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {isLoading ? 'Envoi...' : 'Envoyer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
};

export default MesPointsVenteMobiPage;
