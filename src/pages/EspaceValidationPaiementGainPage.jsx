import { useCallback, useEffect, useMemo, useState } from 'react';
import { describeError } from '@/lib/errors';
import SpaceShell from '@/components/SpaceShell';
import PageHeader from '@/components/ui/page-header';
import { useNavigate } from 'react-router-dom';
import { usePageState } from '@/hooks/usePageState';
import { motion } from 'framer-motion';
import { rowEntrance } from '@/lib/rowEntrance';
import {
  CheckCircle2,
  ClipboardList,
  Clock3,
  FileText,
  Loader2,
  BarChart2,
  Search,
  ShieldCheck,
  Wrench,
  XCircle,
  CalendarRange,
  Smartphone,
} from 'lucide-react';
import MonPlanningTechnicien from '@/components/planning/MonPlanningTechnicien';
import TerminauxMobiSupervision from '@/components/mobi/TerminauxMobiSupervision';
import StatusBadge from '@/components/ui/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import EmptyState from '@/components/ui/empty-state';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { useActivityTracker } from '@/hooks/useActivityTracker';
import { useSessionTimeout } from '@/hooks/useSessionTimeout';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import EditProfileDialog from '@/components/EditProfileDialog';
import ForgotPasswordDialog from '@/components/ForgotPasswordDialog';
import SpaceLoginCard from '@/components/SpaceLoginCard';
import NotificationBell from '@/components/NotificationBell';
import NotifEnableBanner from '@/components/NotifEnableBanner';
import { useSpaceNotifications, clearNotifWatch } from '@/hooks/useSpaceNotifications';
import { logAudit, AUDIT_ACTIONS, AUDIT_ENTITIES } from '@/lib/auditLog';
import RegionalMaintenanceSection from '@/components/directeur_regional/RegionalMaintenanceSection';
import RegionalPointageSection from '@/components/directeur_regional/RegionalPointageSection';
import CcopePage from '@/pages/exploitation/CcopePage';
import { useFeature } from '@/hooks/useFeatureFlags';
import { supabase } from '@/lib/supabaseClient';
import {
  canValidatorHandleRequest,
  DEMANDE_STATUSES,
  formatCurrency,
  formatDisplayDate,
  formatDisplayDateTime,
  getEffectiveDemandeStatus,
  getEffectiveWorkflowStage,
  getStatusTone,
  getWorkflowStageLabel,
  isValidatorAssignedToDemande,
  VALIDATOR_FUNCTIONS,
  WORKFLOW_STAGES,
} from '@/lib/paiementGainUtils';
import { buildFullName, recordPaiementGainEvent } from '@/lib/paiementGainService';
import {
  APP_SPACE_TAB_SETTINGS_KEY,
  buildDefaultAppSpaceTabFunctionalities,
  getFirstEnabledAppSpaceTab,
  isAppSpaceTabEnabled,
  normalizeAppSpaceTabFunctionalities,
} from '@/lib/exploitationProfiles';
import { userPlace } from '@/lib/userPlace';
import { isSupabaseAuthError } from '@/lib/guichetiereSpace';

const SPACE_CONFIGS = {
  regional: {
    storageKey: 'pmuValidationGainAuth',
    spaceTitle: 'Espace Directeur régional',
    loginDescription: 'Connectez-vous avec le profil directeur régional créé dans l’espace Exploitation.',
    expectedFunction: VALIDATOR_FUNCTIONS.REGIONAL,
    fallbackInitials: 'DR',
    roleLabel: 'Directeur régional',
  },
  general: {
    storageKey: 'pmuDirecteurGeneralAuth',
    spaceTitle: 'Espace Directeur général',
    loginDescription: 'Connectez-vous avec le profil directeur général créé dans l’espace Exploitation.',
    expectedFunction: VALIDATOR_FUNCTIONS.GENERAL,
    fallbackInitials: 'DG',
    roleLabel: 'Directeur général',
  },
};

const getStoredValidatorForSpace = (storageKey, expectedFunction) => {
  try {
    const storedAuth = JSON.parse(localStorage.getItem(storageKey) || '{}');
    if (storedAuth?.userData?.fonction === expectedFunction) {
      return storedAuth.userData;
    }
  } catch (error) {
    console.error('Impossible de lire la session validateur :', error);
  }

  return null;
};

const LoginPage = ({ onLogin, spaceConfig }) => {
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isForgotOpen, setIsForgotOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!email || !password) {
      toast({
        title: 'Erreur',
        description: 'Veuillez renseigner l’email et le mot de passe.',
        variant: 'destructive',
      });
      return;
    }

    setIsLoading(true);

    // 1) Auth Supabase (vrai mot de passe hashé)
    const normalizedEmail = email.trim().toLowerCase();
    const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });
    if (authErr || !authData?.user) {
      toast({
        title: 'Connexion impossible',
        description: authErr?.message?.includes('Invalid login credentials')
          ? 'Email ou mot de passe incorrect.'
          : (authErr?.message ?? 'Identifiants invalides.'),
        variant: 'destructive',
      });
      setIsLoading(false);
      return;
    }

    await finishLogin(authData);
  };

  /** Suite commune au mot de passe et à l'empreinte / au visage : fiche, fonction, statut. */
  const finishLogin = async (authData) => {
    setIsLoading(true);
    // 2) Récupérer la fiche validateur liée + vérifier fonction + statut
    const { data, error } = await supabase
      .from('validateurs_paiement_gain')
      .select('*')
      .eq('auth_user_id', authData.user.id)
      .eq('fonction', spaceConfig.expectedFunction)
      .eq('statut', 'Actif')
      .maybeSingle();

    if (error || !data) {
      await supabase.auth.signOut();
      toast({
        title: 'Accès refusé',
        description: error
          ? describeError(error, 'EspaceValidationPaiementGainPage')
          : `Votre compte n'est pas lié à un profil "${spaceConfig.expectedFunction}" actif.`,
        variant: 'destructive',
      });
      setIsLoading(false);
      return;
    }

    onLogin(data);
    toast({
      title: 'Connexion réussie',
      description: `Bienvenue ${data.prenom} ${data.nom}.`,
      className: 'bg-success text-success-foreground',
    });
    setIsLoading(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      className="flex min-h-[calc(100vh-220px)] items-center justify-center"
    >
      <SpaceLoginCard
        title={spaceConfig.spaceTitle}
        description={spaceConfig.loginDescription}
        icon={<ShieldCheck />}
        identifier={email}
        onIdentifierChange={setEmail}
        identifierLabel="Email"
        identifierPlaceholder="email@exemple.com"
        identifierType="email"
        password={password}
        onPasswordChange={setPassword}
        isLoading={isLoading}
        onSubmit={handleSubmit}
        onForgotPassword={() => setIsForgotOpen(true)}
        passkey={{ spaceKey: spaceConfig.expectedFunction === VALIDATOR_FUNCTIONS.GENERAL ? 'espace-directeur-general' : 'espace-directeur-regional', onSignedIn: (data) => finishLogin(data) }}
      />
      <ForgotPasswordDialog open={isForgotOpen} onOpenChange={setIsForgotOpen} defaultEmail={email} />
    </motion.div>
  );
};

const EspaceValidationPaiementGainPage = ({ spaceMode = 'regional' }) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const spaceConfig = SPACE_CONFIGS[spaceMode] || SPACE_CONFIGS.regional;
  const spaceLsKey = spaceMode === 'general' ? 'directeur-general' : 'directeur-regional';
  const [validator, setValidator] = useState(() =>
    getStoredValidatorForSpace(spaceConfig.storageKey, spaceConfig.expectedFunction)
  );
  const [activeSection, setActiveSection] = usePageState(spaceLsKey, 'activeSection', 'paiement');
  const [demandes, setDemandes] = useState([]);
  const [events, setEvents] = useState([]);
  const [selectedDemandeId, setSelectedDemandeId] = useState(null);
  const [pendingSearchTerm, setPendingSearchTerm] = usePageState(spaceLsKey, 'pendingSearch', '');
  const [historySearchTerm, setHistorySearchTerm] = usePageState(spaceLsKey, 'historySearch', '');
  const [actionComment, setActionComment] = useState('');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isProfileDialogOpen, setIsProfileDialogOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [spaceTabFunctionalities, setSpaceTabFunctionalities] = useState(() => {
    try {
      return normalizeAppSpaceTabFunctionalities(
        JSON.parse(localStorage.getItem(APP_SPACE_TAB_SETTINGS_KEY) || '{}')
      );
    } catch (error) {
      return buildDefaultAppSpaceTabFunctionalities();
    }
  });
  const currentSpaceKey =
    spaceConfig.expectedFunction === VALIDATOR_FUNCTIONS.GENERAL
      ? 'espace-directeur-general'
      : 'espace-directeur-regional';

  useActivityTracker({
    spaceKey: currentSpaceKey,
    isAuthenticated: Boolean(validator),
    identity: validator,
  });

  // Déconnexion automatique après inactivité (durée : Paramètres > session).
  useSessionTimeout(null, () => handleLogout(), spaceConfig.storageKey, { enabled: Boolean(validator) });

  useEffect(() => {
    const storedValidator = getStoredValidatorForSpace(
      spaceConfig.storageKey,
      spaceConfig.expectedFunction
    );

    setValidator(storedValidator);
    setDemandes([]);
    setEvents([]);
    setSelectedDemandeId(null);
    setActionComment('');
  }, [spaceConfig.expectedFunction, spaceConfig.storageKey]);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!validator?.id) return;

    if (!silent) setIsLoading(true);

    const [{ data: demandesData, error: demandesError }, { data: eventsData, error: eventsError }] = await Promise.all([
      supabase.from('demandes_paiement_gain').select('*').order('updated_at', { ascending: false }),
      supabase.from('paiement_gain_workflow_events').select('*').order('created_at', { ascending: false }),
    ]);

    if (demandesError) {
      setDemandes([]);
      if (!isSupabaseAuthError(demandesError)) {
        toast({
          title: 'Erreur chargement demandes',
          description: describeError(demandesError, 'EspaceValidationPaiementGainPage'),
          variant: 'destructive',
        });
      }
    } else {
      setDemandes(demandesData || []);
    }

    if (eventsError) {
      setEvents([]);
      if (isSupabaseAuthError(eventsError)) {
        setIsLoading(false);
        return;
      }
      toast({
        title: 'Erreur chargement historique',
        description: describeError(eventsError, 'EspaceValidationPaiementGainPage'),
        variant: 'destructive',
      });
    } else {
      setEvents(eventsData || []);
    }

    setIsLoading(false);
  }, [toast, validator?.id]);

  useLiveRefresh(
    'validation-gain',
    [{ key: 'demandes', tables: ['demandes_paiement_gain'], load: ({ first }) => loadData({ silent: !first }) }],
    { enabled: Boolean(validator?.id), resetKey: validator?.id },
  );

  useEffect(() => {
    const handleSpaceTabsUpdated = (event) => {
      const normalizedSettings = normalizeAppSpaceTabFunctionalities(event.detail);
      setSpaceTabFunctionalities(normalizedSettings);
      localStorage.setItem(APP_SPACE_TAB_SETTINGS_KEY, JSON.stringify(normalizedSettings));
    };

    window.addEventListener('app-space-tabs-updated', handleSpaceTabsUpdated);
    return () => window.removeEventListener('app-space-tabs-updated', handleSpaceTabsUpdated);
  }, []);

  const pendingDemandes = useMemo(
    () =>
      demandes
        .filter((demande) => canValidatorHandleRequest(demande, validator))
        .filter((demande) =>
          [
            demande.codeDemande,
            demande.nomGagnant,
            demande.prenomGagnant,
            demande.numeroTicketGagnant,
            demande.agenceOrigineNom,
          ].some((value) => String(value ?? '').toLowerCase().includes(pendingSearchTerm.toLowerCase()))
        ),
    [demandes, pendingSearchTerm, validator]
  );

  const assignedDemandes = useMemo(() => {
    if (!validator) return [];
    return demandes.filter((demande) => isValidatorAssignedToDemande(demande, validator));
  }, [demandes, validator]);

  const historyDemandes = useMemo(
    () =>
      assignedDemandes.filter((demande) =>
        [
          demande.codeDemande,
          demande.nomGagnant,
          demande.prenomGagnant,
          demande.numeroTicketGagnant,
          getEffectiveDemandeStatus(demande),
          demande.agenceOrigineNom,
        ].some((value) => String(value ?? '').toLowerCase().includes(historySearchTerm.toLowerCase()))
      ),
    [assignedDemandes, historySearchTerm]
  );

  useEffect(() => {
    const fallbackDemandeId = pendingDemandes[0]?.id || historyDemandes[0]?.id || null;

    if (!selectedDemandeId && fallbackDemandeId) {
      setSelectedDemandeId(fallbackDemandeId);
      return;
    }

    const stillExists = assignedDemandes.some((demande) => String(demande.id) === String(selectedDemandeId));
    if (selectedDemandeId && !stillExists) {
      setSelectedDemandeId(fallbackDemandeId);
    }
  }, [assignedDemandes, historyDemandes, pendingDemandes, selectedDemandeId]);

  const selectedDemande =
    assignedDemandes.find((demande) => String(demande.id) === String(selectedDemandeId)) ||
    pendingDemandes[0] ||
    historyDemandes[0] ||
    null;

  const isSelectedDemandeActionable = selectedDemande
    ? canValidatorHandleRequest(selectedDemande, validator)
    : false;

  const selectedDemandeEvents = useMemo(
    () =>
      events
        .filter((event) => String(event.demandeId ?? '') === String(selectedDemande?.id ?? ''))
        .sort((firstEvent, secondEvent) => new Date(secondEvent.created_at) - new Date(firstEvent.created_at)),
    [events, selectedDemande?.id]
  );

  const handledCount = useMemo(() => {
    if (!validator) return 0;
    return events.filter((event) => String(event.actorId ?? '') === String(validator.id)).length;
  }, [events, validator]);

  const isRegionalProfile =
    validator?.fonction === VALIDATOR_FUNCTIONS.REGIONAL && Boolean(validator?.regionAssignee);
  const isGeneralProfile = validator?.fonction === VALIDATOR_FUNCTIONS.GENERAL;
  const regionalFixedRegion = spaceMode === 'regional' ? (validator?.regionAssignee || null) : null;

  const { notifications: spaceNotifications, totalCount: spaceNotifCount, refresh: refreshSpaceNotifs } = useSpaceNotifications({
    spaceKey: currentSpaceKey,
    enabled: Boolean(validator),
    context: { validatorId: validator?.id, regionNom: validator?.regionAssignee },
  });

  // Identité pour la cloche + l'abonnement push (ciblage par rôle directeur).
  const notifReader = {
    id: validator?.id,
    role: currentSpaceKey === 'espace-directeur-general' ? 'directeur_general' : 'directeur_regional',
    nom: [validator?.prenom, validator?.nom].filter(Boolean).join(' '),
    agence: null,
    region: validator?.regionAssignee || null,
  };

  const handleLogin = (userData) => {
    setValidator(userData);
    localStorage.setItem(spaceConfig.storageKey, JSON.stringify({ isAuthenticated: true, userData }));
  };

  const handleLogout = async () => {
    try { await supabase.auth.signOut(); } catch {}
    setValidator(null);
    setDemandes([]);
    setEvents([]);
    setActiveSection('paiement');
    clearNotifWatch(currentSpaceKey);
    localStorage.removeItem(spaceConfig.storageKey);
    navigate('/');
  };

  // Restauration auto : session Supabase Auth valide → on re-fetch le validateur
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (cancelled) return;
      // Validateur mémorisé sans session : les actions seraient refusées par la base.
      if (validator && !session && !error && navigator.onLine) {
        localStorage.removeItem(spaceConfig.storageKey);
        setValidator(null);
        return;
      }
      if (validator || !session?.user) return;
      const { data: v } = await supabase
        .from('validateurs_paiement_gain')
        .select('*')
        .eq('auth_user_id', session.user.id)
        .eq('fonction', spaceConfig.expectedFunction)
        .eq('statut', 'Actif')
        .maybeSingle();
      if (cancelled) return;
      if (v) {
        setValidator(v);
        try { localStorage.setItem(spaceConfig.storageKey, JSON.stringify({ userData: v })); } catch {}
      } else {
        await supabase.auth.signOut();
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDecision = async (decision) => {
    if (!selectedDemande || !validator) return;

    setIsActionLoading(true);

    const statusBefore = selectedDemande.statutGlobal;
    let nextStatus = DEMANDE_STATUSES.REJECTED;
    let nextStage = WORKFLOW_STAGES.DONE;
    let nextStepLabel = 'workflow';
    const updates = {
      commentaireDerniereAction: actionComment.trim() || null,
    };

    if (decision === 'approve') {
      if (validator.fonction === VALIDATOR_FUNCTIONS.REGIONAL) {
        updates.dateValidationDirecteurRegional = new Date().toISOString();
        const requiresGeneralValidation =
          Number(selectedDemande.montantGain) >= 50000000 ||
          String(selectedDemande.circuitValidation ?? '').includes(VALIDATOR_FUNCTIONS.GENERAL);

        nextStatus = requiresGeneralValidation
          ? DEMANDE_STATUSES.PENDING_GENERAL
          : DEMANDE_STATUSES.PENDING_EXPLOITATION;
        nextStage = requiresGeneralValidation
          ? WORKFLOW_STAGES.GENERAL
          : WORKFLOW_STAGES.EXPLOITATION;
        nextStepLabel = requiresGeneralValidation ? 'directeur général' : 'Exploitation';
      } else {
        updates.dateValidationDirecteurGeneral = new Date().toISOString();
        nextStatus = DEMANDE_STATUSES.PENDING_EXPLOITATION;
        nextStage = WORKFLOW_STAGES.EXPLOITATION;
        nextStepLabel = 'Exploitation';
      }
    }

    updates.statutGlobal = nextStatus;
    updates.niveauValidationCourant = nextStage;

    const { error: updateError } = await supabase
      .from('demandes_paiement_gain')
      .update(updates)
      .eq('id', selectedDemande.id);

    if (updateError) {
      toast({
        title: 'Action impossible',
        description: describeError(updateError, 'EspaceValidationPaiementGainPage'),
        variant: 'destructive',
      });
      setIsActionLoading(false);
      return;
    }

    const actorName = buildFullName(validator.prenom, validator.nom);
    logAudit({
      space: currentSpaceKey,
      actorId: validator.id,
      actorName,
      actorRole: validator.fonction,
      action: decision === 'approve' ? AUDIT_ACTIONS.VALIDATE : AUDIT_ACTIONS.REFUSE,
      entity: AUDIT_ENTITIES.PAIEMENT_GAIN,
      entityId: selectedDemande.id,
      entityLabel: selectedDemande.codeDemande,
      details: {
        montant: selectedDemande.montantGain,
        de: statusBefore,
        vers: nextStatus,
        commentaire: updates.commentaireDerniereAction,
      },
    });
    await recordPaiementGainEvent({
      demandeId: selectedDemande.id,
      codeDemande: selectedDemande.codeDemande,
      actionType: decision === 'approve' ? 'validation' : 'rejet',
      actorType:
        validator.fonction === VALIDATOR_FUNCTIONS.REGIONAL ? WORKFLOW_STAGES.REGIONAL : WORKFLOW_STAGES.GENERAL,
      actorId: validator.id,
      actorName,
      actorFunction: validator.fonction,
      statusBefore,
      statusAfter: nextStatus,
      commentaire: actionComment.trim() || null,
    });

    toast({
      title: decision === 'approve' ? 'Demande validée' : 'Demande refusée',
      description:
        decision === 'approve'
          ? `La demande a été transmise au ${nextStepLabel}.`
          : 'La demande a été refusée et clôturée.',
      className: decision === 'approve' ? 'bg-success text-success-foreground' : 'bg-destructive text-destructive-foreground',
    });

    setActionComment('');
    await loadData();
    setIsActionLoading(false);
  };

  const renderDemandeDetailsSections = (demande) => (
    <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border bg-background/70 p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Montant</p>
          <p className="mt-1 text-lg font-semibold">{formatCurrency(demande.montantGain)}</p>
        </div>
        <div className="rounded-xl border bg-background/70 p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Procédure</p>
          <p className="mt-1 font-medium">{demande.procedureResume || 'N/A'}</p>
        </div>
        <div className="rounded-xl border bg-background/70 p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Lieu de paiement</p>
          <p className="mt-1 font-medium">{demande.lieuPaiement || 'N/A'}</p>
        </div>
        <div className="rounded-xl border bg-background/70 p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Agence d’origine</p>
          <p className="mt-1 font-medium">{demande.agenceOrigineNom || 'N/A'}</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg text-primary">Informations du gagnant</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <p><span className="font-medium">Nom :</span> {demande.nomGagnant || 'N/A'}</p>
            <p><span className="font-medium">Prénom :</span> {demande.prenomGagnant || 'N/A'}</p>
            <p><span className="font-medium">Secteur :</span> {demande.secteurResidence || 'N/A'}</p>
            <p><span className="font-medium">Province :</span> {demande.provinceResidence || 'N/A'}</p>
            <p><span className="font-medium">Région souhaitée :</span> {demande.directeurRegionalRegion || 'N/A'}</p>
            <p><span className="font-medium">Agence souhaitée :</span> {demande.localitePaiementSouhaitee || 'N/A'}</p>
            <p><span className="font-medium">Pièce d’identité :</span> {demande.numeroPieceIdentite || 'N/A'}</p>
            <p><span className="font-medium">Autorité :</span> {demande.autoritePieceIdentite || 'N/A'}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg text-primary">Informations de course et ticket</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <p><span className="font-medium">Numéro de course :</span> {demande.numeroCourse || 'N/A'}</p>
            <p><span className="font-medium">Type de pari :</span> {demande.typePari || 'N/A'}</p>
            <p><span className="font-medium">Date de réunion :</span> {formatDisplayDate(demande.dateReunionCourse)}</p>
            <p><span className="font-medium">Date de course :</span> {formatDisplayDate(demande.dateCourse)}</p>
            <p><span className="font-medium">Ticket gagnant :</span> {demande.numeroTicketGagnant || 'N/A'}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg text-primary">Pièce d’identité et paiement</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <p><span className="font-medium">Numéro de pièce :</span> {demande.numeroPieceIdentite || 'N/A'}</p>
            <p><span className="font-medium">Date d’établissement :</span> {formatDisplayDate(demande.dateEtablissementPiece)}</p>
            <p><span className="font-medium">Autorité :</span> {demande.autoritePieceIdentite || 'N/A'}</p>
            <p><span className="font-medium">Mode de paiement :</span> {demande.modePaiement || 'N/A'}</p>
            <p><span className="font-medium">Lieu de paiement :</span> {demande.lieuPaiement || 'N/A'}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg text-primary">Agences et validation</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <p><span className="font-medium">Chef d’agence :</span> {demande.chefAgenceNom || 'N/A'}</p>
            <p><span className="font-medium">Agence source :</span> {demande.agenceOrigineNom || 'N/A'}</p>
            <p><span className="font-medium">Code PDV source :</span> {demande.agenceOrigineCodePDV || 'N/A'}</p>
            <p><span className="font-medium">Agence de paiement :</span> {demande.agencePaiementNom || 'Non attribuée'}</p>
            <p><span className="font-medium">Code PDV paiement :</span> {demande.agencePaiementCodePDV || 'N/A'}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg text-primary">Dates de validation</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm md:grid-cols-2 xl:grid-cols-3">
          <p><span className="font-medium">Validation chef d’agence :</span> {formatDisplayDateTime(demande.dateValidationChef)}</p>
          <p><span className="font-medium">Validation directeur régional :</span> {formatDisplayDateTime(demande.dateValidationDirecteurRegional)}</p>
          <p><span className="font-medium">Validation directeur général :</span> {formatDisplayDateTime(demande.dateValidationDirecteurGeneral)}</p>
          <p><span className="font-medium">Autorisation exploitation :</span> {formatDisplayDateTime(demande.dateAutorisationExploitation)}</p>
          <p><span className="font-medium">Paiement final :</span> {formatDisplayDateTime(demande.datePaiementFinal)}</p>
        </CardContent>
      </Card>

      {demande.photoPieceUrl && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg text-primary">Pièce d’identité jointe</CardTitle>
          </CardHeader>
          <CardContent>
            <img
              src={demande.photoPieceUrl}
              alt="Pièce d’identité"
              className="max-h-80 rounded-xl border object-contain"
            />
          </CardContent>
        </Card>
      )}
    </>
  );

  const renderWorkflowEvents = (workflowEvents) => {
    if (workflowEvents.length === 0) {
      return <p className="text-sm text-muted-foreground">Aucun événement enregistré pour cette demande.</p>;
    }

    return (
      <div className="space-y-3">
        {workflowEvents.map((event) => (
          <div key={event.id} className="rounded-xl border bg-background/70 p-4 text-sm">
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="font-medium">{event.actionType}</p>
                <p className="text-muted-foreground">
                  {event.actorName} {event.actorFunction ? `• ${event.actorFunction}` : ''}
                </p>
              </div>
              <p className="text-xs text-muted-foreground">{formatDisplayDateTime(event.created_at)}</p>
            </div>
            <p className="mt-2 text-muted-foreground">
              {event.statusBefore || 'N/A'} {' -> '} {event.statusAfter || 'N/A'}
            </p>
            {event.commentaire ? <p className="mt-2">{event.commentaire}</p> : null}
          </div>
        ))}
      </div>
    );
  };

  const renderPaymentSection = () => (
    <div className="space-y-6">
      <Card variant="accent">
        <CardHeader>
          <PageHeader
            icon={<ShieldCheck />}
            title={spaceConfig.spaceTitle}
            description="Validez les demandes d’autorisation de paiement selon votre niveau hiérarchique."
          />
        </CardHeader>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <KpiStatCard
          icon={Clock3}
          label="Demandes à traiter"
          value={pendingDemandes.length}
          helper="Demandes en attente de décision sur votre périmètre."
          tone="amber"
        />
        <KpiStatCard
          icon={FileText}
          label="Demandes suivies"
          value={assignedDemandes.length}
          helper="Demandes entrant dans votre circuit de validation."
          tone="primary"
        />
        <KpiStatCard
          icon={CheckCircle2}
          label="Actions enregistrées"
          value={handledCount}
          helper="Actions de validation ou de refus déjà traitées."
          tone="emerald"
        />
      </div>

      <Tabs defaultValue="pending" className="space-y-6">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="pending">Demandes à valider</TabsTrigger>
          <TabsTrigger value="history">Historique</TabsTrigger>
        </TabsList>

        <TabsContent value="pending" className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <CardTitle className="text-2xl text-primary">File de validation</CardTitle>
                  <CardDescription>
                    Les demandes ci-dessous attendent votre validation avant transmission à l’Exploitation.
                  </CardDescription>
                </div>
                <div className="relative w-full lg:max-w-md">
                  <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={pendingSearchTerm}
                    onChange={(event) => setPendingSearchTerm(event.target.value)}
                    placeholder="Rechercher une demande..."
                    className="pl-10"
                    disabled={isLoading}
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {isLoading && demandes.length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">Chargement des demandes...</p>
              ) : (
                <Table className="min-w-max">
                  <TableCaption>
                    {pendingDemandes.length === 0
                      ? 'Aucune demande ne vous est actuellement affectée.'
                      : `${pendingDemandes.length} demande(s) en attente de votre validation.`}
                  </TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Code</TableHead>
                      <TableHead>Gagnant</TableHead>
                      <TableHead>Montant</TableHead>
                      <TableHead>Agence source</TableHead>
                      <TableHead>Statut</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pendingDemandes.map((demande, index) => (
                      <motion.tr
                        key={demande.id}
                        {...rowEntrance(index, { y: 12, step: 0.03 })}
                        className={`cursor-pointer transition-colors hover:bg-primary/5 ${
                          String(selectedDemandeId) === String(demande.id) ? 'bg-primary/5' : ''
                        }`}
                        onClick={() => setSelectedDemandeId(demande.id)}
                      >
                        <TableCell className="font-medium">{demande.codeDemande}</TableCell>
                        <TableCell>
                          {demande.prenomGagnant || '-'} {demande.nomGagnant || ''}
                        </TableCell>
                        <TableCell>{formatCurrency(demande.montantGain)}</TableCell>
                        <TableCell>{demande.agenceOrigineNom || 'N/A'}</TableCell>
                        <TableCell>
                          <StatusBadge tone={getStatusTone(getEffectiveDemandeStatus(demande))}>
                            {getEffectiveDemandeStatus(demande)}
                          </StatusBadge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelectedDemandeId(demande.id);
                            }}
                          >
                            Examiner
                          </Button>
                        </TableCell>
                      </motion.tr>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {selectedDemande && isSelectedDemandeActionable && (
            <Card>
              <CardHeader>
                <CardTitle className="text-2xl text-primary">Détail de la demande {selectedDemande.codeDemande}</CardTitle>
                <CardDescription>
                  Étape en cours : {getWorkflowStageLabel(getEffectiveWorkflowStage(selectedDemande))}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {renderDemandeDetailsSections(selectedDemande)}

                <div className="space-y-2">
                  <Label htmlFor="validator-comment">Commentaire de décision</Label>
                  <Textarea
                    id="validator-comment"
                    rows={4}
                    value={actionComment}
                    onChange={(event) => setActionComment(event.target.value)}
                    placeholder="Ajoutez un commentaire de validation ou de refus si nécessaire."
                    disabled={isActionLoading}
                  />
                </div>

                <div className="flex flex-wrap gap-3">
                  <Button
                    onClick={() => handleDecision('approve')}
                    disabled={isActionLoading}
                    className="bg-success text-success-foreground hover:bg-success/90"
                  >
                    {isActionLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                    Valider la demande
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() => handleDecision('reject')}
                    disabled={isActionLoading}
                  >
                    {isActionLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <XCircle className="mr-2 h-4 w-4" />}
                    Refuser la demande
                  </Button>
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg text-primary">Historique du workflow</CardTitle>
                  </CardHeader>
                  <CardContent>{renderWorkflowEvents(selectedDemandeEvents)}</CardContent>
                </Card>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="history" className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <CardTitle className="text-2xl text-primary">Historique des demandes suivies</CardTitle>
                  <CardDescription>
                    Retrouvez les demandes qui vous sont affectées et leur progression globale dans le circuit.
                  </CardDescription>
                </div>
                <div className="relative w-full lg:max-w-md">
                  <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={historySearchTerm}
                    onChange={(event) => setHistorySearchTerm(event.target.value)}
                    placeholder="Rechercher dans l’historique..."
                    className="pl-10"
                    disabled={isLoading}
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table className="min-w-max">
                <TableCaption>
                  {historyDemandes.length === 0
                    ? 'Aucune demande historique trouvée.'
                    : `${historyDemandes.length} demande(s) associée(s) à votre profil.`}
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Gagnant</TableHead>
                    <TableHead>Montant</TableHead>
                    <TableHead>Étape courante</TableHead>
                    <TableHead>Statut global</TableHead>
                    <TableHead>Mise à jour</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historyDemandes.map((demande, index) => (
                    <motion.tr
                      key={demande.id}
                      {...rowEntrance(index, { y: 12, step: 0.03 })}
                      className={`cursor-pointer transition-colors hover:bg-primary/5 ${
                        String(selectedDemandeId) === String(demande.id) ? 'bg-primary/5' : ''
                      }`}
                      onClick={() => setSelectedDemandeId(demande.id)}
                    >
                      <TableCell className="font-medium">{demande.codeDemande}</TableCell>
                      <TableCell>
                        {demande.prenomGagnant || '-'} {demande.nomGagnant || ''}
                      </TableCell>
                      <TableCell>{formatCurrency(demande.montantGain)}</TableCell>
                      <TableCell>{getWorkflowStageLabel(getEffectiveWorkflowStage(demande))}</TableCell>
                      <TableCell>
                        <StatusBadge tone={getStatusTone(getEffectiveDemandeStatus(demande))}>
                          {getEffectiveDemandeStatus(demande)}
                        </StatusBadge>
                      </TableCell>
                      <TableCell>{formatDisplayDateTime(demande.updated_at)}</TableCell>
                    </motion.tr>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {selectedDemande && (
            <Card>
              <CardHeader>
                <CardTitle className="text-2xl text-primary">Détail de la demande {selectedDemande.codeDemande}</CardTitle>
                <CardDescription>
                  Étape en cours : {getWorkflowStageLabel(getEffectiveWorkflowStage(selectedDemande))}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {renderDemandeDetailsSections(selectedDemande)}

                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg text-primary">Historique du workflow</CardTitle>
                  </CardHeader>
                  <CardContent>{renderWorkflowEvents(selectedDemandeEvents)}</CardContent>
                </Card>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );

  const renderUnavailableRegionalSection = (title, description) => (
    <Card>
      <CardHeader>
        <CardTitle className="text-2xl text-primary">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
    </Card>
  );

  const renderCurrentSection = () => {
    if (activeSection === 'planning-maintenance') {
      if (spaceConfig.expectedFunction === VALIDATOR_FUNCTIONS.GENERAL) {
        return <MonPlanningTechnicien perimetre={{ kind: 'tout' }} />;
      }
      return isRegionalProfile ? (
        <MonPlanningTechnicien perimetre={{ kind: 'region', value: validator.regionAssignee }} />
      ) : (
        renderUnavailableRegionalSection(
          'Planning Maintenance',
          'Cette vue est réservée aux directeurs régionaux disposant d’une région assignée.'
        )
      );
    }

    if (activeSection === 'mobi') {
      if (spaceConfig.expectedFunction === VALIDATOR_FUNCTIONS.GENERAL) {
        return <TerminauxMobiSupervision perimetre={{ kind: 'tout' }} spaceKey={currentSpaceKey} profile={validator?.appSpaceProfile} />;
      }
      return isRegionalProfile ? (
        <TerminauxMobiSupervision perimetre={{ kind: 'region', value: validator.regionAssignee }} spaceKey={currentSpaceKey} profile={validator?.appSpaceProfile} />
      ) : (
        renderUnavailableRegionalSection(
          'Terminaux MOBI',
          'Cette vue est réservée aux directeurs régionaux disposant d’une région assignée.'
        )
      );
    }

    if (activeSection === 'maintenance') {
      if (spaceConfig.expectedFunction === VALIDATOR_FUNCTIONS.GENERAL) {
        return <RegionalMaintenanceSection allowAllRegions viewerLabel="directeur général" />;
      }

      return isRegionalProfile ? (
        <RegionalMaintenanceSection regionName={validator.regionAssignee} viewerLabel="directeur régional" />
      ) : (
        renderUnavailableRegionalSection(
          'Terminaux 20XX',
          'Cette vue est réservée aux directeurs régionaux disposant d’une région assignée.'
        )
      );
    }

    if (activeSection === "pointage") {
      if (spaceConfig.expectedFunction === VALIDATOR_FUNCTIONS.GENERAL) {
        return <RegionalPointageSection allowAllRegions />;
      }

      return isRegionalProfile ? (
        <RegionalPointageSection regionName={validator.regionAssignee} />
      ) : (
        renderUnavailableRegionalSection(
          "Suivi Pointage",
          "Cette vue est réservée aux directeurs régionaux disposant d’une région assignée."
        )
      );
    }

    if (activeSection === "chiffres-daffaires") {
      // Directeur régional sans région assignée : rien plutôt que tout le réseau.
      if (spaceMode === 'regional' && !regionalFixedRegion) {
        return renderUnavailableRegionalSection(
          "États comptables",
          "Cette vue est réservée aux directeurs régionaux disposant d’une région assignée."
        );
      }
      return <CcopePage fixedRegion={regionalFixedRegion} powerBiAudience={spaceMode === 'regional' ? 'directeur-regional' : 'directeur-general'} />;
    }

    return renderPaymentSection();
  };

  const VALIDATION_TAB_LABELS = {
    'paiement': 'Paiement',
    'planning-maintenance': 'Planning maint.',
    'maintenance': '20XX',
    'mobi': 'MOBI',
    'pointage': 'Pointage',
    'chiffres-daffaires': 'Comptable',
  };

  // Fonctionnalité CCOPE (multi-tenant) : masque l'onglet « Etat comptable » si désactivée pour ce client.
  const ccopeEnabled = useFeature('ccope');
  const mobiEnabled = useFeature('point-de-vente-mobi');

  const menuItems = useMemo(() => [
    {
      key: 'paiement',
      label: 'Paiement de Gain',
      icon: <ShieldCheck className="h-5 w-5" />,
      disabled: false,
    },
    {
      key: 'planning-maintenance',
      label: 'Planning Maintenance',
      icon: <CalendarRange className="h-5 w-5" />,
      disabled: spaceConfig.expectedFunction === VALIDATOR_FUNCTIONS.GENERAL ? !isGeneralProfile : !isRegionalProfile,
    },
    {
      key: 'maintenance',
      label: 'Terminaux 20XX',
      icon: <Wrench className="h-5 w-5" />,
      disabled: spaceConfig.expectedFunction === VALIDATOR_FUNCTIONS.GENERAL ? !isGeneralProfile : !isRegionalProfile,
    },
    ...(mobiEnabled ? [{
      key: 'mobi',
      label: 'Terminaux MOBI',
      icon: <Smartphone className="h-5 w-5" />,
      disabled: spaceConfig.expectedFunction === VALIDATOR_FUNCTIONS.GENERAL ? !isGeneralProfile : !isRegionalProfile,
    }] : []),
    {
      key: 'pointage',
      label: 'Suivi Pointage',
      icon: <ClipboardList className="h-5 w-5" />,
      disabled: spaceConfig.expectedFunction === VALIDATOR_FUNCTIONS.GENERAL ? !isGeneralProfile : !isRegionalProfile,
    },
    {
      key: 'chiffres-daffaires',
      label: 'États comptables',
      icon: <BarChart2 className="h-5 w-5" />,
      disabled: false,
    },
  ]
    .filter((item) => isAppSpaceTabEnabled(spaceTabFunctionalities, currentSpaceKey, item.key))
    .filter((item) => item.key !== 'chiffres-daffaires' || ccopeEnabled), [
    ccopeEnabled,
    mobiEnabled,
    currentSpaceKey,
    isGeneralProfile,
    isRegionalProfile,
    spaceConfig.expectedFunction,
    spaceTabFunctionalities,
  ]);

  useEffect(() => {
    const fallbackTab = getFirstEnabledAppSpaceTab(spaceTabFunctionalities, currentSpaceKey)?.key || null;

    if (!menuItems.length) {
      setActiveSection('');
      return;
    }

    if (!menuItems.some((item) => item.key === activeSection) && fallbackTab) {
      setActiveSection(fallbackTab);
    }
  }, [activeSection, currentSpaceKey, menuItems, spaceTabFunctionalities]);

  // Ferme le tiroir mobile après sélection d'une section
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [activeSection]);

  // Région du directeur régional, affichée dans le menu, sous le nom du client.
  const place = userPlace({ region: regionalFixedRegion });

  if (!validator) {
    return <LoginPage onLogin={handleLogin} spaceConfig={spaceConfig} />;
  }

  const navigationItems = menuItems.map((item) => ({
    key: item.key,
    label: item.label,
    mobileLabel: VALIDATION_TAB_LABELS[item.key] || item.label,
    icon: item.icon,
    active: activeSection === item.key,
    disabled: item.disabled,
    onClick: () => setActiveSection(item.key),
  }));

  return (
    <SpaceShell
      profile={{
        photoUrl: validator.photo_url,
        initials: [validator.prenom?.[0], validator.nom?.[0]].filter(Boolean).join('') || spaceConfig.fallbackInitials,
        name: `${validator.prenom || ''} ${validator.nom || ''}`.trim(),
        role: spaceConfig.roleLabel,
        place,
        actions: (
          <NotificationBell
            notifications={spaceNotifications}
            totalCount={spaceNotifCount}
            onRefresh={refreshSpaceNotifs}
            onNavigate={() => setIsMobileMenuOpen(false)}
            reader={notifReader}
          />
        ),
      }}
      menuOpen={isMobileMenuOpen}
      onMenuOpenChange={setIsMobileMenuOpen}
      menuItems={navigationItems}
      reader={notifReader}
      onProfile={() => setIsProfileDialogOpen(true)}
      onLogout={handleLogout}
      contentClassName="md:overflow-x-hidden"
      sidebarNote={spaceConfig.expectedFunction === VALIDATOR_FUNCTIONS.REGIONAL && !isRegionalProfile && (
        <div className="rounded-xl border border-warning/30 bg-warning-muted px-3 py-2 text-xs text-warning-muted-foreground">
          Les onglets Maintenance et Suivi Pointage sont disponibles uniquement pour un directeur régional avec région assignée.
        </div>
      )}
      overlays={(
        <EditProfileDialog
          notifications={{ notifications: spaceNotifications, reader: notifReader, onNavigate: () => setIsMobileMenuOpen(false) }}
          open={isProfileDialogOpen}
          onOpenChange={setIsProfileDialogOpen}
          table="validateurs_paiement_gain"
          spaceKey={currentSpaceKey}
          recordId={validator?.id}
          initialData={{ nom: validator?.nom, prenom: validator?.prenom, telephone: validator?.telephone, email: validator?.email }}
          onSaved={(fields) => {
            const updated = { ...(validator || {}), ...fields };
            setValidator(updated);
            try {
              localStorage.setItem(spaceConfig.storageKey, JSON.stringify({ isAuthenticated: true, userData: updated }));
            } catch {}
          }}
        />
      )}
    >
      <NotifEnableBanner reader={notifReader} className="mb-4" />
      <motion.div
        key={activeSection}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        {menuItems.length === 0 ? (
          <Card>
            <CardContent className="p-6"><EmptyState compact title="Aucun onglet n’est actuellement activé pour cet espace" /></CardContent>
          </Card>
        ) : (
          renderCurrentSection()
        )}
      </motion.div>
    </SpaceShell>
  );
};

export default EspaceValidationPaiementGainPage;
