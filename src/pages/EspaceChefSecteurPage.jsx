import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { describeError } from '@/lib/errors';
import SpaceShell from '@/components/SpaceShell';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ListTree,
  Building,
  Smartphone,
  Globe,
  ClipboardCheck,
  Wrench,
  Wallet,
  FileDown,
  Coins,
  BarChart2,
  Loader2,
  CalendarRange,
} from 'lucide-react';
import { useFeature } from '@/hooks/useFeatureFlags';
import ClotureCaisseSupervision from '@/components/caisse/ClotureCaisseSupervision';

// État comptable : écran volumineux, chargé seulement à l'ouverture de l'onglet.
const CcopePage = lazy(() => import('@/pages/exploitation/CcopePage'));
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabaseClient';
import { readAppSetting } from '@/lib/appSettings';
import { smartSignIn, fetchOrLinkAuthProfile } from '@/lib/smartAuth';
import { useActivityTracker } from '@/hooks/useActivityTracker';
import { useSessionTimeout } from '@/hooks/useSessionTimeout';
import {
  APP_SPACE_TAB_SETTINGS_KEY,
  APP_SPACE_USER_PROFILES_SETTINGS_KEY,
  buildDefaultAppSpaceTabFunctionalities,
  buildDefaultAppSpaceUserProfiles,
  canAccessAppSpaceUserTab,
  getEffectiveAppSpaceUserProfile,
  getFirstEnabledAppSpaceTab,
  isAppSpaceTabEnabled,
  normalizeAppSpaceTabFunctionalities,
  normalizeAppSpaceUserProfiles,
} from '@/lib/exploitationProfiles';

const SPACE_KEY = 'espace-chef-secteur';

const loadSpaceUserProfilesSettings = async () => {
  const { data, error } = await readAppSetting(APP_SPACE_USER_PROFILES_SETTINGS_KEY);
  if (error) throw error;
  return normalizeAppSpaceUserProfiles(data?.value);
};

const loadSpaceTabSettings = async () => {
  const { data, error } = await readAppSetting(APP_SPACE_TAB_SETTINGS_KEY);
  if (error) throw error;
  return normalizeAppSpaceTabFunctionalities(data?.value);
};
import EditProfileDialog from '@/components/EditProfileDialog';
import ForgotPasswordDialog from '@/components/ForgotPasswordDialog';
import SpaceLoginCard from '@/components/SpaceLoginCard';
import KpiStatCard from '@/components/analytics/KpiStatCard';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PointagesSecteurSection, MaintenanceSecteurSection, PaiementsSecteurSection } from '@/components/chef_secteur/SecteurSupervision';
import MonPlanningTechnicien from '@/components/planning/MonPlanningTechnicien';
import TerminauxMobiSupervision from '@/components/mobi/TerminauxMobiSupervision';
import RapportsPage from '@/pages/exploitation/RapportsPage';
import { REPORT_SCOPES } from '@/lib/reportsService';
import PullToRefresh from '@/components/mobile/PullToRefresh';
import NotificationBell from '@/components/NotificationBell';
import RemonteeDialog from '@/components/RemonteeDialog';
import NotifEnableBanner from '@/components/NotifEnableBanner';
import { userPlace } from '@/lib/userPlace';
import useSpaceNotifications, { clearNotifWatch } from '@/hooks/useSpaceNotifications';

const SECTEUR_TAB_LABELS = { agences: 'Agences', pointages: 'Pointages', 'planning-maintenance': 'Planning maint.', maintenance: '20XX', mobi: 'MOBI', paiements: 'Paiements', caisse: 'Caisses', 'chiffres-daffaires': 'Comptable' };

const AUTH_KEY = 'chefSecteurAuth';

const LoginPage = ({ onLogin }) => {
  const { toast } = useToast();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [isForgotOpen, setIsForgotOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      toast({ title: 'Erreur', description: 'Veuillez remplir tous les champs.', variant: 'destructive' });
      return;
    }
    setIsLoading(true);
    const { data: authData, error: authErr } = await smartSignIn({ identifier, password, table: 'chefs_secteur', statusCol: 'is_current', activeValue: true });
    if (authErr || !authData?.user) {
      toast({ title: 'Connexion échouée', description: 'Identifiant ou mot de passe incorrect.', variant: 'destructive' });
      setIsLoading(false);
      return;
    }
    await finishLogin(authData, identifier);
  };

  /** Suite commune au mot de passe et à l'empreinte / au visage : fiche, statut, entrée dans l'espace. */
  const finishLogin = async (authData, loginIdentifier) => {
    setIsLoading(true);
    const { data: profile, error: profileErr } = await fetchOrLinkAuthProfile({
      table: 'chefs_secteur', authUserId: authData.user.id, identifier: loginIdentifier, authEmail: authData.user.email,
      statusCol: 'is_current', activeValue: true,
    });
    if (profileErr || !profile) {
      await supabase.auth.signOut();
      toast({ title: 'Aucun profil chef de secteur', description: "Votre compte n'est lié à aucune fiche chef de secteur.", variant: 'destructive' });
      setIsLoading(false);
      return;
    }

    // Statut du profil utilisateur d'espace (Actif/Inactif)
    const profileSettings = await loadSpaceUserProfilesSettings().catch(() => buildDefaultAppSpaceUserProfiles());
    const effectiveProfile = getEffectiveAppSpaceUserProfile(profileSettings, SPACE_KEY, profile.id);
    if (effectiveProfile.statut !== 'Actif') {
      await supabase.auth.signOut();
      toast({ title: 'Compte désactivé', description: 'Votre profil Chef de secteur est désactivé. Contactez un administrateur.', variant: 'destructive' });
      setIsLoading(false);
      return;
    }

    onLogin(profile);
    toast({ title: 'Connexion réussie', description: `Bienvenue ${profile.prenom} ${profile.nom}`, className: 'bg-success text-success-foreground' });
    setIsLoading(false);
  };

  return (
    <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="flex items-center justify-center min-h-[calc(100vh-200px)]">
      <SpaceLoginCard
        title="Espace Chef de secteur"
        description="Connectez-vous avec votre email ou votre matricule."
        icon={<ListTree />}
        identifier={identifier}
        onIdentifierChange={setIdentifier}
        password={password}
        onPasswordChange={setPassword}
        isLoading={isLoading}
        onSubmit={handleSubmit}
        onForgotPassword={() => setIsForgotOpen(true)}
        passkey={{ spaceKey: SPACE_KEY, onSignedIn: (data) => finishLogin(data, data.user.email) }}
      />
      <ForgotPasswordDialog open={isForgotOpen} onOpenChange={setIsForgotOpen} defaultEmail={identifier.includes('@') ? identifier : ''} />
    </motion.div>
  );
};

const NAV_ITEMS = [
  { key: 'agences', label: 'Mes agences', icon: Building },
  { key: 'pointages', label: 'Pointages', icon: ClipboardCheck },
  { key: 'planning-maintenance', label: 'Planning Maintenance', icon: CalendarRange },
  { key: 'maintenance', label: 'Terminaux 20XX', icon: Wrench },
  { key: 'mobi', label: 'Terminaux MOBI', icon: Smartphone, featureKey: 'point-de-vente-mobi' },
  { key: 'paiements', label: 'Paiements de gain', icon: Wallet },
  { key: 'caisse', label: 'Clôtures de caisse', icon: Coins, featureKey: 'cloture-caisse' },
  { key: 'chiffres-daffaires', label: 'États comptables', icon: BarChart2, featureKey: 'ccope' },
  { key: 'rapports', label: 'Rapports', icon: FileDown },
];

// Clôtures de caisse des agences du secteur, en lecture (les décisions sont au chef d'agence).
const CaisseSecteurSection = ({ chef }) => {
  const scope = useMemo(() => ({ kind: 'secteur', secteur: chef.secteurEnCharge }), [chef.secteurEnCharge]);
  return (
    <ClotureCaisseSupervision
      scope={scope}
      description={`Clôtures des guichetières du secteur ${chef.secteurEnCharge || ''}, et écarts répétés.`}
    />
  );
};

// Centre de rapports pour le Chef de secteur : périmètre = agences du secteur.
const RapportsSecteurSection = ({ chef }) => {
  const [agenceNames, setAgenceNames] = useState([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('agences')
        .select('nom')
        .eq('is_current', true)
        .eq('secteur', chef.secteurEnCharge)
        .order('nom', { ascending: true });
      if (!cancelled) setAgenceNames((data || []).map((a) => a.nom).filter(Boolean));
    })();
    return () => { cancelled = true; };
  }, [chef.secteurEnCharge]);

  return (
    <RapportsPage
      scope={REPORT_SCOPES.CHEF_SECTEUR}
      allowedAgenceNames={agenceNames}
      actor={{
        id: chef?.id || null,
        name: [chef?.prenom, chef?.nom].filter(Boolean).join(' ') || 'Chef de secteur',
        role: 'Chef de secteur',
      }}
    />
  );
};

const AgencesSecteurSection = ({ chef }) => {
  const { toast } = useToast();
  const [agences, setAgences] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setIsLoading(true);
      const { data, error } = await supabase
        .from('agences').select('*').eq('is_current', true).eq('secteur', chef.secteurEnCharge).order('nom', { ascending: true });
      if (cancelled) return;
      if (error) toast({ title: 'Erreur de chargement', description: describeError(error, 'EspaceChefSecteurPage'), variant: 'destructive' });
      else setAgences(data || []);
      setIsLoading(false);
    })();
    return () => { cancelled = true; };
  }, [chef.secteurEnCharge, toast]);

  const totalTerminaux = useMemo(() => agences.reduce((s, a) => s + Number(a.nbreTerminaux || 0), 0), [agences]);

  return (
    <div className="space-y-4">
      <Card variant="accent">
        <CardHeader>
          <PageHeader
            icon={<Building />}
            title="Agences du secteur"
            description={<>Secteur : <span className="font-semibold">{chef.secteurEnCharge || '—'}</span></>}
          />
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:gap-3 sm:grid-cols-3">
            <KpiStatCard icon={Building} label="Agences" value={agences.length} tone="primary" />
            <KpiStatCard icon={Smartphone} label="Terminaux déclarés" value={totalTerminaux} tone="violet" />
            <KpiStatCard icon={Globe} label="Région" value={agences[0]?.region || chef.region || '—'} tone="blue" />
          </div>

          {isLoading ? (
            <p className="py-8 text-center text-muted-foreground">Chargement…</p>
          ) : (
            <Table className="responsive-cards">
              <TableCaption>{agences.length === 0 ? 'Aucune agence rattachée à ce secteur.' : `${agences.length} agence(s).`}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Agence</TableHead>
                  <TableHead>Code PDV</TableHead>
                  <TableHead>Région</TableHead>
                  <TableHead>Terminaux</TableHead>
                  <TableHead>Adresse</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {agences.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell data-label="Agence" className="font-medium">{a.nom}</TableCell>
                    <TableCell data-label="Code PDV">{a.codePDV || 'N/A'}</TableCell>
                    <TableCell data-label="Région">{a.region || 'N/A'}</TableCell>
                    <TableCell data-label="Terminaux">{a.nbreTerminaux ?? 0}</TableCell>
                    <TableCell data-label="Adresse">{a.adresse || 'N/A'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

const EspaceChefSecteurPage = () => {
  const navigate = useNavigate();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [chef, setChef] = useState(null);
  const [activeSection, setActiveSection] = useState('agences');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const handlePullRefresh = async () => { setRefreshKey((k) => k + 1); await new Promise((r) => setTimeout(r, 500)); };
  const [isProfileDialogOpen, setIsProfileDialogOpen] = useState(false);
  const [spaceTabFunctionalities, setSpaceTabFunctionalities] = useState(() => buildDefaultAppSpaceTabFunctionalities());
  const [spaceUserProfiles, setSpaceUserProfiles] = useState(() => buildDefaultAppSpaceUserProfiles());
  const caisseEnabled = useFeature('cloture-caisse');
  const ccopeEnabled = useFeature('ccope');
  const mobiEnabled = useFeature('point-de-vente-mobi');
  const featureEnabled = { 'cloture-caisse': caisseEnabled, ccope: ccopeEnabled, 'point-de-vente-mobi': mobiEnabled };

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null');
      if (saved?.isAuthenticated && saved?.chef) {
        setChef(saved.chef);
        setIsAuthenticated(true);
      }
    } catch { /* ignore */ }
  }, []);

  // Réglages d'activation des onglets + profils utilisateurs d'espace
  useEffect(() => {
    if (!isAuthenticated) return;
    loadSpaceTabSettings().then(setSpaceTabFunctionalities).catch(() => {});
    loadSpaceUserProfilesSettings().then(setSpaceUserProfiles).catch(() => {});
  }, [isAuthenticated]);

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) =>
      (!item.featureKey || featureEnabled[item.featureKey])
      && isAppSpaceTabEnabled(spaceTabFunctionalities, SPACE_KEY, item.key)
      && canAccessAppSpaceUserTab(spaceUserProfiles, SPACE_KEY, chef?.id, item.key)
    ),
    [spaceTabFunctionalities, spaceUserProfiles, chef?.id, caisseEnabled, ccopeEnabled, mobiEnabled] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // L'onglet actif doit rester accessible
  useEffect(() => {
    if (!chef) return;
    if (!visibleNavItems.some((i) => i.key === activeSection)) {
      const first = visibleNavItems[0]?.key || getFirstEnabledAppSpaceTab(spaceTabFunctionalities, SPACE_KEY)?.key || 'agences';
      setActiveSection(first);
    }
  }, [visibleNavItems, activeSection, spaceTabFunctionalities, chef]);

  useEffect(() => { setIsMobileMenuOpen(false); }, [activeSection]);

  useActivityTracker({ spaceKey: 'espace-chef-secteur', isAuthenticated, identity: chef });

  // Déconnexion automatique après inactivité (durée : Paramètres > session).
  useSessionTimeout(null, () => handleLogout(), AUTH_KEY, { enabled: isAuthenticated });

  const handleLogin = useCallback((profile) => {
    setChef(profile);
    setIsAuthenticated(true);
    try { localStorage.setItem(AUTH_KEY, JSON.stringify({ isAuthenticated: true, chef: profile })); } catch { /* ignore */ }
  }, []);

  const handleLogout = useCallback(async () => {
    await supabase.auth.signOut().catch(() => {});
    clearNotifWatch(SPACE_KEY);
    localStorage.removeItem(AUTH_KEY);
    setIsAuthenticated(false);
    setChef(null);
    navigate('/');
  }, [navigate]);

  // ⚠ Tous les hooks doivent être appelés inconditionnellement, AVANT tout return
  // conditionnel (sinon « Rendered more hooks than during the previous render »).
  const { notifications: chefNotifications, totalCount: chefNotifCount, refresh: refreshChefNotifs } = useSpaceNotifications({
    spaceKey: SPACE_KEY,
    enabled: isAuthenticated && !!chef,
    context: { secteurNom: chef?.secteurEnCharge, caisse: caisseEnabled },
  });

  if (!isAuthenticated || !chef) {
    return <LoginPage onLogin={handleLogin} />;
  }

  const initials = `${chef.prenom?.charAt(0) || ''}${chef.nom?.charAt(0) || ''}`.toUpperCase() || 'CS';

  const navigationItems = visibleNavItems.map((item) => ({
    key: item.key,
    label: item.label,
    mobileLabel: SECTEUR_TAB_LABELS[item.key] || item.label,
    icon: React.createElement(item.icon),
    active: activeSection === item.key,
    onClick: () => setActiveSection(item.key),
  }));
  const notifReader = { id: chef.id, role: 'chef_secteur', nom: [chef.prenom, chef.nom].filter(Boolean).join(' '), agence: null };

  return (
    <SpaceShell
      profile={{
        photoUrl: chef.photo_url,
        initials,
        name: `${chef.prenom || ''} ${chef.nom || ''}`.trim(),
        role: 'Chef de secteur',
        // Secteur affiché dans le menu, sous le nom du client.
        place: userPlace({ secteur: chef.secteurEnCharge }),
        actions: (
          <>
            <NotificationBell notifications={chefNotifications} totalCount={chefNotifCount} onRefresh={refreshChefNotifs} reader={notifReader} />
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
          notifications={{ notifications: chefNotifications, reader: notifReader }}
          open={isProfileDialogOpen}
          onOpenChange={setIsProfileDialogOpen}
          table="chefs_secteur"
          spaceKey={SPACE_KEY}
          recordId={chef?.id}
          withPhoto
          photoPrefix="photos_chefs_secteur"
          currentPhotoUrl={chef?.photo_url || null}
          initialData={{ nom: chef?.nom, prenom: chef?.prenom, telephone: chef?.telephone, email: chef?.email }}
          onSaved={(fields) => {
            const updated = { ...chef, ...fields };
            setChef(updated);
            try { localStorage.setItem(AUTH_KEY, JSON.stringify({ isAuthenticated: true, chef: updated })); } catch { /* ignore */ }
          }}
        />
      )}
    >
      <NotifEnableBanner reader={notifReader} className="mb-4" />
      <PullToRefresh onRefresh={handlePullRefresh}>
      <motion.div
        key={`${activeSection}:${refreshKey}`}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
      >
        {activeSection === 'agences' && <AgencesSecteurSection chef={chef} />}
        {activeSection === 'pointages' && <PointagesSecteurSection chef={chef} />}
        {activeSection === 'planning-maintenance' && <MonPlanningTechnicien perimetre={{ kind: 'secteur', value: chef.secteurEnCharge }} />}
        {activeSection === 'maintenance' && <MaintenanceSecteurSection chef={chef} />}
        {activeSection === 'mobi' && <TerminauxMobiSupervision perimetre={{ kind: 'secteur', value: chef.secteurEnCharge }} spaceKey={SPACE_KEY} profile={chef?.appSpaceProfile} />}
        {activeSection === 'paiements' && <PaiementsSecteurSection chef={chef} />}
        {activeSection === 'caisse' && <CaisseSecteurSection chef={chef} />}
        {activeSection === 'chiffres-daffaires' && (
          <Suspense fallback={<div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>}>
            {chef.secteurEnCharge
              ? <CcopePage fixedSecteur={chef.secteurEnCharge} canWrite={false} />
              : <Card className="p-6 text-center text-sm text-muted-foreground">Aucun secteur n'est rattaché à votre fiche. Contactez l'exploitation.</Card>}
          </Suspense>
        )}
        {activeSection === 'rapports' && <RapportsSecteurSection chef={chef} />}
      </motion.div>
      </PullToRefresh>
    </SpaceShell>
  );
};

export default EspaceChefSecteurPage;
