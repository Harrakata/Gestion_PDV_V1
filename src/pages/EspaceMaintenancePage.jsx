import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { describeError } from '@/lib/errors';
import SpaceShell from '@/components/SpaceShell';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Wrench, Loader2, CalendarDays, CalendarOff, CalendarRange, ClipboardCheck, Ticket, MapPinned, Smartphone, Megaphone } from 'lucide-react';
import { useSpaceTabEnabled } from '@/hooks/useSpaceTabEnabled';
import EditProfileDialog from '@/components/EditProfileDialog';
import ForgotPasswordDialog from '@/components/ForgotPasswordDialog';
import SpaceLoginCard from '@/components/SpaceLoginCard';
import NotificationBell from '@/components/NotificationBell';
import { useSpaceNotifications, clearNotifWatch } from '@/hooks/useSpaceNotifications';
import PullToRefresh from '@/components/mobile/PullToRefresh';
import { useFeature } from '@/hooks/useFeatureFlags';
import { useSyncHealthHeartbeat } from '@/hooks/useSyncHealthHeartbeat';
import RemonteeDialog from '@/components/RemonteeDialog';
import NotifEnableBanner from '@/components/NotifEnableBanner';
import { supabase } from '@/lib/supabaseClient';
import { readAppSetting } from '@/lib/appSettings';
import { useToast } from '@/components/ui/use-toast';
import EmptyState from '@/components/ui/empty-state';
import { motion } from 'framer-motion';
import {
  APP_SPACE_TAB_SETTINGS_KEY,
  APP_SPACE_USER_PROFILES_SETTINGS_KEY,
  buildDefaultAppSpaceTabFunctionalities,
  buildDefaultAppSpaceUserProfiles,
  canAccessAppSpaceUserTab,
  getFirstEnabledAppSpaceTab,
  getEffectiveAppSpaceUserProfile,
  isAppSpaceTabEnabled,
  normalizeAppSpaceTabFunctionalities,
  normalizeAppSpaceUserProfiles,
} from '@/lib/exploitationProfiles';
import { smartSignIn, fetchAuthLinkedProfile, fetchOrLinkAuthProfile } from '@/lib/smartAuth';
import { useActivityTracker } from '@/hooks/useActivityTracker';
import { useSessionTimeout } from '@/hooks/useSessionTimeout';

// Code-split : ces composants lourds (formulaire de maintenance + signature,
// onglets de réparation, date-fns…) ne sont téléchargés qu'une fois le
// technicien authentifié, et non au premier rendu de l'écran de connexion.
const MaintenanceTab = lazy(() => import('@/pages/maintenance/MaintenanceTab'));
const MonPlanningMaintenancePage = lazy(() => import('@/pages/technicien/MonPlanningMaintenancePage'));
const AbsenceRequestsPanel = lazy(() => import('@/components/absences/AbsenceRequestsPanel'));
const TicketsPanel = lazy(() => import('@/components/tickets/TicketsPanel'));
const MaZonePanel = lazy(() => import('@/components/zones/MaZonePanel'));
const InterventionMobiPanel = lazy(() => import('@/components/mobi/InterventionMobiPanel'));
const CampagnesTechnicienPanel = lazy(() => import('@/components/campagnes/CampagnesTechnicienPanel'));
const MonPlanningTechnicien = lazy(() => import('@/components/planning/MonPlanningTechnicien'));
const MesDemandesValidation = lazy(() => import('@/components/validationIntervention/MesDemandesValidation'));
const ABSENCE_ROLE_TECHNICIEN = 'technicien';
// Noms courts de la barre d'onglets du téléphone.
const TECHNICIEN_TAB_LABELS = { 'ma-zone': 'Zone', 'mon-planning': 'Planning', intervention: 'Intervention', maintenance: '20XX', mobi: 'MOBI', campagnes: 'Campagnes', 'demandes-absence': 'Absences' };

const SectionLoader = () => (
  <div className="flex items-center justify-center py-24">
    <Loader2 className="h-8 w-8 animate-spin text-primary" />
  </div>
);

const loadSpaceUserProfilesSettings = async () => {
  const { data, error } = await readAppSetting(APP_SPACE_USER_PROFILES_SETTINGS_KEY);
  if (error) throw error;
  return normalizeAppSpaceUserProfiles(data?.value);
};

const LoginPage = ({ onLogin }) => {
  const { toast } = useToast();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [isForgotOpen, setIsForgotOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      toast({ title: 'Erreur', description: 'Veuillez remplir tous les champs', variant: 'destructive' });
      return;
    }
    setIsLoading(true);

    // 1) Auth Supabase (smart : accepte email ou matricule)
    const tAuth = performance.now();
    const { data: authData, error: authErr } = await smartSignIn({
      identifier, password, table: 'techniciens',
    });
    console.info(`[perf] signInWithPassword: ${Math.round(performance.now() - tAuth)} ms`);
    if (authErr || !authData?.user) {
      toast({
        title: 'Connexion échouée',
        description: authErr?.message?.includes('Invalid login credentials')
          ? 'Identifiant ou mot de passe incorrect.'
          : (authErr?.message ?? 'Identifiant ou mot de passe incorrect.'),
        variant: 'destructive',
      });
      setIsLoading(false);
      return;
    }

    await finishLogin(authData, identifier);
  };

  /** Suite commune au mot de passe et à l'empreinte / au visage : fiche, statut, entrée dans l'espace. */
  const finishLogin = async (authData, loginIdentifier) => {
    setIsLoading(true);
    // 2) Récupérer le profil technicien lié à ce compte auth
    const tProfile = performance.now();
    const { data: profile, error: profileErr } = await fetchOrLinkAuthProfile({
      table: 'techniciens',
      authUserId: authData.user.id,
      identifier: loginIdentifier,
      authEmail: authData.user.email,
    });
    console.info(`[perf] fetchAuthLinkedProfile: ${Math.round(performance.now() - tProfile)} ms`);
    if (profileErr || !profile) {
      await supabase.auth.signOut();
      toast({
        title: 'Aucun profil technicien associé',
        description: describeError(profileErr, 'EspaceMaintenancePage', 'Votre compte n\'est lié à aucune fiche technicien. Contactez un administrateur.'),
        variant: 'destructive',
      });
      setIsLoading(false);
      return;
    }

    const profileSettings = await loadSpaceUserProfilesSettings().catch(() => buildDefaultAppSpaceUserProfiles());
    const effectiveProfile = getEffectiveAppSpaceUserProfile(profileSettings, 'espace-technicien', profile.id);
    if (effectiveProfile.statut !== 'Actif') {
      await supabase.auth.signOut();
      toast({
        title: 'Compte désactivé',
        description: 'Votre profil Technicien est désactivé. Contactez un administrateur.',
        variant: 'destructive',
      });
      setIsLoading(false);
      return;
    }

    onLogin(true, { ...profile, appSpaceProfile: effectiveProfile });
    toast({
      title: 'Connexion réussie',
      description: `Bienvenue ${profile.prenom} ${profile.nom}`,
      className: 'bg-success text-success-foreground',
    });
    setIsLoading(false);
  };

  return (
    <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="flex items-center justify-center min-h-[calc(100vh-200px)]">
      <SpaceLoginCard
        title="Espace Technicien"
        description="Email ou matricule."
        icon={<Wrench />}
        identifier={identifier}
        onIdentifierChange={setIdentifier}
        password={password}
        onPasswordChange={setPassword}
        isLoading={isLoading}
        onSubmit={handleSubmit}
        onForgotPassword={() => setIsForgotOpen(true)}
        passkey={{ spaceKey: 'espace-technicien', onSignedIn: (data) => finishLogin(data, data.user.email) }}
      />
      <ForgotPasswordDialog open={isForgotOpen} onOpenChange={setIsForgotOpen} defaultEmail={identifier.includes('@') ? identifier : ''} />
    </motion.div>
  );
};

const EspaceMaintenancePage = () => {
  const navigate = useNavigate();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userData, setUserData] = useState(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  // Vide : le premier onglet disponible (Ma zone si la fonctionnalité est active).
  const [activeSection, setActiveSection] = useState('');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const handlePullRefresh = async () => { setRefreshKey((k) => k + 1); await new Promise((r) => setTimeout(r, 500)); };
  const [isProfileDialogOpen, setIsProfileDialogOpen] = useState(false);
  const [spaceTabFunctionalities, setSpaceTabFunctionalities] = useState(() => {
    try {
      return normalizeAppSpaceTabFunctionalities(
        JSON.parse(localStorage.getItem(APP_SPACE_TAB_SETTINGS_KEY) || '{}')
      );
    } catch (error) {
      return buildDefaultAppSpaceTabFunctionalities();
    }
  });
  const [spaceUserProfiles, setSpaceUserProfiles] = useState(() => {
    try {
      return normalizeAppSpaceUserProfiles(
        JSON.parse(localStorage.getItem(APP_SPACE_USER_PROFILES_SETTINGS_KEY) || '{}')
      );
    } catch (error) {
      return buildDefaultAppSpaceUserProfiles();
    }
  });

  useActivityTracker({
    spaceKey: 'espace-technicien',
    isAuthenticated,
    identity: userData,
  });

  // Déconnexion automatique après inactivité (durée : Paramètres > session).
  useSessionTimeout(null, () => handleLogout(), 'pmuTechnicienAuth', { enabled: isAuthenticated });

  const validation20xxEnabled = useFeature('validation-intervention-20xx');
  const validationMobiEnabled = useFeature('validation-intervention-mobi');
  const { notifications: technicienNotifications, totalCount: technicienNotifCount } = useSpaceNotifications({
    spaceKey: 'espace-technicien',
    enabled: isAuthenticated,
    context: { technicienId: userData?.id, validation: validation20xxEnabled || validationMobiEnabled },
  });

  // Acquitte les interventions refusées (hors zone) une fois le technicien dans son espace.
  useEffect(() => {
    const tid = userData?.id;
    if (!isAuthenticated || !tid) return;
    supabase.from('interventions_maintenance')
      .update({ geo_refusal_ack: true })
      .eq('technicien_id', tid)
      .eq('geo_refused', true)
      .not('geo_refusal_ack', 'is', true)
      .then(() => {}, () => {});
  }, [isAuthenticated, userData?.id]);

  // Restauration de la session : si l'utilisateur a déjà un JWT Supabase valide,
  // on re-fetch son profil technicien sans demander de re-login.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (cancelled) return;
      if (session?.user) {
        const { data: profile } = await fetchAuthLinkedProfile({
          table: 'techniciens', authUserId: session.user.id,
        });
        if (!cancelled && profile) {
          const profileSettings = await loadSpaceUserProfilesSettings().catch(() => buildDefaultAppSpaceUserProfiles());
          const effectiveProfile = getEffectiveAppSpaceUserProfile(profileSettings, 'espace-technicien', profile.id);
          if (effectiveProfile.statut !== 'Actif') {
            await supabase.auth.signOut();
          } else if (!cancelled) {
            setSpaceUserProfiles(profileSettings);
            localStorage.setItem(APP_SPACE_USER_PROFILES_SETTINGS_KEY, JSON.stringify(profileSettings));
            setUserData({ ...profile, appSpaceProfile: effectiveProfile });
            setIsAuthenticated(true);
          }
        } else if (!cancelled) {
          await supabase.auth.signOut();
        }
      }
      if (!cancelled) setIsCheckingSession(false);
    })();
    return () => { cancelled = true; };
  }, []);

  const handleLogin = (status, data) => {
    setIsAuthenticated(status);
    setUserData(data);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    // Nettoyage des anciens vestiges localStorage (migration douce)
    clearNotifWatch('espace-technicien');
    try { localStorage.removeItem('pmuTechnicienAuth'); } catch {}
    setIsAuthenticated(false);
    setUserData(null);
    navigate('/');
  };

  useEffect(() => {
    const handleSpaceTabsUpdated = (event) => {
      const normalizedSettings = normalizeAppSpaceTabFunctionalities(event.detail);
      setSpaceTabFunctionalities(normalizedSettings);
      localStorage.setItem(APP_SPACE_TAB_SETTINGS_KEY, JSON.stringify(normalizedSettings));
    };

    window.addEventListener('app-space-tabs-updated', handleSpaceTabsUpdated);
    return () => window.removeEventListener('app-space-tabs-updated', handleSpaceTabsUpdated);
  }, []);

  useEffect(() => {
    const loadSettings = async () => {
      const normalizedSettings = await loadSpaceUserProfilesSettings().catch(() => buildDefaultAppSpaceUserProfiles());
      setSpaceUserProfiles(normalizedSettings);
      localStorage.setItem(APP_SPACE_USER_PROFILES_SETTINGS_KEY, JSON.stringify(normalizedSettings));
    };
    loadSettings();
  }, []);

  useEffect(() => {
    const handleSpaceUserProfilesUpdated = (event) => {
      const normalizedSettings = normalizeAppSpaceUserProfiles(event.detail);
      setSpaceUserProfiles(normalizedSettings);
      localStorage.setItem(APP_SPACE_USER_PROFILES_SETTINGS_KEY, JSON.stringify(normalizedSettings));
    };

    window.addEventListener('app-space-user-profiles-updated', handleSpaceUserProfilesUpdated);
    return () => window.removeEventListener('app-space-user-profiles-updated', handleSpaceUserProfilesUpdated);
  }, []);

  // Activation globale des fonctionnalités (kill-switch « Profil et Fonctionnalité »).
  const moduleFeatureEnabled = {
    'tickets-incidents': useFeature('tickets-incidents'),
    'demandes-absence': useFeature('demandes-absence'),
    'zones-techniciens': useFeature('zones-techniciens'),
    'point-de-vente-mobi': useFeature('point-de-vente-mobi'),
    campagnes: useFeature('campagnes'),
  };
  const offlineEnabled = useFeature('offline_mode');
  useSyncHealthHeartbeat(
    {
      userId: userData?.id,
      nom: [userData?.prenom, userData?.nom].filter(Boolean).join(' ') || userData?.matricule,
      role: 'technicien',
    },
    isAuthenticated && offlineEnabled
  );
  const notifReader = {
    id: userData?.id,
    role: 'technicien',
    nom: [userData?.prenom, userData?.nom].filter(Boolean).join(' ') || userData?.matricule,
  };

  // Onglet « Intervention » : chaque fiche suit les droits déjà accordés sur son domaine (Terminaux 20XX,
  // Terminaux MOBI) et peut être coupée à part (intervention.20xx, intervention.mobi).
  const tabEnabled = useSpaceTabEnabled('espace-technicien', userData?.appSpaceProfile);
  const canUseTab = (key) => isAppSpaceTabEnabled(spaceTabFunctionalities, 'espace-technicien', key)
    && canAccessAppSpaceUserTab(spaceUserProfiles, 'espace-technicien', userData?.id, key);
  const intervention20xx = canUseTab('maintenance') && tabEnabled('intervention.20xx');
  const interventionMobi = moduleFeatureEnabled['point-de-vente-mobi'] !== false && canUseTab('mobi') && tabEnabled('intervention.mobi');
  const [interventionTab, setInterventionTab] = useState('20xx');
  const [mobiPlannedToStart, setMobiPlannedToStart] = useState(null);

  // Ordre du menu : planning d'abord, puis le travail sur les terminaux, puis le reste.
  const baseMenuItems = [
    { key: 'mon-planning', label: 'Mon planning', icon: <CalendarRange className="h-5 w-5" /> },
    ...(intervention20xx || interventionMobi ? [{ key: 'intervention', label: 'Intervention', icon: <ClipboardCheck className="h-5 w-5" /> }] : []),
    { key: 'maintenance', label: 'Terminaux 20XX', icon: <CalendarDays className="h-5 w-5" /> },
    { key: 'mobi', label: 'Terminaux MOBI', icon: <Smartphone className="h-5 w-5" />, featureKey: 'point-de-vente-mobi' },
    { key: 'planning', label: 'Réparation', icon: <Wrench className="h-5 w-5" /> },
    { key: 'tickets', label: 'Tickets', icon: <Ticket className="h-5 w-5" />, featureKey: 'tickets-incidents' },
    { key: 'ma-zone', label: 'Ma zone', icon: <MapPinned className="h-5 w-5" />, featureKey: 'zones-techniciens' },
    { key: 'campagnes', label: 'Campagnes', icon: <Megaphone className="h-5 w-5" />, featureKey: 'campagnes' },
    { key: 'demandes-absence', label: "Demandes d'absence", icon: <CalendarOff className="h-5 w-5" />, featureKey: 'demandes-absence' },
  ];

  const menuItems = useMemo(
    () =>
      baseMenuItems.filter((item) =>
        (!item.featureKey || moduleFeatureEnabled[item.featureKey] !== false)
        && isAppSpaceTabEnabled(spaceTabFunctionalities, 'espace-technicien', item.key)
        && canAccessAppSpaceUserTab(spaceUserProfiles, 'espace-technicien', userData?.id, item.key)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spaceTabFunctionalities, spaceUserProfiles, userData?.id, intervention20xx, interventionMobi, moduleFeatureEnabled['tickets-incidents'], moduleFeatureEnabled['demandes-absence'], moduleFeatureEnabled['zones-techniciens'], moduleFeatureEnabled['point-de-vente-mobi'], moduleFeatureEnabled.campagnes]
  );

  useEffect(() => {
    const fallbackTab = menuItems[0]?.key || getFirstEnabledAppSpaceTab(spaceTabFunctionalities, 'espace-technicien')?.key || null;

    if (!menuItems.length) {
      setActiveSection('');
      return;
    }

    if (!menuItems.some((item) => item.key === activeSection) && fallbackTab) {
      setActiveSection(fallbackTab);
    }
  }, [activeSection, menuItems, spaceTabFunctionalities]);

  // Ferme le tiroir mobile après sélection d'une section
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [activeSection]);

  if (isCheckingSession) {
    return (
      <div className="flex items-center justify-center min-h-[calc(100vh-200px)]">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginPage onLogin={handleLogin} />;
  }

  const currentSection = menuItems.some((item) => item.key === activeSection) ? activeSection : menuItems[0]?.key || '';
  const navigationItems = menuItems.map((item) => ({
    key: item.key,
    label: item.label,
    mobileLabel: TECHNICIEN_TAB_LABELS[item.key] || item.label,
    icon: item.icon,
    active: currentSection === item.key,
    onClick: () => setActiveSection(item.key),
  }));

  return (
    <SpaceShell
      profile={{
        photoUrl: userData?.photo_url,
        initials: [userData?.prenom?.[0], userData?.nom?.[0]].filter(Boolean).join('') || 'TM',
        name: `${userData?.prenom || ''} ${userData?.nom || ''}`.trim(),
        role: 'Technicien maintenance',
        actions: (
          <>
            <NotificationBell
              notifications={technicienNotifications}
              totalCount={technicienNotifCount}
              onNavigate={() => setIsMobileMenuOpen(false)}
              reader={notifReader}
              storageKey={userData?.id ? `t_${userData.id}` : null}
            />
            <RemonteeDialog sender={notifReader} iconOnly />
          </>
        ),
      }}
      menuOpen={isMobileMenuOpen}
      onMenuOpenChange={setIsMobileMenuOpen}
      menuItems={navigationItems}
      reader={notifReader}
      onProfile={() => setIsProfileDialogOpen(true)}
      onLogout={handleLogout}
      overlays={(
        <EditProfileDialog
          notifications={{ notifications: technicienNotifications, reader: notifReader, storageKey: userData?.id ? `t_${userData.id}` : null, onNavigate: () => setIsMobileMenuOpen(false) }}
          open={isProfileDialogOpen}
          onOpenChange={setIsProfileDialogOpen}
          table="techniciens"
          spaceKey="espace-technicien"
          recordId={userData?.id}
          withPhoto
          photoPrefix="photos_techniciens"
          currentPhotoUrl={userData?.photo_url || null}
          initialData={{ nom: userData?.nom, prenom: userData?.prenom, telephone: userData?.telephone, email: userData?.email }}
          onSaved={(fields) => setUserData((prev) => ({ ...(prev || {}), ...fields }))}
        />
      )}
    >
      <NotifEnableBanner reader={notifReader} className="mb-4" />
      <PullToRefresh onRefresh={handlePullRefresh}>
      <motion.div
        key={`${currentSection}:${refreshKey}`}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <Suspense fallback={<SectionLoader />}>
        {!menuItems.length ? (
          <Card>
            <CardContent className="p-6"><EmptyState compact title="Aucun onglet n’est actuellement activé pour l’Espace Technicien" /></CardContent>
          </Card>
        ) : currentSection === 'ma-zone' ? (
          <MaZonePanel technicien={userData} />
        ) : currentSection === 'intervention' ? (
          <div className="space-y-6">
            <Card variant="accent">
              <CardHeader>
                <PageHeader icon={<ClipboardCheck />} title="Intervention" description="Fiches d'intervention sur les terminaux 20XX et les terminaux MOBI." />
              </CardHeader>
            </Card>
            {(() => {
              const current = interventionTab === 'mobi' && interventionMobi ? 'mobi' : intervention20xx ? '20xx' : 'mobi';
              return (
                <Tabs value={current} onValueChange={setInterventionTab} className="space-y-6">
                  {intervention20xx && interventionMobi ? (
                    <TabsList className="grid w-full grid-cols-2">
                      <TabsTrigger value="20xx" className="flex items-center gap-2"><CalendarDays className="h-4 w-4" /> Terminaux 20XX</TabsTrigger>
                      <TabsTrigger value="mobi" className="flex items-center gap-2"><Smartphone className="h-4 w-4" /> Terminaux MOBI</TabsTrigger>
                    </TabsList>
                  ) : null}
                  {current === '20xx' ? <MaintenanceTab technicien={userData} hideHeader /> : (
                    <InterventionMobiPanel
                      technicien={userData}
                      view="intervention"
                      hideHeader
                      plannedToStart={mobiPlannedToStart}
                      onPlannedStarted={() => setMobiPlannedToStart(null)}
                    />
                  )}
                </Tabs>
              );
            })()}
          </div>
        ) : currentSection === 'mobi' ? (
          // Terminaux MOBI : le planning ; une intervention planifiée s'ouvre dans Intervention → Terminaux MOBI.
          <InterventionMobiPanel
            technicien={userData}
            view={interventionMobi ? 'planning' : 'all'}
            onOpenPlanned={(row) => { setMobiPlannedToStart(row); setInterventionTab('mobi'); setActiveSection('intervention'); }}
          />
        ) : currentSection === 'mon-planning' ? (
          <div className="space-y-6">
            {/* Validation des interventions : suivi des demandes (validées, refusées, en attente) à l'arrivée. */}
            {validation20xxEnabled || validationMobiEnabled ? <MesDemandesValidation technicien={userData} hideWhenEmpty /> : null}
            <MonPlanningTechnicien technicien={userData} />
          </div>
        ) : currentSection === 'campagnes' ? (
          <CampagnesTechnicienPanel technicien={userData} />
        ) : currentSection === 'demandes-absence' ? (
          <AbsenceRequestsPanel
            demandeur={{
              role: ABSENCE_ROLE_TECHNICIEN,
              id: userData?.id,
              matricule: userData?.matricule || null,
              nom: [userData?.prenom, userData?.nom].filter(Boolean).join(' ') || userData?.matricule || 'Technicien',
              agence_nom: null,
              secteur: null,
              region: null,
            }}
          />
        ) : currentSection === 'tickets' ? (
          <TicketsPanel
            mode="technicien"
            identity={{
              role: 'Technicien',
              id: userData?.id,
              nom: [userData?.prenom, userData?.nom].filter(Boolean).join(' ') || userData?.matricule || 'Technicien',
            }}
            spaceKey="espace-technicien"
            title="Mes tickets"
            description="Signalez un incident, traitez ceux qui vous sont assignés et suivez les vôtres."
          />
        ) : currentSection === 'planning' ? (
          <MonPlanningMaintenancePage technicien={userData} view="reparation" />
        ) : (
          <div className="space-y-6">
            <Card variant="accent">
              <CardHeader>
                <PageHeader
                  icon={<CalendarDays />}
                  title="Terminaux 20XX"
                  description="Votre planning de maintenance des terminaux 20XX ; les fiches se font dans Intervention."
                />
              </CardHeader>
            </Card>
            {/* La fiche « Faire une maintenance » est dans Intervention → Terminaux 20XX (sauf si cet onglet est coupé). */}
            {intervention20xx ? (
              <MonPlanningMaintenancePage technicien={userData} view="planning" hideTitle />
            ) : (
              <Tabs defaultValue="maintenance" className="space-y-6">
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="maintenance" className="flex items-center gap-2">
                    <Wrench className="h-4 w-4" /> Faire une Maintenance
                  </TabsTrigger>
                  <TabsTrigger value="planning" className="flex items-center gap-2">
                    <CalendarDays className="h-4 w-4" /> Mon planning Terminaux 20XX
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="maintenance">
                  <MaintenanceTab technicien={userData} />
                </TabsContent>
                <TabsContent value="planning">
                  <MonPlanningMaintenancePage technicien={userData} view="planning" hideTitle />
                </TabsContent>
              </Tabs>
            )}
          </div>
        )}
        </Suspense>
      </motion.div>
      </PullToRefresh>
    </SpaceShell>
  );
};

export default EspaceMaintenancePage;
