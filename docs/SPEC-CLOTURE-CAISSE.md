# Clôture de caisse

Chaque soir, la guichetière déclare le montant qu'elle remet. Le chef d'agence confirme ce qu'il a reçu. Une fois l'état du système importé, l'application calcule l'écart avec le montant dû. Un écart hors tolérance doit être justifié, puis validé ou refusé par le chef d'agence. Les écarts négatifs répétés sont signalés au chef de secteur et à l'Exploitation.

Fonctionnalité `cloture-caisse`, **désactivée par défaut** (Profil et Fonctionnalité).

## Mise en service chez un client

1. Exécuter `supabase/migrations/202611281200_clotures_caisse.sql`, **après** le lot A (`202611261200_securite_lot_a.sql`). Résultat attendu : `Clôture de caisse installée, contrôlée par le lot A`.
2. Activer « Clôture de caisse » dans Espace Exploitation → Profil et Fonctionnalité. Les onglets des quatre espaces s'activent avec elle.
3. Régler la tolérance et l'alerte dans Paramètres → Clôture de caisse.

Si le lot A est relancé plus tard, relancer aussi cette migration : elle ajoute la clôture à la garde commune.

## Montant dû

Calculé par `dueOfAmounts` (`src/lib/salaryReconciliation.js`), règle partagée avec le Centre d'actions :

```
dû = enregistré − annulé − gains payés + avances − retraits
     (mt_enr)   (mt_anc+ane+anm+ans) (mt_pay) (m_avance) (m_retrait)
écart = montant reçu − dû      (négatif : manque ; positif : excédent)
```

Le dû est calculé par guichetière (code préposé = `operateur` de CCOPE) et par jour (`date_op`). Un jour postérieur au dernier jour importé est « en attente de l'état ». Un jour importé sans opération donne un dû de 0.

⚠ L'onglet Salaire (État Opérateur mensuel) et l'« État de caisse » de la guichetière calculent encore leur solde **sans** déduire les gains payés. Les aligner change la paie : décision à prendre à part.

## Parcours

| Étape | Qui | Écran | Effet |
|---|---|---|---|
| Déclarer le montant remis | Guichetière | Clôture de caisse | Statut `declaree`. Corrigeable jusqu'à la réception |
| Confirmer le montant reçu | Chef d'agence (Exploitation en écriture) | Clôtures de caisse → Recevoir | Statut `recue`. **Le versement du jour est remplacé** par ce montant (`versements_guichetieres`) |
| Saisir une clôture manquante | Chef d'agence | Ligne « Non déclarée » → Saisir | Déclarée et reçue en une fois |
| Enregistrer les écarts | Chef d'agence | Bouton « Enregistrer les écarts » | Fige `montant_du`, `ecart` et `hors_tolerance` d'après l'état du système |
| Justifier | Guichetière | Justifier (motif + explication) | Jusqu'à la décision |
| Trancher | Chef d'agence | Trancher → Valider / Refuser | Définitif. L'écart est figé |
| Suivre | Chef de secteur (lecture), Exploitation | Clôtures, Par guichetière, Écarts répétés | — |

États affichés (`assessCloture`) : À recevoir, En attente de l'état, Conforme, Écart à justifier, Justification à valider, Écart validé, Écart refusé, Non déclarée (une guichetière du périmètre a des opérations ce jour-là, sans clôture).

**Écarts répétés** : au moins `recidiveSeuil` écarts négatifs hors tolérance sur les `recidiveJours` derniers jours (3 sur 30 par défaut). Un écart validé compte toujours : il reste un manque. L'écart compté est celui affiché, sinon le dernier enregistré.

## Réglages (`app_settings/cloture_caisse`)

| Clé | Défaut | Bornes |
|---|---|---|
| `tolerance` | 0 | ≥ 0 (montant, en plus ou en moins) |
| `recidiveSeuil` | 3 | 1 à 31 |
| `recidiveJours` | 30 | 7 à 90 |

## Cloche

| Espace | Alerte |
|---|---|
| Guichetière | Écart de caisse à justifier |
| Chef d'agence | Caisses à recevoir ; écarts de caisse à trancher |
| Chef de secteur, Exploitation | Écarts de caisse répétés |

Relues à intervalle espacé (`resources.blockedDevices`), sans temps réel, et **aucune lecture tant que la fonctionnalité est désactivée**. Écouter une table absente chez un client ferait basculer toute la cloche en relecture chaque minute. Les écrans de clôture, eux, sont en temps réel (`useLiveRefresh`).

## Droits (base, lot A : `app_security.rule_cloture`)

- **Exploitation** en écriture sur État comptable : tout, y compris corriger après décision et supprimer.
- **Guichetière** : créer sa propre clôture, pour sa propre agence, au statut déclarée et sans écart. Modifier sa déclaration tant qu'elle n'est pas reçue. Justifier jusqu'à la décision.
- **Chef de l'agence de la clôture** : réception, rapprochement, décision. Créer une clôture pour une guichetière de son agence. Pas la déclaration ni la justification de la guichetière.
- Personne d'autre. Guichetière, date et agence d'une clôture ne changent jamais. Aucune modification après la décision (sauf Exploitation).
- Base : une clôture par guichetière et par jour ; pas de décision sans justification.

Tests : `tests/db/securite-lot-a.mjs` (cas « clôture de caisse »), `tests/unit/clotureCaisse.test.js`, `tests/38-cloture-caisse.spec.ts`.

## Code

| Fichier | Rôle |
|---|---|
| `src/features/caisse/clotureCaisseModel.js` | Règles pures : dû, écart, états, récidives, saisie |
| `src/features/caisse/clotureCaisseRepository.js` | Seul accès aux clôtures et à CCOPE pour ce domaine |
| `src/hooks/useClotureCaisse.js` | Chargement d'un périmètre et d'une période, temps réel |
| `src/components/caisse/` | Écran guichetière, écran de suivi partagé, dialogues |
| `src/components/parametres/ClotureCaisseSection.jsx` | Réglages |

## Limites connues

- Le code préposé de la fiche doit être identique à `operateur` dans CCOPE. Les lectures filtrent par code (comme la rentabilité Mobi) : un code saisi avec des espaces dans CCOPE ne serait pas rapproché.
- Pas de saisie hors-ligne : ce sont des montants d'argent, et le chef doit voir la déclaration au moment de la remise.
- Pas encore dans l'espace du directeur régional.
