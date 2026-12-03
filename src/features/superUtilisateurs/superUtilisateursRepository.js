// Seul accès aux super utilisateurs et au plafond des droits (client Supabase fourni par l'appelant).
// La base contrôle tout : seul un super utilisateur nomme, retire ou modifie un super utilisateur,
// et écrit le plafond (supabase/migrations/202612091200_super_utilisateurs.sql).
import { PLAFOND_SETTING_KEY, normalizePlafond, plafondValue } from './superUtilisateursModel.js';
import { createAccountsRepository } from '../comptes/accountsRepository.js';
import { EXPLOITATION_ACCESS_LEVELS, buildDefaultExploitationPermissions } from '../../lib/exploitationProfiles.js';

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

/** Migration 202612091200 pas encore appliquée (colonne ou fonction absente). */
export const isSuperUsersNotInstalledError = (error) => ['42703', 'PGRST204', 'PGRST202', '42883'].includes(error?.code)
  || /super_utilisateur|exploitation_mise_en_service/.test(String(error?.message || ''));

export function createSuperUtilisateursRepository(client) {
  const accounts = createAccountsRepository(client, 'profils_exploitation');
  return {
    /**
     * Crée ou modifie un super utilisateur et son compte de connexion (fonction admin-manage-user :
     * mot de passe jamais dans la fiche). `current` : fiche modifiée, ou null pour une création.
     */
    async saveSuperUser({ current = null, nom, prenom, email, telephone = '', statut = 'Actif', password = '' }) {
      const address = String(email).trim().toLowerCase();
      const account = await accounts.sync({ current, email: address, password });
      const fields = {
        nom: String(nom).trim(),
        prenom: String(prenom).trim(),
        email: address,
        telephone: String(telephone || '').trim() || null,
        statut,
        super_utilisateur: true,
        permissions: buildDefaultExploitationPermissions(EXPLOITATION_ACCESS_LEVELS.WRITE),
        auth_user_id: account.userId,
      };
      const { error } = current
        ? await client.from('profils_exploitation').update(fields).eq('id', current.id)
        : await client.from('profils_exploitation').insert(fields);
      if (error) {
        if (!current) await accounts.undo(account);
        throw error;
      }
      return { notice: account.notice || '' };
    },

    /** Nomme (true) ou retire (false) un super utilisateur. La base lui donne alors tous les droits. */
    async setSuperUser(profileId, isSuper) {
      return check(await client.from('profils_exploitation').update({ super_utilisateur: Boolean(isSuper) }).eq('id', profileId).select('id, super_utilisateur').single());
    },
    async loadPlafond() {
      const rows = check(await client.from('app_settings').select('id, value').eq('key', PLAFOND_SETTING_KEY).order('id', { ascending: false }).limit(1));
      return normalizePlafond(rows?.[0]?.value);
    },
    /** app_settings sans contrainte unique sur key : lecture puis mise à jour ou insertion. */
    async savePlafond(plafond) {
      const value = plafondValue(plafond);
      const rows = check(await client.from('app_settings').select('id').eq('key', PLAFOND_SETTING_KEY).order('id', { ascending: false }).limit(1));
      if (rows?.[0]) return check(await client.from('app_settings').update({ value }).eq('id', rows[0].id));
      return check(await client.from('app_settings').insert({ key: PLAFOND_SETTING_KEY, value }));
    },
    /** Existe-t-il un super utilisateur actif ? (null si inconnu : migration absente.) */
    async superUsersExist() {
      const { data, error } = await client.rpc('super_utilisateurs_existent');
      if (error) return isSuperUsersNotInstalledError(error) ? null : Promise.reject(error);
      return typeof data === 'boolean' ? data : null;
    },
    /** Mise en service : aucun profil Exploitation n'est encore lié à un compte (null si inconnu). */
    async isFirstSetup() {
      const { data, error } = await client.rpc('exploitation_mise_en_service');
      if (error) return isSuperUsersNotInstalledError(error) ? null : Promise.reject(error);
      // Réponse inattendue (fonction absente, autre serveur) : inconnu, l'appelant compte lui-même.
      return typeof data === 'boolean' ? data : null;
    },
  };
}
