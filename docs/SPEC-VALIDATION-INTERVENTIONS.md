# Validation des interventions à distance

Le technicien signe seul l'intervention et l'**envoie pour validation**. Le chef d'agence (Terminaux 20XX), ou le chef d'agence ou la guichetière au choix du technicien (Terminaux MOBI), la **signe et la valide** depuis son espace, ou la **refuse** avec un motif. Tant qu'elle n'est pas validée, rien n'est enregistré : ni l'intervention, ni le remplacement (pièce ou terminal), ni la fiche.

Deux fonctionnalités indépendantes (Profil et Fonctionnalité), désactivées par défaut :

| Fonctionnalité | Clé | Destinataire |
|---|---|---|
| Validation des interventions 20XX | `validation-intervention-20xx` | Chef d'agence de l'agence |
| Validation des interventions MOBI | `validation-intervention-mobi` | Chef d'agence ou guichetière du point de vente (choix du technicien) |

Désactivée : fonctionnement d'avant, les deux signatures se font sur l'appareil du technicien.

## Mise en service

1. Exécuter `supabase/migrations/202612051200_validation_interventions.sql` (après `202612011200_mobi_maintenance.sql`). Résultat attendu : `Validation des interventions installée`. Migration relançable.
2. Activer une ou les deux fonctionnalités dans Espace Exploitation → Profil et Fonctionnalité.
3. Facultatif : Notifications → type « Validation d'intervention » (activé par défaut).

## Parcours

**Technicien** (Terminaux 20XX → Faire une maintenance ; Terminaux MOBI → Fiche d'intervention)
1. Saisie comme avant, puis signature du technicien seule. MOBI : choix du signataire (chef d'agence ou guichetière, nom prérempli).
2. « Envoyer pour validation » : la demande part, le destinataire reçoit une notification push. Connexion obligatoire (pas d'envoi hors-ligne).
3. « Mes interventions à faire valider » : demandes en attente (bouton **Relancer**, au plus une fois toutes les 30 minutes), refusées avec leur motif (« J'ai compris »), validées depuis moins de 7 jours (« Voir la fiche »).

**Chef d'agence** (Planning Maintenance)
- Encart « Interventions à valider » en tête, et état **À valider** dans le calendrier et la liste : un clic ouvre la fenêtre de validation.
- La fenêtre montre l'intervention (sous-ensembles, codes, remplacements, commentaire, photos, signature du technicien). « Valider et signer » ou « Refuser » (motif obligatoire).

**Guichetière** (Mes points de vente Mobi) : même encart et même fenêtre, pour les interventions MOBI qui lui sont adressées.

**Cloche** : « Interventions à valider » (chef d'agence, guichetière) ; pour le technicien, « Intervention(s) validée(s) » et « Intervention(s) refusée(s) ». Relue au rythme habituel de la cloche ; la notification push (validée, refusée, à valider, rappel) prévient tout de suite.

**Technicien prévenu de la validation** : notification push et cloche. La cloche mène à « Mon planning », où « Mes interventions à faire valider » s'affiche dès qu'il y a une demande à suivre (badge « Nouveau » sur les validations pas encore vues, fiche à portée de main). Une validation affichée est marquée vue (`validation_vue_le`) et quitte la cloche.

## Règles

| Règle | Où |
|---|---|
| Une seule demande en attente par terminal 20XX et par point de vente MOBI | Base (`validation_intervention_demander`) |
| Une pièce ou un terminal de remplacement n'est réservé que par une demande en attente ; il disparaît des choix des autres techniciens | Base + écrans |
| MOBI : une intervention planifiée envoyée reste « planifiée » (affichée « En attente de validation ») jusqu'à la validation | Base + écran technicien |
| Relance : 30 minutes après la demande ou le dernier rappel | Base (`validation_intervention_relancer`) + `RAPPEL_INTERVALLE_MINUTES` |
| Validation : signature et nom du signataire obligatoires ; une demande ne se valide ou ne se refuse qu'une fois | Base (`validation_intervention_valider`, `_refuser`) |
| À la validation, tout ou rien : 20XX → intervention (statut *Terminée*, datée du passage du technicien), pièces remplacées, stock défectueux ; MOBI → `mobi_enregistrer_intervention` (remplacement du terminal, planning *réalisé*) | Base |
| La pièce ou le terminal n'est plus disponible au moment de la validation (monté ailleurs, en panne…) : la validation est refusée, la demande reste en attente ; le chef peut alors la refuser | Base |
| Fiche : générée par l'appareil du validateur après la validation, archivée (`validations_maintenance/` ou `validations_mobi/`) et rattachée à l'intervention. En cas d'échec, « Générer la fiche » (validateur ou technicien) | Écrans + `validation_intervention_fiche` |
| Refus : rien n'est écrit ; la réservation est libérée ; le technicien peut refaire l'intervention | Base |

## Données

`interventions_validations` : une ligne par demande — type de terminal (`cible`), statut (`en_attente`, `validee`, `refusee`), lieu (agence, terminal ou point de vente, planning MOBI), technicien et sa signature, destinataire (rôle, identifiant, matricule, nom), contenu à enregistrer (`payload`), données de la fiche (`fiche`), remplacements réservés, rappels, signature et nom du validateur, motif du refus, intervention créée et fiche. `mobi_interventions.fiche_url` : fiche MOBI.

Écritures de l'application : uniquement par les fonctions de la base, sauf « refus vu » (`refus_vu_le`). Table ouverte aux comptes connectés (RLS), comme les tables MOBI : pas encore de contrôle par rôle en base (qui valide n'est vérifié que par l'application).

## Code

| Fichier | Rôle |
|---|---|
| `src/features/validationIntervention/validationInterventionModel.js` | Règles pures : statuts, relance, liste du technicien, réservations, état « à valider » du planning, demandes 20XX et MOBI, données de fiche |
| `src/features/validationIntervention/validationInterventionRepository.js` | Seul accès à la table et aux fonctions de la base |
| `src/features/validationIntervention/validationInterventionActions.js` | Notifications push, génération de la fiche |
| `src/features/validationIntervention/ficheInterventionHtml.js` | Fiche d'intervention HTML (20XX et MOBI, aussi utilisée sans validation à distance) |
| `src/hooks/useInterventionValidations.js` | Demandes d'un périmètre, tenues à jour |
| `src/components/validationIntervention/` | Liste du technicien, encart « à valider », fenêtre de validation, visionneuse de fiche |

Tests : `tests/unit/validationIntervention.test.js`, `tests/db/validation-interventions.mjs` (PGlite : demande, réservation, relance, refus, validation 20XX et MOBI, fiche).

## Limites connues

- Pas d'envoi hors-ligne (la demande doit partir au validateur) ; la validation demande aussi une connexion.
- Le technicien ne peut pas annuler lui-même une demande en attente : le validateur la refuse.
- La cloche n'écoute pas la table en temps réel (elle peut être absente chez un client) : la notification push sert d'alerte immédiate.
