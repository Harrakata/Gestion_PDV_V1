import { MANAGED_SPACE_TABLES } from './profileModel.js';

// Le client est fourni par l'appelant pour garder les requêtes testables sans connexion réseau.

/** Émis après l'enregistrement d'un profil Exploitation : l'espace relit aussitôt les droits de la personne connectée. */
export const EXPLOITATION_PROFILES_UPDATED_EVENT = 'exploitation-profiles-updated';
export const notifyExploitationProfilesUpdated = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EXPLOITATION_PROFILES_UPDATED_EVENT));
};

/** Profil Exploitation de la personne connectée (droits à jour). */
export const fetchOwnExploitationProfile = (client, profileId) =>
  // Tout le profil : l'indicateur super_utilisateur n'existe qu'après la migration 202612091200.
  client.from('profils_exploitation').select('*').eq('id', profileId).maybeSingle();
export const fetchProfilesAndTemplates = (client) => Promise.all([
  client.from('profils_exploitation').select('*').order('created_at', { ascending: false }),
  client.from('profil_utilisateur_templates').select('*').order('nom', { ascending: true }),
]);

export const fetchManagedSpaceUsers = async (spaces, client) => {
  const results = await Promise.all(spaces.map(async (space) => {
    const config = MANAGED_SPACE_TABLES[space.spaceKey];
    if (!config) return { spaceKey: space.spaceKey, data: [], error: null, config: null };

    let query = client.from(config.table).select(config.select).order(config.orderColumn, { ascending: true });
    if (config.currentFilter) {
      query = query.eq(config.currentFilter.column, config.currentFilter.value);
    }

    const { data, error } = await query;
    return { spaceKey: space.spaceKey, data: error ? [] : (data || []), error, config };
  }));

  return {
    users: Object.fromEntries(results.map(({ spaceKey, data }) => [spaceKey, data])),
    errors: results.filter(({ error }) => error),
  };
};
