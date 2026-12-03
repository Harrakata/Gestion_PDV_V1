import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Building2, CalendarClock, ClipboardCheck, ClipboardList, History as HistoryIcon, Loader2, MapPin, PlayCircle, Repeat, Smartphone, Wrench } from 'lucide-react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import PageHeader from '@/components/ui/page-header';
import { usePageState } from '@/hooks/usePageState';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import PlanificationMobi from '@/components/mobi/PlanificationMobi';
import { useSpaceTabEnabled } from '@/hooks/useSpaceTabEnabled';
import { Button } from '@/components/ui/button';
import ChoiceButtons from '@/components/ui/choice-buttons';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import FormField from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import EmptyState from '@/components/ui/empty-state';
import StatusBadge from '@/components/ui/status-badge';
import { Combobox } from '@/components/ui/Combobox';
import { useToast } from '@/components/ui/use-toast';
import { useConfirm } from '@/components/ConfirmDialogProvider';
import SignaturePad from '@/components/mobi/SignaturePad';
import { supabase } from '@/lib/supabaseClient';
import { describeError, reportError } from '@/lib/errors';
import { GEO_DEFAULT_RADIUS_M, GEO_FEATURE_KEY, GEO_SCREEN_FEATURE_KEYS, checkAgencyProximity, formatDistance, getCurrentPosition } from '@/lib/geolocation';
import { appLocale } from '@/i18n/language';
import { availableMobiTerminals } from '@/lib/mobiParc';
import {
  CODE_TYPES, INTERVENTION_TYPES, INTERVENTION_TYPE_LABELS, SIGNATAIRES, SIGNATAIRE_LABELS,
  activeCodes, activePoints, interventionError, interventionPayload, interventionStepError,
} from '@/features/mobi/mobiMaintenanceModel';
import { createMobiMaintenanceRepository, isMobiMaintenanceNotInstalledError } from '@/features/mobi/mobiMaintenanceRepository';
import { CRENEAU_LABELS, PLANNING_ETATS, PLANNING_ETAT_META, PLANNING_STATUTS, addDays, localDate, planningEtat, technicianTodo } from '@/features/mobi/mobiPlanningModel';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { useFeature } from '@/hooks/useFeatureFlags';
import { STORAGE_BUCKET } from '@/lib/clientConfig';
import MesDemandesValidation from '@/components/validationIntervention/MesDemandesValidation';
import MobiDemandeDialog from '@/components/mobi/MobiDemandeDialog';
import MobiTechnicienSuivi from '@/components/mobi/MobiTechnicienSuivi';
import { pendingDemandeByPlanning } from '@/features/mobi/mobiDemandesModel';
import { MOBI_DEMANDES_TABLE, createMobiDemandesRepository, isMobiDemandesNotInstalledError } from '@/features/mobi/mobiDemandesRepository';
import { VALIDATION_FEATURES, pendingPlanningIds, requestMobi, reservedReplacements } from '@/features/validationIntervention/validationInterventionModel';
import { createValidationInterventionRepository } from '@/features/validationIntervention/validationInterventionRepository';
import { notifyValidation } from '@/features/validationIntervention/validationInterventionActions';

const HISTORY_DAYS = 60;
const POINT_HISTORY_LIMIT = 10;
const TODO_DAYS = 14;
const EMPTY_DRAFT = {
  planningId: null, pointUid: '', type: INTERVENTION_TYPES.PREVENTIVE, codePanne: '', commentaire: '',
  remplacer: false, nouveauTerminal: '', signataireRole: SIGNATAIRES.GUICHETIERE, signataireNom: '', signature: null, signatureTechnicien: null,
};

const formatDateTime = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString(appLocale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';
};

// Jour prévu (AAAA-MM-JJ, date locale) affiché avec le jour de la semaine.
const formatDay = (value) => {
  const [y, m, d] = String(value || '').slice(0, 10).split('-').map(Number);
  return y ? new Date(y, m - 1, d).toLocaleDateString(appLocale(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
};

// En-tête d'une signature, comme la fiche 20XX : titre et signataire, statut à droite (même ligne).
const SignatureHeader = ({ title, name, signed }) => (
  <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
    <div className="min-w-0">
      <h4 className="font-medium text-primary">{title}</h4>
      <p className="truncate text-sm text-muted-foreground" translate="no">{name}</p>
    </div>
    <span className={`inline-flex w-fit shrink-0 rounded-pill px-2.5 py-0.5 text-xs font-medium ${signed ? 'bg-success-muted text-success-muted-foreground' : 'bg-warning-muted text-warning-muted-foreground'}`}>
      {signed ? 'Signée' : 'En attente'}
    </span>
  </div>
);

// Choix exclusif sous forme de boutons (type d'intervention, signataire) : composant partagé.
const Choice = ChoiceButtons;

/**
 * Espace Technicien → Terminaux MOBI : intervention préventive ou curative sur un point de vente
 * Mobi, avec remplacement éventuel du terminal (pris dans le stock disponible ; l'ancien part au
 * stock défectueux), signée par le chef d'agence ou la guichetière.
 * Avec la validation des interventions MOBI : le technicien signe seul et envoie l'intervention au
 * chef d'agence ou à la guichetière, qui la valide depuis son espace (tout est enregistré alors).
 *
 * @param view  'all' (fiche et planning en sous-onglets), 'intervention' (fiche seule, onglet Intervention)
 *              ou 'planning' (planning seul, onglet Terminaux MOBI)
 * @param onOpenPlanned  (vue planning) ouvrir une intervention planifiée dans la fiche, ailleurs dans l'espace
 * @param plannedToStart (vue fiche) intervention planifiée à préparer dès l'ouverture ; onPlannedStarted l'acquitte
 */
const InterventionMobiPanel = ({ technicien, view = 'all', onOpenPlanned = null, plannedToStart = null, onPlannedStarted = null, hideHeader = false }) => {
  // Sous-onglet « Mon planning Terminaux MOBI » (calendrier, liste, carte de ses interventions MOBI), activable.
  const tabEnabled = useSpaceTabEnabled('espace-technicien', technicien?.appSpaceProfile);
  const showPlanning = tabEnabled('mobi.planning');
  const [tab, setTab] = usePageState('technicien-mobi', 'onglet', 'intervention');
  const { toast } = useToast();
  const { confirm, prompt } = useConfirm();
  // Vérification GPS sur site des interventions MOBI (interrupteur principal + « GPS · Terminaux MOBI »).
  const geoMain = useFeature(GEO_FEATURE_KEY);
  const geoMobi = useFeature(GEO_SCREEN_FEATURE_KEYS.mobi);
  const geoEnabled = geoMain && geoMobi;
  const repository = useMemo(() => createMobiMaintenanceRepository(supabase), []);
  const remoteValidation = useFeature(VALIDATION_FEATURES.mobi);
  const validationRepository = useMemo(() => createValidationInterventionRepository(supabase, { bucket: STORAGE_BUCKET }), []);
  // Demandes en attente : terminaux de remplacement réservés, plannings déjà réalisés en attente.
  const [pendingRequests, setPendingRequests] = useState([]);
  const [data, setData] = useState({ points: [], terminals: [], codes: [], history: [] });
  const [loading, setLoading] = useState(true);
  const [notInstalled, setNotInstalled] = useState(false);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [padKey, setPadKey] = useState(0);
  // Fiche en trois étapes, comme la fiche 20XX : point de vente et type, détails, signatures.
  const [step, setStep] = useState(1);
  const [planning, setPlanning] = useState([]);
  // Filtres de la sélection du point de vente (comme la sélection du terminal 20XX).
  const [regionFilter, setRegionFilter] = useState('');
  const [agenceFilter, setAgenceFilter] = useState('');
  const set = (patch) => setDraft((current) => ({ ...current, ...patch }));
  const myName = [technicien?.prenom, technicien?.nom].filter(Boolean).join(' ') || technicien?.matricule || 'Technicien';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const since = new Date(Date.now() - HISTORY_DAYS * 24 * 3600 * 1000).toISOString();
      const [points, terminals, codes, history] = await Promise.all([
        repository.listActivePoints(),
        repository.listTerminals(),
        repository.listCodes(),
        technicien?.id != null ? repository.listInterventions({ technicienId: technicien.id, since, limit: 30 }) : [],
      ]);
      setData({ points: points || [], terminals: terminals || [], codes: codes || [], history: history || [] });
      setNotInstalled(false);
      if (remoteValidation) {
        setPendingRequests(await validationRepository.listReserved('mobi').catch((reserveError) => {
          reportError(reserveError, { where: 'InterventionMobiPanel.validations' });
          return [];
        }));
      }
    } catch (error) {
      if (isMobiMaintenanceNotInstalledError(error)) setNotInstalled(true);
      else toast({ title: 'Chargement impossible', description: describeError(error, 'InterventionMobiPanel'), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [repository, technicien?.id, toast, remoteValidation, validationRepository]);

  useEffect(() => { load(); }, [load]);

  // Interventions planifiées par l'Exploitation (temps réel).
  useLiveRefresh('ma-planification-mobi', [{
    key: 'planning',
    tables: ['mobi_planning'],
    load: async () => {
      try {
        setPlanning(await repository.listPlanning({ technicienId: technicien.id, statuts: [PLANNING_STATUTS.PLANIFIEE], to: addDays(localDate(), TODO_DAYS) }) || []);
      } catch (error) {
        if (!isMobiMaintenanceNotInstalledError(error)) reportError(error, { where: 'InterventionMobiPanel' });
      }
    },
  }], { enabled: technicien?.id != null && !notInstalled });
  const todo = useMemo(() => technicianTodo(planning, technicien?.id, { horizonDays: TODO_DAYS }), [planning, technicien?.id]);

  // Demandes de modification du planning (comme le 20XX) : null tant que la fonctionnalité n'est pas installée.
  const demandesRepository = useMemo(() => createMobiDemandesRepository(supabase), []);
  const [demandes, setDemandes] = useState(null);
  const [demandesMissing, setDemandesMissing] = useState(false);
  const [plannedChoice, setPlannedChoice] = useState(null);
  const loadDemandes = async () => {
    try {
      setDemandes(await demandesRepository.list({ technicienId: technicien.id, limit: 50 }));
      setDemandesMissing(false);
    } catch (error) {
      setDemandes(null);
      if (isMobiDemandesNotInstalledError(error)) setDemandesMissing(true);
      else reportError(error, { where: 'InterventionMobiPanel.demandes' });
    }
  };
  useLiveRefresh('mes-demandes-mobi', [{ key: 'demandes', tables: [MOBI_DEMANDES_TABLE], load: loadDemandes }], { enabled: technicien?.id != null && !notInstalled });
  const pendingDemandes = useMemo(() => pendingDemandeByPlanning(demandes || []), [demandes]);
  // Ouvre la fiche d'une intervention planifiée (onglet Intervention de l'espace, sinon le sous-onglet).
  const openPlanned = (row) => {
    if (view === 'planning' && onOpenPlanned) { onOpenPlanned(row); return; }
    setTab('intervention');
    startPlanned(row);
  };
  const startPlanned = (row) => {
    setDraft({ ...EMPTY_DRAFT, planningId: row.id, pointUid: row.point_vente_uid, type: row.type });
    setStep(1);
    setPadKey((value) => value + 1);
    window.requestAnimationFrame(() => document.getElementById('mobi-intervention-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  useEffect(() => {
    if (!plannedToStart || loading) return;
    startPlanned(plannedToStart);
    onPlannedStarted?.();
  }, [plannedToStart, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const points = useMemo(() => activePoints(data.points), [data.points]);
  const point = points.find((row) => row.pointVenteUid === draft.pointUid) || null;
  const pannes = useMemo(() => activeCodes(data.codes, CODE_TYPES.PANNE), [data.codes]);
  const reserved = useMemo(() => reservedReplacements(pendingRequests, 'mobi'), [pendingRequests]);
  const awaiting = useMemo(() => pendingPlanningIds(pendingRequests), [pendingRequests]);
  const stock = useMemo(() => availableMobiTerminals(data.terminals, data.points)
    .filter((terminal) => !reserved.has(String(terminal.reference || '').trim().toLowerCase())), [data.terminals, data.points, reserved]);

  // Signataire prérempli automatiquement d'après le point de vente : sa guichetière (nom de la fiche, sinon
  // d'après son matricule) ou le chef de son agence (par nom d'agence, sinon par code PDV). Reste modifiable.
  const [signataireLookup, setSignataireLookup] = useState('idle'); // idle | loading | found | missing
  useEffect(() => {
    if (!point) { setSignataireLookup('idle'); return undefined; }
    let active = true;
    const apply = (nom) => {
      if (!active) return;
      set({ signataireNom: nom || '' });
      setSignataireLookup(nom ? 'found' : 'missing');
    };
    if (draft.signataireRole === SIGNATAIRES.GUICHETIERE && point.guichetiereNom) {
      apply(point.guichetiereNom);
      return () => { active = false; };
    }
    set({ signataireNom: '' });
    setSignataireLookup('loading');
    const lookup = draft.signataireRole === SIGNATAIRES.GUICHETIERE
      ? repository.guichetiereByMatricule(point.guichetiereMatricule)
      : repository.chefOfAgence(point.agenceNom, point.agenceCodePDV);
    lookup.then(apply).catch((lookupError) => { reportError(lookupError, { where: 'InterventionMobiPanel.signataire' }); apply(null); });
    return () => { active = false; };
  }, [point?.pointVenteUid, draft.signataireRole]); // eslint-disable-line react-hooks/exhaustive-deps

  const planned = draft.planningId ? planning.find((row) => row.id === draft.planningId) : null;
  const uniqueSorted = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const regionOptions = uniqueSorted(points.map((row) => row.region)).map((value) => ({ value, label: value }));
  const agenceOptions = uniqueSorted(points.filter((row) => !regionFilter || row.region === regionFilter).map((row) => row.agenceNom))
    .map((value) => ({ value, label: value }));
  const pointOptions = points
    .filter((row) => (!regionFilter || row.region === regionFilter) && (!agenceFilter || row.agenceNom === agenceFilter))
    .map((row) => ({
      value: row.pointVenteUid,
      label: `${row.codePointVente} · ${row.agenceNom} · ${row.terminalReference}${row.guichetiereNom ? ` · ${row.guichetiereNom}` : ''}`,
    }));
  const pointDraft = { ...draft, point };
  const errorOptions = { availableReferences: stock.map((terminal) => terminal.reference), remote: remoteValidation };
  const error = interventionError(pointDraft, errorOptions);
  const stepError = interventionStepError(pointDraft, step, errorOptions);

  // 10 dernières interventions du point de vente choisi (comme l'historique de la fiche 20XX).
  const [pointHistory, setPointHistory] = useState({ rows: [], loading: false });
  useEffect(() => {
    if (!draft.pointUid) { setPointHistory({ rows: [], loading: false }); return undefined; }
    let active = true;
    setPointHistory({ rows: [], loading: true });
    repository.listInterventions({ pointVenteUid: draft.pointUid, limit: POINT_HISTORY_LIMIT })
      .then((rows) => { if (active) setPointHistory({ rows: rows || [], loading: false }); })
      .catch((historyError) => {
        reportError(historyError, { where: 'InterventionMobiPanel.historique' });
        if (active) setPointHistory({ rows: [], loading: false });
      });
    return () => { active = false; };
  }, [draft.pointUid, repository]);

  // Vérification GPS sur site (même règle que la maintenance 20XX) : position comparée à l'agence du point de
  // vente ; hors du rayon, une justification est demandée. GPS indisponible : enregistrement sans position.
  // Renvoie la position (ou null) ; false si le technicien renonce.
  const captureGeo = async () => {
    if (!geoEnabled || !point) return null;
    let position;
    try {
      position = await getCurrentPosition();
    } catch (geoError) {
      toast({ title: 'GPS indisponible', description: `${geoError.message} — enregistrement sans position.`, variant: 'destructive' });
      return null;
    }
    const agency = await repository.agencePosition(point.agenceNom, point.agenceCodePDV)
      .catch((lookupError) => { reportError(lookupError, { where: 'InterventionMobiPanel.agencePosition' }); return null; });
    const result = checkAgencyProximity(position, agency, GEO_DEFAULT_RADIUS_M);
    const geo = { latitude: position.latitude, longitude: position.longitude, geo_distance_m: result.distance, geo_verified: result.verified };
    if (result.hasReference && !result.ok) {
      const justification = await prompt({
        title: 'Hors de la zone de l’agence',
        description: `Vous êtes à ${formatDistance(result.distance)} de l'agence ${point.agenceNom} (rayon ${GEO_DEFAULT_RADIUS_M} m). Indiquez la raison pour enregistrer l'intervention.`,
        label: 'Justification',
        confirmLabel: 'Continuer',
      });
      if (!String(justification || '').trim()) return false;
      geo.geo_justification = String(justification).trim();
    }
    return geo;
  };

  const submit = async () => {
    if (error) {
      toast({ title: 'Intervention incomplète', description: error, variant: 'destructive' });
      return;
    }
    if (draft.remplacer) {
      const ok = await confirm({
        title: 'Remplacer le terminal ?',
        description: remoteValidation
          ? `À la validation, le point de vente ${point.codePointVente} recevra ${draft.nouveauTerminal} ; ${point.terminalReference} partira au stock défectueux.`
          : `Le point de vente ${point.codePointVente} reçoit ${draft.nouveauTerminal} ; ${point.terminalReference} part au stock défectueux.`,
        confirmLabel: 'Remplacer',
      });
      if (!ok) return;
    }
    const geo = await captureGeo();
    if (geo === false) return; // hors zone, justification refusée
    if (remoteValidation) {
      await sendForValidation(geo);
      return;
    }
    setSaving(true);
    try {
      await repository.enregistrerIntervention(interventionPayload({ ...pointDraft, geo }, technicien));
      toast({
        title: 'Intervention enregistrée',
        description: draft.remplacer ? `${point.codePointVente} : ${point.terminalReference} remplacé par ${draft.nouveauTerminal}.` : point.codePointVente,
        className: 'bg-success text-success-foreground',
      });
      setDraft(EMPTY_DRAFT);
      setStep(1);
      setPadKey((value) => value + 1);
      setPlanning((rows) => rows.filter((row) => row.id !== draft.planningId));
      load();
    } catch (failure) {
      toast({ title: 'Échec', description: describeError(failure, 'InterventionMobiPanel'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  // Validation à distance : la demande part au chef d'agence ou à la guichetière ; rien n'est
  // enregistré (intervention, remplacement, planning) avant sa validation.
  const sendForValidation = async (geo = null) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast({ title: 'Connexion requise', description: 'La demande de validation part au signataire : reconnectez-vous puis réessayez.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const person = draft.signataireRole === SIGNATAIRES.GUICHETIERE
        ? await validationRepository.guichetiere(point.guichetiereMatricule).catch(() => null)
        : await validationRepository.chefAgence(point.agenceNom, point.agenceCodePDV).catch(() => null);
      const panne = pannes.find((code) => code.code === draft.codePanne);
      const request = requestMobi({
        point,
        payload: interventionPayload({ ...pointDraft, geo }, technicien),
        planningId: draft.planningId || null,
        codeLabel: panne ? `${panne.code} · ${panne.libelle}` : '',
        destinataire: {
          role: draft.signataireRole,
          nom: draft.signataireNom,
          id: person?.id ?? null,
          matricule: draft.signataireRole === SIGNATAIRES.GUICHETIERE ? point.guichetiereMatricule : (person?.matricule || null),
        },
      });
      request.fiche = { codeLabel: panne ? `${panne.code} - ${panne.libelle}` : '', techMatricule: technicien?.matricule || '' };
      const { id } = await validationRepository.demander(request);
      notifyValidation('demande', { ...request, id });
      toast({
        title: 'Intervention envoyée pour validation',
        description: `${draft.signataireNom} doit la signer et la valider. L'intervention et la fiche seront enregistrées à sa validation.`,
        className: 'bg-success text-success-foreground',
      });
      setDraft(EMPTY_DRAFT);
      setStep(1);
      setPadKey((value) => value + 1);
      load();
    } catch (failure) {
      toast({ title: 'Envoi impossible', description: describeError(failure, 'InterventionMobiPanel'), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const header = (
    <Card variant="accent">
      <CardHeader>
        <PageHeader icon={<Smartphone />} title="Terminaux MOBI" description="Intervention préventive ou curative sur un point de vente Mobi, avec remplacement du terminal si besoin." />
      </CardHeader>
    </Card>
  );

  if (notInstalled) {
    return <div className="space-y-4">{hideHeader ? null : header}<Card><CardContent className="p-6"><EmptyState compact title="Maintenance MOBI non installée" description="Contactez l'exploitation." /></CardContent></Card></div>;
  }

  // Vue affichée : imposée par l'espace (onglets séparés), sinon le sous-onglet choisi.
  const mode = view === 'all' ? (showPlanning ? tab : 'intervention') : view;

  return (
    <Tabs value={mode} onValueChange={setTab}>
    <div className="space-y-4">
      {hideHeader ? null : header}

      {view === 'all' && showPlanning ? (
        <TabsList className="grid h-auto w-full grid-cols-2">
          <TabsTrigger value="intervention">Interventions</TabsTrigger>
          <TabsTrigger value="planning">Mon planning Terminaux MOBI</TabsTrigger>
        </TabsList>
      ) : null}

      {mode === 'planning' ? (
        <>
          {/* Clic sur une intervention planifiée : la réaliser ou demander une modification (si installé). */}
          <PlanificationMobi technicienId={technicien?.id} onItemOpen={(row) => (demandes ? setPlannedChoice(row) : openPlanned(row))} />
          <MobiTechnicienSuivi history={data.history} demandes={demandes} demandesMissing={demandesMissing} />
          <MobiDemandeDialog
            row={plannedChoice}
            pending={plannedChoice ? pendingDemandes.get(String(plannedChoice.id)) : undefined}
            technicien={technicien}
            repository={demandesRepository}
            onClose={() => setPlannedChoice(null)}
            onRealize={(row) => { setPlannedChoice(null); openPlanned(row); }}
            onCreated={loadDemandes}
          />
        </>
      ) : (
      <>
      {view === 'intervention' ? (
        // Même présentation que « Faire une Maintenance » (20XX) : en-tête (sauf écran déjà titré) puis quatre indicateurs.
        <>
          {hideHeader ? null : (
            <Card variant="accent">
              <CardHeader>
                <PageHeader icon={<ClipboardList />} title="Faire une intervention" description="Saisissez une intervention préventive ou curative sur un point de vente Mobi." />
              </CardHeader>
            </Card>
          )}
          <div className="grid grid-cols-2 gap-2 sm:gap-4 xl:grid-cols-4" data-mobi-indicateurs>
            <KpiStatCard icon={MapPin} label="Points de vente actifs" value={points.length} helper="Points de vente Mobi proposés pour l'intervention." tone="blue" />
            <KpiStatCard icon={Smartphone} label="Terminaux disponibles" value={stock.length} helper="Stock disponible pour un remplacement." tone="violet" />
            <KpiStatCard icon={CalendarClock} label="Interventions planifiées" value={todo.length} helper={`En retard et sur les ${TODO_DAYS} prochains jours.`} tone="emerald" />
            <KpiStatCard icon={ClipboardCheck} label="Interventions récentes" value={data.history.length} helper="Vos dernières interventions MOBI." tone="amber" />
          </div>
        </>
      ) : null}
      {/* Onglet Intervention : pas de liste des interventions planifiées (elles s'ouvrent depuis le planning Terminaux MOBI). */}
      {view === 'intervention' ? null : (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5 text-primary" /> {`Mes interventions planifiées (${todo.length})`}</CardTitle>
          <CardDescription>{`En retard et sur les ${TODO_DAYS} prochains jours.`}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {todo.length === 0 ? <EmptyState compact plain title="Aucune intervention planifiée" /> : todo.map((row) => {
            const etat = planningEtat(row);
            return (
              <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm" data-planning={row.code_point_vente}>
                <div className="min-w-0">
                  <p className="font-medium text-foreground"><span translate="no">{row.code_point_vente}</span> · <span translate="no">{row.agence_nom}</span></p>
                  <p className="text-muted-foreground">
                    <span>{formatDay(row.date_prevue)}</span> · <span>{CRENEAU_LABELS[row.creneau]}</span> · <span>{INTERVENTION_TYPE_LABELS[row.type]}</span>
                  </p>
                  {row.notes ? <p className="text-xs text-muted-foreground">{row.notes}</p> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {awaiting.has(String(row.id)) ? (
                    <StatusBadge tone="warning">En attente de validation</StatusBadge>
                  ) : (
                    <>
                      <StatusBadge tone={PLANNING_ETAT_META[etat].tone}>
                        {etat === PLANNING_ETATS.EN_RETARD ? <AlertTriangle className="mr-1 inline h-3 w-3" /> : null}{PLANNING_ETAT_META[etat].label}
                      </StatusBadge>
                      <Button type="button" size="sm" onClick={() => startPlanned(row)} disabled={saving || draft.planningId === row.id}>
                        <PlayCircle className="mr-1.5 h-4 w-4" /> Réaliser
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
      )}

      {remoteValidation ? <MesDemandesValidation cible="mobi" technicien={technicien} /> : null}

      <Card id="mobi-intervention-form">
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-primary"><Wrench className="h-5 w-5" /> Fiche d'intervention</CardTitle>
              <CardDescription data-mobi-etape={step}>
                {remoteValidation
                  ? `Étape ${step} sur 3 - Préparez l'intervention, signez puis envoyez-la pour validation`
                  : `Étape ${step} sur 3 - Préparez, validez et archivez l'intervention avec signatures`}
              </CardDescription>
            </div>
            {point ? (
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="inline-flex items-center gap-1 rounded-pill border border-primary/20 bg-primary/5 px-3 py-1 font-medium text-primary"><Building2 className="h-3 w-3" /><span translate="no">{point.agenceNom}</span></span>
                <span className="inline-flex items-center gap-1 rounded-pill border border-info/30 bg-info-muted px-3 py-1 font-medium text-info-muted-foreground"><Smartphone className="h-3 w-3" /><span translate="no">{point.codePointVente} · {point.terminalReference}</span></span>
                {step > 1 ? (
                  <span className="inline-flex items-center gap-1 rounded-pill border border-success/30 bg-success-muted px-3 py-1 font-medium text-success-muted-foreground"><ClipboardList className="h-3 w-3" />{INTERVENTION_TYPE_LABELS[draft.type]}</span>
                ) : null}
              </div>
            ) : null}
          </div>
          {planned ? (
            <p className="mt-2 rounded-lg border border-info/30 bg-info-muted px-3 py-2 text-sm text-info-muted-foreground">
              <span>Intervention planifiée</span> : <span translate="no">{planned.code_point_vente}</span> · <span>{CRENEAU_LABELS[planned.creneau]}</span>
            </p>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-5">
          {loading && !points.length ? (
            <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : step === 1 ? (
            <div className="space-y-5" data-mobi-etape-contenu="1">
                {/* Même présentation que « Sélection du Terminal » (onglet 20XX) : panneau avec titre et aide. */}
                <section className="space-y-3 rounded-xl border border-border bg-muted/20 p-3 sm:p-4" aria-labelledby="mobi-selection-point">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><MapPin className="h-4 w-4" aria-hidden="true" /></span>
                    <div className="min-w-0">
                      <h3 id="mobi-selection-point" className="text-base font-semibold text-primary">Sélection du point de vente</h3>
                      <p className="text-xs text-muted-foreground">Choisissez le point de vente concerné par l'intervention.</p>
                    </div>
                  </div>
                  {/* Filtres : région et agence côte à côte, puis le point de vente (liste filtrée, avec recherche). */}
                  {/* Une valeur choisie s'affiche seule : le nom du champ n'apparaît qu'à vide. */}
                  <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)] [&_.combobox-value-prefix]:hidden">
                    <FormField inline label="Région" id="mobi-region">
                      <Combobox
                        options={[{ value: '', label: 'Toutes' }, ...regionOptions]}
                        value={regionFilter}
                        onSelect={(value) => { setRegionFilter(value); setAgenceFilter(''); }}
                        searchPlaceholder="Rechercher une région..."
                        emptyText="Aucune région."
                        disabled={saving}
                      />
                    </FormField>
                    <FormField inline label="Agence" id="mobi-agence">
                      <Combobox
                        options={[{ value: '', label: 'Toutes' }, ...agenceOptions]}
                        value={agenceFilter}
                        onSelect={setAgenceFilter}
                        searchPlaceholder="Rechercher une agence..."
                        emptyText="Aucune agence."
                        disabled={saving}
                      />
                    </FormField>
                  <div className="col-span-2 min-w-0 lg:col-span-1">
                    <FormField inline label="Point de vente" id="mobi-point">
                      <Combobox
                        options={pointOptions}
                        value={draft.pointUid}
                        onSelect={(value) => set({ pointUid: value, planningId: null, remplacer: false, nouveauTerminal: '' })}
                        searchPlaceholder="Code, agence, terminal ou guichetière..."
                        emptyText="Aucun point de vente actif."
                        disabled={saving}
                      />
                    </FormField>
                  </div>
                  </div>
                  {point ? (
                    <div className="grid grid-cols-3 gap-2 text-xs sm:text-sm">
                      <p className="min-w-0"><span className="text-muted-foreground">Agence</span><br /><span className="block truncate font-medium" translate="no">{point.agenceNom}</span></p>
                      <p className="min-w-0"><span className="text-muted-foreground">Terminal en place</span><br /><span className="block truncate font-medium" translate="no">{point.terminalReference}</span></p>
                      <p className="min-w-0"><span className="text-muted-foreground">Guichetière</span><br /><span className="block truncate font-medium" translate="no">{point.guichetiereNom || point.guichetiereMatricule}</span></p>
                    </div>
                  ) : null}
                </section>
                <div className="space-y-1.5">
                  <p className="text-sm font-medium text-foreground">Type d'intervention</p>
                  <Choice
                    label="Type d'intervention"
                    value={draft.type}
                    onChange={(type) => set({ type, codePanne: type === INTERVENTION_TYPES.PREVENTIVE ? '' : draft.codePanne })}
                    options={Object.values(INTERVENTION_TYPES).map((value) => ({ value, label: INTERVENTION_TYPE_LABELS[value] }))}
                    disabled={saving}
                  />
                </div>

              <Separator />

              <div className="space-y-3" data-mobi-historique>
                <div>
                  <h4 className="flex items-center gap-2 text-base font-semibold text-primary"><HistoryIcon className="h-4 w-4" aria-hidden="true" /> 10 dernières interventions</h4>
                  <p className="text-sm text-muted-foreground">
                    {point
                      ? <><span>Historique du point de vente</span> <span translate="no">{point.codePointVente}</span>.</>
                      : "Sélectionnez un point de vente pour afficher l'historique récent des interventions."}
                  </p>
                </div>
                {!point ? (
                  <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">L'historique apparaît dès que vous choisissez un point de vente.</div>
                ) : pointHistory.loading ? (
                  <div className="rounded-lg border p-4 text-sm text-muted-foreground">Chargement des dernières interventions...</div>
                ) : pointHistory.rows.length === 0 ? (
                  <EmptyState compact plain title="Aucune intervention sur ce point de vente" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Terminal</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Panne</TableHead>
                        <TableHead>Technicien</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pointHistory.rows.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell data-label="Date" className="whitespace-nowrap">{formatDateTime(row.date_intervention)}</TableCell>
                          <TableCell data-label="Terminal" translate="no">{row.remplacement ? `${row.terminal_reference} → ${row.nouveau_terminal_reference}` : row.terminal_reference}</TableCell>
                          <TableCell data-label="Type">{INTERVENTION_TYPE_LABELS[row.type]}</TableCell>
                          <TableCell data-label="Panne">{row.panne_libelle || '—'}</TableCell>
                          <TableCell data-label="Technicien" translate="no">{row.technicien_nom || '—'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            </div>
          ) : step === 2 ? (
            <div className="space-y-4" data-mobi-etape-contenu="2">
              <h3 className="text-lg font-medium text-primary">Détails de l'intervention</h3>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">Type d'intervention :</span>
                <span className={`inline-flex items-center rounded-pill px-3 py-1 text-xs font-medium ${draft.type === INTERVENTION_TYPES.CURATIVE ? 'bg-warning-muted text-warning-muted-foreground' : 'bg-success-muted text-success-muted-foreground'}`}>{INTERVENTION_TYPE_LABELS[draft.type]}</span>
                <button type="button" onClick={() => setStep(1)} className="text-xs text-primary underline">Modifier</button>
              </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mobi-panne">Code panne{draft.type === INTERVENTION_TYPES.CURATIVE ? ' *' : ''}</Label>
                  <Combobox
                    id="mobi-panne"
                    options={pannes.map((code) => ({ value: code.code, label: `${code.code} · ${code.libelle}` }))}
                    value={draft.codePanne}
                    onSelect={(value) => set({ codePanne: value })}
                    placeholder={draft.type === INTERVENTION_TYPES.CURATIVE ? 'Choisir la panne constatée' : 'Facultatif'}
                    searchPlaceholder="Rechercher un code..."
                    emptyText="Aucun code panne."
                    disabled={saving}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="mobi-commentaire">Commentaire</Label>
                  <Textarea id="mobi-commentaire" rows={2} value={draft.commentaire} onChange={(event) => set({ commentaire: event.target.value })} placeholder="Constat, opérations réalisées…" disabled={saving} />
                </div>

                <div className="space-y-3 rounded-xl border border-border p-3">
                  <label className="flex items-start gap-3 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 rounded border-input"
                      checked={draft.remplacer}
                      onChange={(event) => set({ remplacer: event.target.checked, nouveauTerminal: '' })}
                      disabled={saving || !point}
                    />
                    <span>
                      <span className="flex items-center gap-1.5 font-medium text-foreground"><Repeat className="h-4 w-4 text-primary" /> Remplacer le terminal</span>
                      <span className="text-muted-foreground">Le point de vente reçoit un terminal du stock disponible ; le terminal en place part au stock défectueux.</span>
                    </span>
                  </label>
                  {draft.remplacer ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="mobi-nouveau">Nouveau terminal *</Label>
                      <Combobox
                        id="mobi-nouveau"
                        options={stock.map((terminal) => ({ value: terminal.reference, label: `${terminal.reference} · ${terminal.modele || 'Sans modèle'}` }))}
                        value={draft.nouveauTerminal}
                        onSelect={(value) => set({ nouveauTerminal: value })}
                        placeholder={stock.length ? 'Choisir dans le stock disponible' : 'Aucun terminal disponible'}
                        searchPlaceholder="Référence ou modèle..."
                        emptyText="Aucun terminal disponible."
                        disabled={saving || !stock.length}
                      />
                      <p className="text-xs text-muted-foreground">{`${stock.length} terminal(aux) disponible(s).`}</p>
                    </div>
                  ) : null}
                </div>
            </div>
          ) : (
            <div className="space-y-5" data-mobi-etape-contenu="3">
              <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-surface-subtle px-4 py-3 shadow-sm">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="inline-flex shrink-0 rounded-pill bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">Étape finale</span>
                  <h3 className="truncate text-base font-semibold tracking-tight text-primary">Validation de l'intervention</h3>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-foreground/80">
                  <div className="rounded-lg border bg-card/90 px-3 py-1.5"><span className="mr-1.5 uppercase tracking-wide text-muted-foreground">Date</span><span className="font-medium">{formatDateTime(new Date().toISOString())}</span></div>
                  <div className="rounded-lg border bg-card/90 px-3 py-1.5"><span className="mr-1.5 uppercase tracking-wide text-muted-foreground">Point de vente</span><span className="font-medium" translate="no">{point?.codePointVente}</span></div>
                </div>
              </div>
                {/* Même présentation que la fiche 20XX : titre et signataire, statut à droite, zone puis aide et « Effacer ». */}
                <div className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm sm:p-5" data-signature="technicien">
                  <SignatureHeader title="Signature du technicien" name={myName} signed={Boolean(draft.signatureTechnicien)} />
                  <SignaturePad key={`tech-${padKey}`} value={draft.signatureTechnicien} onChange={(signatureTechnicien) => set({ signatureTechnicien })} label="Signature : technicien" disabled={saving} bottomActions />
                </div>

                <div className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm sm:p-5" data-signature="agence">
                  {remoteValidation ? (
                    <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                      <div className="min-w-0">
                        <h4 className="font-medium text-primary">Validation par l'agence</h4>
                        <p className="truncate text-sm text-muted-foreground" translate="no">{draft.signataireNom || SIGNATAIRE_LABELS[draft.signataireRole]}</p>
                      </div>
                      <StatusBadge tone="info">À distance</StatusBadge>
                    </div>
                  ) : (
                    <SignatureHeader title="Signature de l'agence" name={draft.signataireNom || SIGNATAIRE_LABELS[draft.signataireRole]} signed={Boolean(draft.signature)} />
                  )}
                  <Choice
                    label="Signataire"
                    value={draft.signataireRole}
                    onChange={(signataireRole) => set({ signataireRole })}
                    options={Object.values(SIGNATAIRES).map((value) => ({ value, label: SIGNATAIRE_LABELS[value] }))}
                    disabled={saving}
                  />
                  <div className="space-y-1">
                    <Label htmlFor="mobi-signataire">Nom du signataire</Label>
                    {/* Non modifiable : le signataire est celui du point de vente (guichetière) ou de son agence (chef). */}
                    <Input id="mobi-signataire" value={draft.signataireNom} readOnly aria-readonly="true" tabIndex={-1} className="cursor-default bg-muted/40" disabled={!point} />
                    <p className="px-1 text-xs text-muted-foreground" data-signataire-aide>
                      {!point
                        ? 'Choisissez d’abord le point de vente : le nom se remplit automatiquement.'
                        : signataireLookup === 'loading'
                          ? 'Recherche du signataire…'
                          : signataireLookup === 'missing'
                            ? (draft.signataireRole === SIGNATAIRES.GUICHETIERE ? 'Aucune guichetière rattachée à ce point de vente : faites compléter sa fiche.' : 'Aucun chef d’agence rattaché à cette agence : faites compléter sa fiche.')
                            : 'Rempli d’après le point de vente.'}
                    </p>
                  </div>
                  {remoteValidation ? (
                    <p className="rounded-lg border border-info/30 bg-info-muted px-3 py-2 text-sm text-info-muted-foreground" data-validation-distance>
                      {draft.signataireRole === SIGNATAIRES.GUICHETIERE
                        ? "La guichetière reçoit l'intervention dans son espace (Mes points de vente Mobi), la signe et la valide. L'intervention, le remplacement éventuel et la fiche sont enregistrés à sa validation."
                        : "Le chef d'agence reçoit l'intervention dans son espace (Planning Maintenance), la signe et la valide. L'intervention, le remplacement éventuel et la fiche sont enregistrés à sa validation."}
                    </p>
                  ) : (
                    <SignaturePad key={padKey} value={draft.signature} onChange={(signature) => set({ signature })} label={`Signature : ${SIGNATAIRE_LABELS[draft.signataireRole]}`} disabled={saving} bottomActions />
                  )}
                </div>
            </div>
          )}
        </CardContent>
        {loading && !points.length ? null : (
          <CardFooter className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {step > 1 ? (
              <Button type="button" variant="outline" onClick={() => setStep(step - 1)} disabled={saving}>← Retour</Button>
            ) : null}
            <div className="flex flex-col items-stretch gap-2 sm:ml-auto sm:flex-row sm:items-center">
              {stepError && point ? <p className="text-sm text-muted-foreground" data-mobi-manque>{stepError}</p> : null}
              {step === 1 ? (
                <Button type="button" onClick={() => setStep(2)} disabled={saving || Boolean(stepError)}>Suivant →</Button>
              ) : step === 2 ? (
                <Button type="button" onClick={() => setStep(3)} disabled={saving || Boolean(stepError)}>Passer aux signatures →</Button>
              ) : (
                <Button type="button" onClick={submit} disabled={saving || Boolean(error)} className="bg-success text-success-foreground hover:bg-success/90">
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ClipboardCheck className="mr-2 h-4 w-4" />}
                  {remoteValidation ? 'Envoyer pour validation' : "Enregistrer l'intervention"}
                </Button>
              )}
            </div>
          </CardFooter>
        )}
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" /> {`Mes interventions MOBI (${data.history.length})`}</CardTitle>
          <CardDescription>{`Sur les ${HISTORY_DAYS} derniers jours.`}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.history.length === 0 ? <EmptyState compact plain title="Aucune intervention MOBI récente" /> : data.history.map((row) => (
            <div key={row.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-border p-3 text-sm" data-intervention={row.id}>
              <div className="min-w-0">
                <p className="font-medium text-foreground"><span translate="no">{row.code_point_vente}</span> · <span translate="no">{row.agence_nom}</span></p>
                <p className="text-muted-foreground">
                  {row.remplacement
                    ? <><span>Remplacement</span> : <span translate="no">{row.terminal_reference}</span> → <span translate="no">{row.nouveau_terminal_reference}</span></>
                    : <><span>Terminal</span> <span translate="no">{row.terminal_reference}</span></>}
                  {row.panne_libelle ? <> · {row.panne_libelle}</> : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  <span>{formatDateTime(row.date_intervention)}</span> · <span>Signé par</span> <span translate="no">{row.signataire_nom}</span> · <span>{SIGNATAIRE_LABELS[row.signataire_role]}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <StatusBadge tone={row.type === INTERVENTION_TYPES.CURATIVE ? 'warning' : 'info'}>{INTERVENTION_TYPE_LABELS[row.type]}</StatusBadge>
                {row.remplacement ? <StatusBadge tone="primary">Remplacement</StatusBadge> : null}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
      </>
      )}
    </div>
    </Tabs>
  );
};

export default InterventionMobiPanel;
