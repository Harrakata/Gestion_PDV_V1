// Filtres de l'écran Activités utilisateurs : règles pures (sessions déjà lues).
import { isMobileDevice } from '../passkeys/passkeysModel.js';

export const DEVICE_OPTIONS = [
  { value: 'telephone', label: 'Téléphone / tablette' },
  { value: 'ordinateur', label: 'Ordinateur' },
];

export const DURATION_OPTIONS = [
  { value: 'courte', label: 'Moins de 5 min', max: 5 },
  { value: 'moyenne', label: '5 à 30 min', max: 30 },
  { value: 'longue', label: '30 min à 2 h', max: 120 },
  { value: 'tres_longue', label: 'Plus de 2 h', max: Infinity },
];

export const EMPTY_ACTIVITY_FILTERS = Object.freeze({ term: '', spaces: [], statuses: [], roles: [], devices: [], durations: [] });

/** Appareil de la session, d'après son navigateur ; null si inconnu. */
export function deviceOf(session) {
  if (!session?.user_agent) return null;
  return isMobileDevice({ userAgent: session.user_agent }) ? 'telephone' : 'ordinateur';
}

/** Durée de la session en minutes (jusqu'à la fin, sinon jusqu'à la dernière activité). */
export function sessionMinutes(session) {
  const start = new Date(session?.started_at).getTime();
  const end = new Date(session?.ended_at || session?.last_seen_at).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, (end - start) / 60000);
}

export function durationOf(session) {
  const minutes = sessionMinutes(session);
  return DURATION_OPTIONS.find((option) => minutes < option.max)?.value || 'tres_longue';
}

/** Libellé lisible d'un rôle enregistré (« chef_agence » → « Chef agence »). */
export function roleLabel(role) {
  const text = String(role || '').replace(/[_-]+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Sans rôle';
}

const DIMENSIONS = {
  spaces: (session) => session.space_key,
  statuses: (session) => session._status,
  roles: (session) => session.user_role || '',
  devices: (session) => deviceOf(session),
  durations: (session) => durationOf(session),
};

const matchesTerm = (session, term) => {
  const value = String(term || '').trim().toLowerCase();
  if (!value) return true;
  return `${session.user_name || ''} ${session.user_email || ''} ${session.user_role || ''}`.toLowerCase().includes(value);
};

/**
 * La session répond-elle aux filtres ? Chaque dimension vide = tout.
 * @param except dimension ignorée (pour compter les choix d'un filtre sans qu'il se restreigne lui-même)
 */
export function matchesActivityFilters(session, filters, except = null) {
  if (!matchesTerm(session, filters.term)) return false;
  return Object.entries(DIMENSIONS).every(([dimension, valueOf]) => {
    if (dimension === except) return true;
    const selected = filters[dimension] || [];
    return selected.length === 0 || selected.includes(valueOf(session));
  });
}

/** Nombre de sessions par valeur d'une dimension, selon les AUTRES filtres. */
export function countByDimension(sessions, filters, dimension) {
  const valueOf = DIMENSIONS[dimension];
  return sessions.reduce((counts, session) => {
    if (!matchesActivityFilters(session, filters, dimension)) return counts;
    const value = valueOf(session);
    counts[value] = (counts[value] || 0) + 1;
    return counts;
  }, {});
}

/** Nombre de filtres actifs (recherche comprise). */
export const activeFilterCount = (filters) => (String(filters.term || '').trim() ? 1 : 0)
  + Object.keys(DIMENSIONS).reduce((total, dimension) => total + ((filters[dimension] || []).length ? 1 : 0), 0);

/** Rôles présents dans les sessions, triés par libellé. */
export const rolesOf = (sessions) => Array.from(new Set(sessions.map((session) => session.user_role || '')))
  .sort((a, b) => roleLabel(a).localeCompare(roleLabel(b)));
