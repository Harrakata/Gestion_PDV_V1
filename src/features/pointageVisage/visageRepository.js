// Seul accès à la base pour la vérification du visage au pointage (clients reçus en argument).
import { visageDecisionFields } from './visageModel.js';

/**
 * @param client       client de l'écran (décision du chef d'agence)
 * @param verifyClient client SANS session enregistrée (publicSupabase) : vérifier le mot de passe du
 *                     chef n'ouvre ni ne remplace aucune session sur l'appareil.
 */
export function createPointageVisageRepository(client, verifyClient = client) {
  return {
    /**
     * Validation sur place : le chef d'agence connecté sur cet appareil (Espace Chef d'agence)
     * confirme son mot de passe.
     * @param chefEmail e-mail du compte du chef connecté (cf. chefAgenceAccountEmail)
     */
    async verifyChefPassword(chefEmail, password) {
      if (!chefEmail) throw Object.assign(new Error('Aucun chef d’agence connecté sur cet appareil.'), { code: 'no_session' });
      const { data, error } = await verifyClient.auth.signInWithPassword({ email: chefEmail, password });
      if (error || !data?.user) throw Object.assign(new Error('Mot de passe incorrect.'), { code: 'invalid_credentials' });
      return true;
    },

    /** Décision du chef d'agence sur un pointage « à vérifier » (accepte | refuse). */
    async decide(pointageId, decision, chefNom) {
      const fields = visageDecisionFields(decision, chefNom);
      const { error } = await client.from('pointages').update(fields).eq('id', pointageId).eq('visage_statut', 'a_verifier');
      if (error) throw error;
      return fields;
    },
  };
}

/** E-mail du compte du chef d'agence connecté sur l'appareil (session de l'Espace Chef d'agence). */
export function chefAgenceAccountEmail(storage, storageKey) {
  try {
    return JSON.parse(storage?.getItem(storageKey) || 'null')?.user?.email || null;
  } catch {
    return null;
  }
}
