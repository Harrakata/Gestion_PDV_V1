import { supabase } from '@/lib/supabaseClient';
import { presenceThresholds } from '@/lib/resourceMode';

export const ACTIVITY_SESSIONS_TABLE = 'activites_sessions';
export const ACTIVITY_EVENTS_TABLE = 'activites_evenements';

// Libellés lisibles pour chaque espace applicatif.
export const ACTIVITY_SPACE_LABELS = {
  'espace-exploitation': 'Exploitation',
  'espace-chef-agence': "Chef d'agence",
  'espace-chef-secteur': 'Chef de secteur',
  'espace-guichetiere': 'Guichetière',
  'espace-technicien': 'Technicien',
  'espace-directeur-regional': 'Directeur régional',
  'espace-directeur-general': 'Directeur général',
};

/** Espaces applicatifs, dans l'ordre des filtres. */
export const APP_SPACE_KEYS = Object.keys(ACTIVITY_SPACE_LABELS);

export const getActivitySpaceLabel = (spaceKey) =>
  ACTIVITY_SPACE_LABELS[spaceKey] || spaceKey || 'Espace inconnu';

// Seuils (ms) de calcul de l'état temps réel, selon la fréquence du signal (mode de ressources).
export const { online: ACTIVITY_ONLINE_THRESHOLD_MS, idle: ACTIVITY_IDLE_THRESHOLD_MS } = presenceThresholds();

export const ACTIVITY_STATUS = {
  ONLINE: 'online',
  IDLE: 'idle',
  OFFLINE: 'offline',
};

export const ACTIVITY_STATUS_META = {
  [ACTIVITY_STATUS.ONLINE]: { label: 'En ligne', tone: 'success' },
  [ACTIVITY_STATUS.IDLE]: { label: 'Inactif', tone: 'warning' },
  [ACTIVITY_STATUS.OFFLINE]: { label: 'Hors ligne', tone: 'neutral' },
};

export const EVENT_TYPE_META = {
  login: { label: 'Connexion', className: 'bg-success-muted text-success-muted-foreground' },
  navigation: { label: 'Navigation', className: 'bg-info-muted text-info-muted-foreground' },
  logout: { label: 'Déconnexion', className: 'bg-destructive/10 text-destructive' },
};

/**
 * Calcule l'état d'une session à partir de last_seen_at / ended_at.
 * @param {{last_seen_at?: string, ended_at?: string|null}} session
 * @param {number} [now] timestamp de référence (ms)
 */
export const computeActivityStatus = (session, now = Date.now()) => {
  if (!session) return ACTIVITY_STATUS.OFFLINE;
  if (session.ended_at) return ACTIVITY_STATUS.OFFLINE;
  const lastSeen = session.last_seen_at ? new Date(session.last_seen_at).getTime() : 0;
  const elapsed = now - lastSeen;
  if (elapsed <= ACTIVITY_ONLINE_THRESHOLD_MS) return ACTIVITY_STATUS.ONLINE;
  if (elapsed <= ACTIVITY_IDLE_THRESHOLD_MS) return ACTIVITY_STATUS.IDLE;
  return ACTIVITY_STATUS.OFFLINE;
};

const PATH_LABEL_OVERRIDES = {
  'mon-planning': 'Mon Planning',
  'mes-guichetieres': 'Mes Guichetières',
  'mes-pointages': 'Mes Pointages',
  'maintenance-terminaux': 'Maintenance Terminaux',
  'zones-techniciens': 'Zones techniciens',
  'campagnes': 'Campagnes',
  'ma-zone': 'Ma zone',
  'suivi-pointage': 'Suivi Pointage',
  'points-vente-mobi': 'Points de Vente Mobi',
  'mes-points-vente-mobi': 'Mes Points de Vente Mobi',
  'paiement-gros-gain': 'Paiement Gros Gain',
  'etat-caisse': 'État de Caisse',
  'cloture-caisse': 'Clôture de caisse',
  'clotures-caisse': 'Clôtures de caisse',
  'chiffres-daffaires': 'États comptables',
  'validation-paiement-gain': 'Directeurs',
  'autorisation-paiement-gain': 'Autorisation Paiement Gain',
  'etat-planning-general': 'État Planning Général',
  'referentiel-parametres': 'Référentiel Paramètres',
  'profils-exploitation': 'Utilisateurs',
  fonctionnalites: 'Fonctionnalités',
  'activites-utilisateurs': 'Activités utilisateurs',
  'activites-et-audit': 'Activités et Audit',
  'terminaux-mobi': 'Terminaux Mobi',
  'chefs-agence': "Chefs d'agence",
};

/**
 * Transforme un pathname applicatif en libellé lisible (dernier segment).
 */
export const prettifyActivityPath = (pathname) => {
  if (!pathname) return 'Accueil';
  const segments = String(pathname).split('/').filter(Boolean);
  const last = segments[segments.length - 1] || '';
  if (PATH_LABEL_OVERRIDES[last]) return PATH_LABEL_OVERRIDES[last];
  if (!last) return 'Accueil';
  return last
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

/**
 * Construit une identité normalisée à partir des données utilisateur d'un espace.
 * Tolérant aux différentes formes de userData selon les espaces.
 */
export const buildActivityIdentity = (raw) => {
  if (!raw) return null;
  const userKey = String(
    raw.userKey ??
      raw.auth_user_id ??
      raw.id ??
      raw.matricule ??
      raw.codePrepose ??
      raw.email ??
      ''
  ).trim();

  if (!userKey) return null;

  const composedName = [raw.prenom, raw.nom].filter(Boolean).join(' ').trim();
  const displayName = String(
    raw.displayName ||
      raw.nomComplet ||
      raw.nomChef ||
      composedName ||
      raw.email ||
      raw.matricule ||
      'Utilisateur'
  ).trim();

  return {
    userKey,
    displayName: displayName || 'Utilisateur',
    email: raw.email ? String(raw.email).trim().toLowerCase() : null,
    role: raw.role || raw.fonction || (raw.isAdmin ? 'Administrateur' : null) || null,
  };
};

/**
 * Démarre (insère) une session d'activité et renvoie son id, ou null en cas d'échec.
 */
export const startActivitySession = async ({ spaceKey, identity, path }) => {
  if (!spaceKey || !identity?.userKey) return null;
  try {
    const { data, error } = await supabase
      .from(ACTIVITY_SESSIONS_TABLE)
      .insert({
        space_key: spaceKey,
        user_key: identity.userKey,
        user_email: identity.email,
        user_name: identity.displayName,
        user_role: identity.role,
        current_path: path || null,
        nav_count: 0,
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
      })
      .select('id')
      .single();
    if (error) throw error;
    return data?.id || null;
  } catch (err) {
    console.warn('[userActivity] startActivitySession échec :', err?.message || err);
    return null;
  }
};

/**
 * Met à jour le last_seen_at (+ chemin courant) d'une session (heartbeat).
 */
export const touchActivitySession = async (sessionId, { path } = {}) => {
  if (!sessionId) return;
  try {
    const payload = { last_seen_at: new Date().toISOString(), ended_at: null };
    if (path) payload.current_path = path;
    await supabase.from(ACTIVITY_SESSIONS_TABLE).update(payload).eq('id', sessionId);
  } catch (err) {
    console.warn('[userActivity] touchActivitySession échec :', err?.message || err);
  }
};

/**
 * Clôture une session (déconnexion / fermeture), avec la dernière navigation si elle n'est pas
 * encore enregistrée.
 */
export const endActivitySession = async (sessionId, { path, navCount } = {}) => {
  if (!sessionId) return;
  try {
    const nowIso = new Date().toISOString();
    await supabase
      .from(ACTIVITY_SESSIONS_TABLE)
      .update({
        ended_at: nowIso,
        last_seen_at: nowIso,
        ...(path ? { current_path: path } : {}),
        ...(typeof navCount === 'number' ? { nav_count: navCount } : {}),
      })
      .eq('id', sessionId);
  } catch (err) {
    console.warn('[userActivity] endActivitySession échec :', err?.message || err);
  }
};

/** Ligne du journal d'activité. `at` : date de l'évènement s'il est enregistré plus tard. */
const toEventRow = ({ sessionId, spaceKey, identity, eventType, path, label, at }) => ({
  session_id: sessionId || null,
  space_key: spaceKey,
  user_key: identity.userKey,
  event_type: eventType,
  path: path || null,
  label: label || null,
  ...(at ? { created_at: at } : {}),
});

/**
 * Journalise un ou plusieurs évènements d'activité (login / navigation / logout).
 */
export const logActivityEvent = async (eventOrEvents) => {
  const rows = [eventOrEvents].flat()
    .filter(({ spaceKey, identity, eventType }) => spaceKey && identity?.userKey && eventType)
    .map(toEventRow);
  if (!rows.length) return;
  try {
    await supabase.from(ACTIVITY_EVENTS_TABLE).insert(rows.length === 1 ? rows[0] : rows);
  } catch (err) {
    console.warn('[userActivity] logActivityEvent échec :', err?.message || err);
  }
};

/**
 * Incrémente le compteur de navigation d'une session et met à jour le chemin.
 */
export const bumpActivityNavigation = async (sessionId, { path, navCount } = {}) => {
  if (!sessionId) return;
  try {
    const payload = {
      last_seen_at: new Date().toISOString(),
      current_path: path || null,
      ended_at: null,
    };
    if (typeof navCount === 'number') payload.nav_count = navCount;
    await supabase.from(ACTIVITY_SESSIONS_TABLE).update(payload).eq('id', sessionId);
  } catch (err) {
    console.warn('[userActivity] bumpActivityNavigation échec :', err?.message || err);
  }
};
