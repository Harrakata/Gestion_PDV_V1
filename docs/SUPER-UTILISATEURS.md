# Super utilisateurs

Profils Exploitation réservés au fournisseur de service, isolés des utilisateurs que le client crée et gère lui-même.

## Mise en service

1. Exécuter `supabase/migrations/202612091200_super_utilisateurs.sql` (résultat : `Super utilisateurs installés`).
2. Redéployer la fonction des comptes : `supabase functions deploy admin-manage-user`.
3. Nommer le premier super utilisateur : tant qu'il n'en existe aucun, Fonctionnalités → Super utilisateurs s'affiche à tout profil Exploitation en écriture sur « Utilisateurs et Fonctionnalités », qui peut s'y nommer lui-même (ou nommer un autre profil). Ensuite, seuls les super utilisateurs voient ce sous-onglet. Aussi possible dans l'éditeur SQL :
   ```sql
   update public.profils_exploitation set super_utilisateur = true where lower(email) = lower('<e-mail>');
   ```
   À faire dès la mise en service : tant qu'aucun super utilisateur n'existe, n'importe quel profil en écriture sur les profils peut devenir le premier.

## Règles

| Règle | Où |
|---|---|
| Accès total : tous les menus en écriture, quels que soient les droits enregistrés | Base (`droits_super_utilisateur`, imposé à l'enregistrement) et application (connexion) |
| Invisibles : seuls les super utilisateurs lisent les fiches des super utilisateurs | Base (règle de lecture restrictive « Super utilisateurs reserves ») ; l'application les retire aussi de la liste Utilisateurs |
| Protégés : seul un super utilisateur nomme, modifie, retire ou supprime un super utilisateur | Base (garde `ac_super_utilisateurs`) ; comptes de connexion : `admin-manage-user` |
| Plafond : le client ne peut pas accorder à ses utilisateurs plus que « Droits accordables par le client » | Base (`droits_hors_plafond`, à chaque création ou changement de droits) ; l'application ne propose ni les onglets fermés ni les niveaux au-delà, ramène les droits au plafond (même quand un super utilisateur modifie un utilisateur ou un profil type du client) et compte le total « sur N » sur les seuls onglets accordables |
| Le plafond (`app_settings/droits_accordables`) ne s'écrit que par un super utilisateur | Base (garde `ac_super_utilisateurs` sur `app_settings`) |

Un sous-onglet ne dépasse jamais son onglet : le plafond d'une clé est le plus restrictif entre elle et ses parents. Abaisser le plafond ne modifie pas les profils existants : il s'applique à leur prochain enregistrement.

L'éditeur SQL et les fonctions serveur (service_role) ne sont pas contrôlés par la base ; `admin-manage-user` applique la même règle aux comptes.

**Mise en service de l'espace** (premier compte, sans profil) : la connexion interroge `exploitation_mise_en_service()`, qui voit aussi les super utilisateurs, cachés à l'application. Avant la migration, l'ancien comptage reste utilisé.

## Écran

Espace Exploitation → Fonctionnalités → **Super utilisateurs** (visible des seuls super utilisateurs) :
- liste des super utilisateurs : « Créer » (fiche et compte de connexion, mot de passe initial), modifier (identité, e-mail, statut, nouveau mot de passe facultatif), « Retirer » (sauf le dernier) ; le compte passe par `createAccountsRepository` et `admin-manage-user`, jamais de mot de passe dans la fiche ;
- « Transférer en super utilisateur » un profil Exploitation du client ;
- **Droits accordables par le client** : niveau maximal par onglet et sous-onglet (Aucun accès, Lecture, Écriture).

## Code

| Fichier | Rôle |
|---|---|
| `src/features/superUtilisateurs/superUtilisateursModel.js` | Plafond : niveau maximal d'une clé, droits ramenés au plafond |
| `src/features/superUtilisateurs/superUtilisateursRepository.js` | Seul accès : nommer / retirer, plafond, mise en service |
| `src/components/SuperUtilisateursPanel.jsx` | Sous-onglet Super utilisateurs |
| `supabase/functions/_shared/accountManager.js` | Comptes des super utilisateurs réservés aux super utilisateurs |

Tests : `tests/unit/superUtilisateurs.test.js`, `tests/unit/accountManager.test.js`, `tests/db/securite-lot-a.mjs` (règles en base), `tests/40-settings-sections.spec.ts` (écrans).
