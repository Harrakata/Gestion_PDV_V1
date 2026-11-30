# Campagnes d'interventions

Une campagne organise des interventions répétées sur un ensemble d'agences, pour les terminaux 20XX et/ou MOBI. Exemple : une préventive par mois sur toutes les agences de la région Nord, de janvier à juin. Les interventions sont planifiées soit par l'Exploitation, soit par le technicien de chaque zone. Elles rejoignent les plannings existants : planning de maintenance 20XX et planning MOBI. L'Exploitation suit la planification et l'exécution.

Fonctionnalité `campagnes`, **désactivée par défaut**. Menu Exploitation « Campagnes », dans le groupe Suivi et maintenance Terminaux, avec son propre droit. Le technicien a un onglet « Campagnes ».

## Mise en service

1. Exécuter `supabase/migrations/202612021200_campagnes.sql`, **après** `202612011200_mobi_maintenance.sql` et la table `planning_maintenance` (`database_setup.md`). Résultat attendu : `Campagnes installées`.
2. Activer « Campagnes » dans Profil et Fonctionnalité. Le mode « techniciens des zones » demande aussi Zones techniciens.

## Règles

**Paramètres** :
- nom ;
- période (début, fin) ;
- terminaux concernés : 20XX, MOBI ou les deux ;
- type d'intervention (préventive ou curative) ;
- nombre d'interventions (1 à 31) par période : semaine, mois, trimestre, semestre ou année. La campagne est **découpée en périodes égales** (autant que la périodicité en contient, au moins une) : du 30/11 au 30/12 « par mois » donne une seule période de 31 jours, et non un bout de novembre d'un jour suivi de décembre ;
- périmètre : la **liste des agences** fait foi. Choisir une région ou un secteur y ajoute ses agences, le retirer les enlève (sauf celles encore couvertes par une autre région ou un autre secteur choisi). On retire ensuite à la main les agences non concernées. Un ancien brouillon enregistré avec des régions seulement voit sa liste remplie à l'ouverture. Les agences se choisissent dans une liste intégrée au formulaire, sans menu déroulant. Elles y sont groupées par région, avec une case par région. La liste offre une recherche (nom, code, région, secteur), un filtre « Sélectionnées », les boutons « Tout cocher » et « Tout décocher » (qui portent sur la liste filtrée) et un compteur. Une agence est identifiée par son code PDV (sans espaces), ou par son nom si elle n'a pas de code ; deux agences de même code n'occupent qu'une ligne.

Une campagne commence en **brouillon** : elle se modifie ou se supprime, rien n'est planifié.

**Interventions dues (échéances)**, créées au **lancement** : une par période en cours ou à venir, par rang (1..N) et par élément :
- **terminaux 20XX** : une par agence ;
- **MOBI** : une par point de vente Mobi actif de l'agence.

Chaque échéance garde la zone et le technicien qui en a la charge au démarrage (Zones techniciens). Pour un point de vente Mobi, c'est la zone qui le liste, sinon celle de son agence.

**Couverture des zones** : l'onglet Couverture liste chaque élément avec sa zone et son technicien, et signale ceux qui n'en ont pas, avec un lien « Gérer les zones ». En mode techniciens, le lancement est refusé tant qu'un élément n'a pas de technicien.

**Planification** :

| Mode | Qui | Comment |
|---|---|---|
| Exploitation | Exploitation (onglet Planifier) | « Proposer le planning », puis ajuster ligne à ligne (date, créneau, technicien), puis « Valider ». On peut choisir un technicien pour les éléments sans zone |
| Techniciens des zones | Chaque technicien (onglet Campagnes) | Même proposition, limitée à ses interventions, puis validation |

La proposition donne **une intervention par jour et par technicien**, sur des **jours ouvrés** (lundi à vendredi) **étalés régulièrement sur toute la période**, à partir de demain (ou d'aujourd'hui si la période se termine aujourd'hui) :
- les interventions d'un technicien sur une période sont rangées (1re intervention de chaque élément, puis la 2e… ; par agence, le 20XX puis ses points de vente) et placées à intervalles réguliers ;
- un jour où le technicien a déjà une intervention planifiée (20XX ou MOBI) est évité ;
- un jour où l'agence (20XX) ou le point de vente (MOBI) est déjà planifié aussi ; l'intervention prend alors le jour libre le plus proche ;
- créneau proposé : matin, modifiable.

Une période trop courte (plus d'interventions que de jours ouvrés libres) n'écarte rien.
- On remplit d'abord la période, une intervention par jour.
- Les interventions en trop débordent ensuite sur la suite de la campagne, jusqu'à sa fin, toujours une par jour et régulièrement réparties. La ligne indique « Après la période prévue ». La base l'accepte depuis la migration `202612031200_campagnes_interventions.sql`.
- Les campagnes lancées avant le découpage en périodes égales ont parfois une période trop courte, par exemple un seul jour (30/11) avant décembre. La migration `202612031200_campagnes_interventions.sql` la répare : une période de moins de la moitié de la durée prévue rejoint la période suivante, et ses interventions se planifient sur toute la période réparée.
- S'il ne reste aucun jour libre, l'intervention va sur le jour le moins chargé du technicien, au créneau le moins chargé. La ligne indique alors le nombre d'interventions du technicien ce jour-là.

Seules restent hors proposition :
- l'intervention sans technicien (zone non couverte, sans technicien de repli) ;
- l'élément déjà planifié chaque jour de la période.

Chacune peut être ajoutée à la main (« Ajouter » ou « Tout ajouter »). Les dates sont alors réparties de la même façon, en tenant compte du planning en place et des lignes déjà proposées. Une ligne peut aussi être retirée de la proposition. Si le technicien choisi sur une ligne a déjà une intervention ce jour-là, la ligne passe à son meilleur jour.

La validation (`campagne_planifier`) crée les lignes de `planning_maintenance` ou de `mobi_planning`, marquées de la campagne. Elle fait tout ou rien et refuse :
- une date hors période ou passée ;
- l'absence de technicien ;
- une intervention déjà planifiée ;
- un conflit de créneau.

Le technicien est prévenu par la notification « Planning d'intervention » : au lancement (mode techniciens) ou à la planification.

**Agir sur une intervention** (onglet Interventions, campagne en cours, `campagne_intervention`) :
- **planifiée ou en retard** :
  - « Modifier » change la date, le créneau ou le technicien ; le planning 20XX ou MOBI lié suit ;
  - « Annuler » annule ce planning, et l'intervention revient « À planifier » ;
- **à planifier** : « Planifier » l'enregistre seule, avec une date proposée selon la même répartition ;
- **réalisée** : aucune action.
- **« Rappeler »** (toute intervention non réalisée qui a un technicien), comme dans Zones techniciens :
  - le message proposé dépend de l'état (à planifier, prévue le…, en retard, non planifiée) et reste modifiable ;
  - le technicien le reçoit dans sa cloche et en notification push (`messages_exploitation`, alerte si en retard) ;
  - l'envoi est inscrit dans l'historique de sa zone (`zones_techniciens_rappels`, type `campagne`).

La date va du début de la période jusqu'à la fin de la campagne, jamais dans le passé. La fonction de la base accepte aussi `annuler` (abandon définitif) et `retablir`, que l'écran n'utilise pas.

**Exécution** :
- **20XX** : la règle de la Planification 20XX s'applique : intervention enregistrée par le technicien sur l'agence, le jour et au créneau prévus.
- **MOBI** : l'intervention est réalisée depuis le planning du technicien.

**États** : à planifier ; non planifiée (période passée sans planning) ; planifiée ; en retard (date passée sans intervention) ; réalisée ; annulée. Le Suivi donne les taux de planification et de réalisation, avec le détail par technicien et par agence.

**Planning** : calendrier, liste et carte des interventions planifiées (20XX et MOBI), avec les mêmes filtres que les planifications. Il s'ouvre sur la prochaine intervention planifiée. Un résumé donne le nombre d'interventions planifiées par type de terminal et le nombre restant à planifier. Les agences et points de vente pas encore planifiés sont listés sous le calendrier, puisqu'ils n'y figurent pas encore.

**Vue d'ensemble (écran Campagnes)** :
- **Onglet Suivi** :
  - KPI globaux : campagnes en cours, interventions dues, à planifier (dont hors délai), planifiées, en retard, réalisées. Ils portent sur les campagnes lancées ou clôturées, une campagne annulée ne comptant plus.
  - Taux de planification et de réalisation de l'ensemble.
  - Répartition des campagnes en cours par état de suivi.
  - Pour chaque campagne : statut, avancement (planifiées % et réalisées %), points à suivre (à planifier, en retard) et état de suivi.
- **États de suivi** (`campaignHealth`) :
  - à lancer (brouillon) ;
  - en retard (date ou période passée sans intervention) ;
  - à planifier ;
  - dans les temps ;
  - réalisée ;
  - clôturée, ou clôturée incomplète ;
  - annulée.
- **Onglet Planning global** : interventions planifiées de toutes les campagnes, avec le même calendrier, la même liste et la même carte que les planifications, plus un filtre par campagne. Le calendrier s'ouvre sur la prochaine intervention. Un clic sur une intervention ouvre sa campagne.

**Fin** :
- **Clôturer** : les interventions non planifiées sont abandonnées, le planning est conservé.
- **Annuler** : en plus, les interventions planifiées à venir sont annulées dans les plannings.

**Technicien et chef d'agence** (onglet Campagnes, `CampagnesTechnicienPanel`) :
- **Technicien** : toutes les campagnes en cours où il a des interventions, quel que soit le mode de planification. Il planifie lui-même celles de sa zone quand la campagne est « planifiée par les techniciens ».
- **Chef d'agence** : les interventions de son agence (code PDV, sinon nom), avec leur technicien, en lecture seule. L'onglet suit la fonctionnalité Campagnes.
- Dans les deux cas :
  - KPI : campagnes en cours, à planifier, planifiées, en retard, réalisées (avec le taux) ;
  - planning des interventions (calendrier, liste, carte ; une couleur par campagne) ;
  - liste par campagne : date prévue, créneau, terminal, agence ou point de vente, état.

## Données

| Table | Contenu |
|---|---|
| `campagnes` | Paramètres, périmètre (`{ regions, secteurs, agences }`), statut (`brouillon`, `lancee`, `cloturee`, `annulee`) |
| `campagne_echeances` | Interventions dues : cible, agence, point de vente, période, rang, zone, technicien, statut (`a_planifier`, `planifiee`, `annulee`), ligne de planning liée |
| `planning_maintenance.campagne_id`, `mobi_planning.campagne_id` | Planning issu d'une campagne |

Lancement, planification et clôture passent par `campagne_lancer`, `campagne_planifier` et `campagne_terminer` (tout ou rien).

## Code

| Fichier | Rôle |
|---|---|
| `src/features/campagnes/campagnesModel.js` | Règles pures : périodes, périmètre, couverture, échéances, proposition de planning, états et avancement |
| `src/features/campagnes/campagnesRepository.js` | Seul accès aux campagnes (avec la résolution des zones et les plannings liés) |
| `src/pages/exploitation/CampagnesPage.jsx`, `src/components/campagnes/` | Écrans Exploitation et Technicien |

Tests : `tests/unit/campagnes.test.js` (règles), `tests/db/campagnes.mjs` (PGlite : lancement, planification dans les deux plannings et leurs contraintes, clôture, annulation), `tests/43-campagnes.spec.ts` (écrans).

## Limites connues

- Pas de contrôle des écritures par rôle en base : en mode techniciens, la base ne vérifie pas que le technicien planifie seulement ses propres interventions (l'application ne lui montre que les siennes).
- Le technicien d'une intervention est celui de la zone au **démarrage** de la campagne ; un changement de zone ensuite ne réaffecte pas les interventions déjà créées.
- Jours ouvrés : lundi à vendredi (jours fériés non gérés).
- Pas de saisie hors-ligne.
