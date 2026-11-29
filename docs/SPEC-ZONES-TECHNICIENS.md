# Zones techniciens

Une zone regroupe des agences (avec leurs terminaux) et/ou des points de vente Mobi. Elle est confiée à un technicien sur des périodes : un **titulaire**, et au besoin un **remplaçant** ponctuel (congé, absence) qui prend la main pendant sa période. Les périodes se programment à l'avance et se changent à tout moment. L'Exploitation suit l'état des maintenances par zone et relance le technicien ; les agences voient leur technicien et le contactent ; le technicien a un tableau de bord de sa zone.

Fonctionnalité `zones-techniciens`, **désactivée par défaut** (Profil et Fonctionnalité).

## Mise en service chez un client

1. Exécuter `supabase/migrations/202611301200_zones_techniciens.sql`, **après** le lot A (`202611261200_securite_lot_a.sql`) et les tickets (`add_tickets_incidents.sql`, `add_tickets_intervention_link.sql`). Résultat attendu : `Zones techniciens installées, écritures contrôlées par le lot A`.
2. Activer « Zones techniciens » dans Espace Exploitation → Profil et Fonctionnalité. L'onglet « Ma zone » (technicien) et le menu Exploitation « Zones techniciens » (groupe Suivi et maintenance Terminaux) s'activent avec elle.
3. Régler au besoin le droit « Zones techniciens » des profils Exploitation (non réglé, il reprend le plus haut droit des menus de son groupe, comme Maintenance Terminaux). Créer les zones (Zones techniciens → Nouvelle zone), puis confier chacune à un technicien.

Le contrôle des zones est un déclencheur à part (`aa_app_security_zones`) : relancer le lot A ne l'annule pas. Sans lot A, les tables sont créées sans contrôle ; installer le lot A puis relancer cette migration.

## Règles

**Périmètre.** Agence : clé `codePDV` (stable quand l'agence est renommée, contrairement à son `id`). Point de vente Mobi : clé `codePointVente`. Un élément n'appartient qu'à une zone à la fois (garanti par la base) ; l'ajouter à une zone le retire de l'autre, avec avertissement avant l'enregistrement. Les terminaux fixes suivent leur agence. Un point de vente Mobi appartient à la zone qui le liste, sinon à la zone de son agence.

**Techniciens.** Périodes `[début, fin)` ; fin vide = sans fin prévue. Deux titulaires (ou deux remplaçants) d'une même zone ne se chevauchent jamais (garanti par la base). **Responsable à un instant** : le remplaçant en période, sinon le titulaire en période. Un même technicien peut avoir plusieurs zones.

| Action | Effet |
|---|---|
| Changer maintenant | La période en cours du même rôle se termine maintenant ; la nouvelle commence maintenant et s'arrête au début de la prochaine période programmée du même rôle |
| Programmer une période | Titulaire ou remplaçant, début et fin au choix |
| Terminer / Annuler | Une période commencée se termine maintenant ; une période à venir est annulée (gardée dans l'historique) |
| Archiver la zone | Périmètre libéré, période en cours terminée, périodes programmées annulées. Réactivable, vide |

**Actions en attente d'une zone** (`buildZoneActions`) :

| Action | Source | En retard si |
|---|---|---|
| Incident | Ticket ouvert ou en cours de la zone | Délai de résolution dépassé (même règle que l'écran Tickets) |
| Maintenance planifiée | Planning des agences de la zone, sur les 14 jours à venir | Date passée sans intervention (même règle que la Planification) |
| Maintenance préventive | Terminal de la zone sans maintenance depuis un mois (même règle que le Suivi) | — |

État d'une zone : Sans technicien → En retard → Actions en attente → À jour (Archivée à part).

**Tickets.** À la création d'un ticket, la base renseigne `zone_id` / `zone_nom` et, si personne n'est assigné, l'assigne au responsable de la zone (seulement si la fonctionnalité est activée en base ; le kill-switch `VITE_FEATURES_DISABLED` n'est pas vu par la base). Le déclarant est informé et le technicien reçoit une notification push (« Assignation de ticket »). L'Exploitation peut toujours réassigner. Depuis « Ma zone », le technicien prend en charge un incident non assigné de sa zone.

**Rappels.** Un rappel est un message de l'exploitation ciblé sur le technicien (`technicien_ids`) : cloche, push (« Messages de l'exploitation ») et accusé de lecture existants. Il expire après 7 jours dans la cloche. La zone en garde la trace (`zones_techniciens_rappels`) et l'historique affiche s'il a été lu.

**Historique.** Écrit par la base (`zones_techniciens_evenements`, lecture seule pour l'application) : création, modification, archivage de la zone ; élément ajouté ou retiré ; période affectée, modifiée, annulée ; rappel envoyé. L'auteur est `maj_par_nom`.

## Écrans

| Espace | Écran | Contenu |
|---|---|---|
| Exploitation | Suivi et maintenance Terminaux → Zones techniciens | Liste des zones (périmètre, technicien en charge, prochain changement, actions en attente, état), indicateurs, création et modification. Détail : Suivi (responsable, actions, rappels), Techniciens (périodes), Périmètre, Historique |
| Technicien | Ma zone (onglet d'arrivée) | Zones en charge, dans la carte du titre (et remplacement en cours), actions attendues, incidents (traiter, prendre en charge), maintenances planifiées, préventives, rappels reçus, prochaines périodes |
| Chef d'agence, Guichetière | Bouton casque de l'en-tête | Nom de la zone, technicien en charge, appel et e-mail, prochain changement. Absent si l'agence n'est dans aucune zone |

Cloche de l'Exploitation : « Zones sans technicien », relue à intervalle espacé (`resources.blockedDevices`), sans temps réel, et aucune lecture tant que la fonctionnalité est désactivée. Les écrans de zones sont en temps réel (`useLiveRefresh`) : les tables de zones sont dans la publication `supabase_realtime`.

Notification push « Affectation de zone » (Paramètres → notifications) : le technicien est prévenu quand une zone lui est confiée ou qu'un remplacement lui est programmé.

## Droits (base, garde `app_security.guard_zones`)

- **Exploitation en écriture sur Zones techniciens** : zones, périmètre, périodes, rappels. Un rappel envoyé ne se modifie pas. Le menu est dans le premier groupe de droits (`app_security.exploitation_level`, recopiée dans le lot A et dans cette migration).
- **Tous les autres** (Exploitation en lecture, techniciens, agences, directeurs) : lecture seule.
- Journal : écrit uniquement par la base.

Tests : `tests/unit/zonesTechniciens.test.js` (règles), `tests/db/securite-lot-a.mjs` (cas « zones techniciens » : droits, journal, chevauchements, routage des tickets), `tests/41-zones-techniciens.spec.ts` (écrans).

## Code

| Fichier | Rôle |
|---|---|
| `src/features/zones/zonesModel.js` | Règles pures : responsable, périodes, périmètre, résolution des zones, actions, état, historique, rappels |
| `src/features/zones/zonesRepository.js` | Seul accès aux zones (relit avant chaque écriture) |
| `src/hooks/useZonesTechniciens.js` | Chargement, règles de maintenance existantes, temps réel |
| `src/components/zones/` | Écran Exploitation, dialogues, tableau de bord technicien, bouton des agences |

## Limites connues

- Pas encore dans les espaces chef de secteur et directeurs.
- Pas de saisie hors-ligne des zones (écrans de l'Exploitation) ; « Ma zone » se lit en ligne.
- Une agence sans `codePDV` ne peut pas être mise dans une zone.
- Le planning de maintenance reste saisi par l'Exploitation ; la zone ne propose pas encore son technicien à la planification.
