import { useCallback, useEffect, useState } from 'react';
import { APP_SPACE_TAB_SETTINGS_KEY, isAppSpaceUserTabAllowed, normalizeAppSpaceTabFunctionalities } from '@/lib/exploitationProfiles';

const readSettings = () => {
  try {
    return normalizeAppSpaceTabFunctionalities(JSON.parse(localStorage.getItem(APP_SPACE_TAB_SETTINGS_KEY) || '{}'));
  } catch {
    return normalizeAppSpaceTabFunctionalities({});
  }
};

/**
 * Sous-onglet d'un espace activé ? Réglage de l'espace (Profil et Fonctionnalité, suivi en direct
 * par l'event `app-space-tabs-updated`) et profil de l'utilisateur.
 * @param spaceKey  'espace-chef-agence', 'espace-technicien'…
 * @param profile   profil d'espace de l'utilisateur (appSpaceProfile), facultatif
 * @returns (cléDuSousOnglet) => boolean
 */
export function useSpaceTabEnabled(spaceKey, profile = null) {
  const [settings, setSettings] = useState(readSettings);
  useEffect(() => {
    const handler = (event) => setSettings(normalizeAppSpaceTabFunctionalities(event.detail || {}));
    window.addEventListener('app-space-tabs-updated', handler);
    return () => window.removeEventListener('app-space-tabs-updated', handler);
  }, []);
  return useCallback((key) => settings?.[spaceKey]?.[key] !== false && isAppSpaceUserTabAllowed(profile, key), [settings, spaceKey, profile]);
}

export default useSpaceTabEnabled;
