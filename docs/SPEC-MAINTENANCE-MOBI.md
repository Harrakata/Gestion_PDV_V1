# Maintenance des terminaux MOBI

L'Exploitation **planifie** les interventions (date, créneau, technicien). Le technicien intervient sur un point de vente Mobi (préventive ou curative) et peut **remplacer** le terminal par un terminal du stock disponible. L'intervention est signée par le **technicien** et par le **chef d'agence ou la guichetière**. Le terminal retiré part au **stock défectueux**, que l'Exploitation répare à l'**atelier**.

Fonctionnalité : celle des points de vente Mobi (`point-de-vente-mobi`). Écrans désactivables un à un dans Fonctionnalités → Espaces.

## Mise en service

1. Exécuter `supabase/migrations/202612011200_mobi_maintenance.sql` (après la création de `terminaux_mobi` et `points_vente_mobi`, cf. `database_setup.md`). Résultat attendu : `Maintenance MOBI installée`. Migration relançable : la relancer ajoute la planification si une version précédente avait déjà été appliquée.
2. Compléter si besoin les codes dans Terminaux MOBI → Atelier → Code panne (codes de départ : 6 pannes, 2 actions de réparation).
3. Demandes de modification du planning : exécuter `supabase/migrations/202612071200_mobi_planning_demandes.sql` (résultat : `Demandes de modification du planning MOBI installées`). Sans elle, un clic du technicien sur une intervention planifiée ouvre directement la fiche, et les cartes de demandes affichent « non installées ».

Avant la migration, les écrans affichent « non installé » ; le parc et la configuration des points de vente fonctionnent comme avant.

## Règles

**État d'un terminal** (Parc Terminaux MOBI) : *Assigné* s'il équipe un point de vente actif ; sinon *Défectueux* ou *Hors service* selon son état technique ; sinon *Inactif* (statut) ou *Disponible*. Seul un terminal disponible peut être affecté (Configurer) ou servir de remplacement.

**Intervention** (Espace Technicien → Terminaux MOBI) :

| Champ | Règle |
|---|---|
| Point de vente | Un point de vente actif |
| Type | Préventive ou curative ; une curative demande un code panne |
| Remplacer | Terminal choisi dans le stock disponible, différent de celui en place |
| Signatures | Deux signatures sur l'appareil du technicien, toutes deux obligatoires : le **technicien**, et le **chef d'agence ou la guichetière** (nom prérempli : la guichetière du point de vente, ou le chef de l'agence) |

Avec remplacement, la base fait tout ou rien (`mobi_enregistrer_intervention`) : le point de vente reçoit une nouvelle version datée du jour avec le nouveau terminal (l'ancienne s'arrête la veille ; une version commencée le jour même est corrigée sur place, comme dans Configurer), l'ancien terminal passe *défectueux*, l'intervention est enregistrée avec sa signature.

**Planification** (Exploitation → Terminaux MOBI → Planification) : une intervention prévue par point de vente, jour et créneau (matin, après-midi), confiée à un technicien, préventive ou curative, avec consignes. Plusieurs points de vente se planifient d'un coup (même jour, même technicien). Avec Zones techniciens, le technicien de la zone de l'agence est proposé. Un point de vente n'a qu'une intervention planifiée par jour (garanti par la base). États : à venir, aujourd'hui, **en retard** (date passée sans intervention), réalisée, annulée. Seule une intervention encore planifiée se modifie ou s'annule. Le technicien est prévenu (notification « Planning d'intervention ») à la création, à la modification et à l'annulation.

Le technicien voit ses interventions planifiées (en retard et 14 prochains jours) en tête de son onglet Terminaux MOBI ; « Réaliser » préremplit l'intervention. À l'enregistrement, la base passe la planification à *réalisée* (même opération ; refusé si elle est déjà réalisée, annulée ou concerne un autre point de vente).

**Demandes de modification du planning** (même circuit que le 20XX) :
- **Technicien** (Terminaux MOBI) : un clic sur une intervention planifiée propose « Réaliser l'intervention » ou, si elle est à venir et sans demande en cours, « Demander une modification » : indisponibilité ou changement de date (date à venir, différente), avec un motif. Sous le calendrier : « Mes interventions effectuées » (ce mois-ci) et « Mes demandes de modification » (suivi).
- **Chef d'agence** (Terminaux MOBI → Planification) : demandes de son agence ; Valider la transmet à l'Exploitation, Refuser la clôt.
- **Exploitation** (Terminaux MOBI → Planification) : Valider applique la modification au planning (intervention annulée, ou déplacée à la date souhaitée si le point de vente n'a rien ce jour-là) ; Refuser la clôt.
- **Cloche** : « Demandes de planning MOBI » chez le chef d'agence (à valider pour son agence) et l'Exploitation (en attente exploitation) ; « Vos demandes de planning MOBI » chez le technicien (en cours). Arrivée en temps réel ; sans temps réel, relue au rythme espacé `resources.blockedDevices` (budget de `tests/34`).
- Une seule demande en cours par intervention (garanti par la base). Le traitement passe par `mobi_demande_traiter` : la demande et le planning changent ensemble. Statuts : ceux du 20XX (`src/lib/maintenancePlanningRequests.js`).

**Atelier** (Exploitation → Terminaux MOBI → Atelier) :

| Sous-onglet | Contenu |
|---|---|
| Code panne | Codes panne et actions de réparation : ajout, modification, désactivation (un code désactivé reste dans l'historique) |
| Stock défectueux | Terminaux défectueux, avec l'intervention qui les a retirés (date, point de vente, panne, technicien) |
| Réparer | 1. Diagnostic (panne constatée, observations) → 2. actions réalisées (au moins une si réparé) → 3. résultat : *réparé* (retour au stock disponible) ou *hors service* (terminal désactivé). Historique des réparations |

**Interventions faites hors planning** : tous les calendriers (Planification MOBI de chaque espace, Mon planning, Planning Maintenance) les affichent aussi, à l'état *Réalisée* (« Hors planning » dans le détail, avec la fiche si elle existe). Elles sont relues à un rythme espacé (`resources.blockedDevices`) et à chaque changement de période. Le Planning 20XX de l'Exploitation les affichait déjà.

**Planning MOBI hors Exploitation** (même composant `PlanificationMobi`, en lecture) :
- **Chef d'agence** : Point de Vente Mobi → sous-onglet « Planification » (activable : `points-vente-mobi.planification`), limité aux points de vente de son agence.
- **Technicien** : Terminaux MOBI → sous-onglet « Mon planning Terminaux MOBI » (activable : `mobi.planning`), limité à ses interventions. Un clic sur une intervention à venir ouvre « Réaliser ».

**Mon planning (technicien)** : premier onglet de l'espace, et page d'arrivée (`MonPlanningTechnicien`, `src/features/planning/technicienPlanningRepository.js`).
- Il regroupe ses plannings Terminaux 20XX et Terminaux MOBI, dont les interventions de campagne.
- KPI de la période affichée ; calendrier, liste et carte.
- Filtres : terminaux, zone (si Zones techniciens est active), campagne, région, agence, point de vente, créneau, état.
- Le planning est relu au plus toutes les 5 minutes, pour tenir dans le budget de lectures du technicien (`tests/34`).

**Planning Maintenance (chef d'agence)** : même composant, limité à son agence (`agence_nom`), en lecture seule.
- Il regroupe les plannings Terminaux 20XX et Terminaux MOBI, campagnes comprises.
- Filtres : campagne, terminaux, point de vente, technicien, créneau, état.
- Les menus du chef d'agence sont renommés « Terminaux 20XX » (ex-Maintenance Terminaux) et « Terminaux MOBI » (ex-Point de Vente Mobi).

## Données

| Table | Contenu |
|---|---|
| `terminaux_mobi.etat_technique` | `operationnel`, `defectueux`, `hors_service` |
| `mobi_planning` | Interventions planifiées : jour, créneau, technicien, statut (`planifiee`, `realisee`, `annulee`), intervention réalisée, campagne d'origine |
| `mobi_codes` | Codes `panne` et `reparation` |
| `mobi_interventions` | Interventions, remplacement, signataire et signatures (technicien et agence, images PNG) |
| `mobi_reparations` | Réparations : diagnostic, actions, résultat |
| `mobi_planning_demandes` | Demandes de modification du planning : type, date souhaitée, motif, statut, traitements du chef et de l'Exploitation |

Écritures de l'application : codes par l'Exploitation (droit d'écriture sur Terminaux MOBI, contrôlé par l'application) ; interventions et réparations par les deux fonctions de la base. Les tables sont ouvertes aux comptes connectés (RLS), comme `terminaux_mobi` et `points_vente_mobi` : pas encore de contrôle par rôle en base (lot de sécurité à venir).

## Code

| Fichier | Rôle |
|---|---|
| `src/features/mobi/mobiMaintenanceModel.js` | Règles pures : contrôles d'intervention et de réparation, stock défectueux, codes |
| `src/features/mobi/mobiMaintenanceRepository.js` | Seul accès aux tables et fonctions de maintenance MOBI |
| `src/features/mobi/mobiPlanningModel.js` | Règles pures de planification : état (en retard…), contrôles, lignes créées, à faire du technicien |
| `src/features/mobi/mobiDemandesModel.js` / `mobiDemandesRepository.js` | Demandes de modification du planning : règles et seul accès (`mobi_planning_demandes`, `mobi_demande_traiter`) |
| `src/lib/mobiParc.js` | État d'un terminal dans le parc, stock disponible |
| `src/components/mobi/` | Parc, Atelier, intervention du technicien, zone de signature |

Tests : `tests/unit/mobiMaintenance.test.js`, `tests/unit/mobiPlanning.test.js`, `tests/unit/mobiParc.test.js`, `tests/db/mobi-maintenance.mjs` (PGlite : remplacement, refus, atelier, planification), `tests/42-terminaux-mobi.spec.ts` (écrans).

## Limites connues

- Pas de saisie hors-ligne de l'intervention MOBI.
- La signature est faite sur l'appareil du technicien, sauf avec la fonctionnalité « Validation des interventions MOBI » (validation à distance par le chef d'agence ou la guichetière, voir `docs/SPEC-VALIDATION-INTERVENTIONS.md`).
- Pas encore de contrôle des écritures par rôle en base (comme le reste des tables Mobi).
