# Sous-ensembles des terminaux 20XX : catalogue et modèles

Objectif : ajouter ou retirer des types de sous-ensembles (au-delà des 13 d'origine) et définir des **modèles de terminaux** qui fixent les sous-ensembles de chaque terminal.

Écran : Espace Exploitation → Terminaux 20XX → Configuration → **Modèles et sous-ensembles** (sous-onglet activable : `maintenance-terminaux.configuration.modeles`).

## Migration complète, en trois étapes

Avant : 13 types figés, une colonne `*_reference` par type sur `terminaux` / `terminaux_assembles` et une table `equipments_*` par type, écrits en dur dans environ 25 fichiers et dans des fonctions de la base.

| Étape | Contenu | État |
|---|---|---|
| 1. Extension | Nouvelles tables remplies à partir des données actuelles ; anciennes colonnes et tables tenues à jour dans les deux sens ; écran du catalogue et des modèles | **Livrée** (`202612101200_sous_ensembles_catalogue.sql`) |
| 2. Bascule des écrans | Configuration des terminaux (choix du modèle, sous-ensembles du modèle), fiche d'intervention 20XX, passeport, historique, réparation, stock défectueux, pièces, suivi, Centre d'actions, chef d'agence, directeur régional : lecture et écriture dans la structure générique | À faire |
| 3. Contraction | Fonctions de la base réécrites (validation des interventions, stock), synchronisation retirée, anciennes colonnes et tables retirées après vérification | À faire |

Pendant les étapes 1 et 2, rien ne casse : un écran qui écrit encore dans une ancienne colonne met à jour la structure générique, et inversement.

## Données (étape 1)

| Table | Contenu |
|---|---|
| `sous_ensemble_types` | Catalogue : `code`, `libelle`, `actif`, `ordre` ; `colonne_legacy` / `table_legacy` pour les 13 types d'origine |
| `terminal_modeles` | Modèles : nom, type de terminal, `par_defaut` (donné aux terminaux créés sans modèle) |
| `terminal_modele_sous_ensembles` | Types de chaque modèle |
| `terminaux.modele_id`, `terminaux_assembles.modele_id` | Modèle de chaque terminal (modèle « Standard 20XX » à l'installation) |
| `terminal_sous_ensembles` | Référence de chaque sous-ensemble d'un terminal (`origine` : parc ou stock) |
| `equipements_sous_ensembles` | Stock des sous-ensembles, tous types confondus |

## Fiche du modèle et rattachements (`202612121200_modeles_terminal_rattachements.sql`)

Ordre : **modèle de terminal → sous-ensemble → modèle de sous-ensemble ou pièce**.

| Donnée | Contenu |
|---|---|
| `terminal_modeles.fabricant`, `reference_fabricant`, `photo_url` | Fiche du modèle (avec `description`) ; photo allégée (`preparePhoto`) puis envoyée dans le stockage du client (`modeles_terminaux/`) |
| `terminal_modele_pieces` | Modèles de terminal de chaque pièce (`pieces_sous_ensembles`) |
| `terminal_modele_modeles_se` | Modèles de terminal de chaque modèle de sous-ensemble (`modeles_sous_ensembles`) |

Une pièce ou un modèle de sous-ensemble peut servir à plusieurs modèles de terminal : un seul stock, un seul prix.

Règles de la base :
- une pièce ou un modèle de sous-ensemble ne se rattache qu'à un modèle de terminal qui porte son sous-ensemble ;
- un sous-ensemble ne se retire pas d'un modèle tant que des pièces ou modèles de ce sous-ensemble y sont rattachés (l'écran verrouille la case) ;
- le sous-ensemble d'une pièce ne change que vers un sous-ensemble porté par tous ses modèles ;
- `type_terminal` des pièces et modèles de sous-ensembles suit leurs modèles (un seul type : ce type ; plusieurs : « tous »), pour les écrans qui le lisent encore (devis, réparation, stock).

Reprise : chaque pièce ou modèle de sous-ensemble sans rattachement est rattaché aux modèles qui portent son sous-ensemble et dont le type correspond (« tous » : tous les modèles). Ceux qu'aucun modèle ne couvre restent « Sans modèle » (filtre du catalogue) jusqu'à leur rattachement. Une pièce importée suit la même règle.

Écrans :
- Configuration → Modèles et sous-ensembles : fiche du modèle (photo, fabricant, référence, description), composition par sous-ensemble (modèles de sous-ensembles et nombre de pièces) ;
- Atelier → Pièces détachées : une pièce ou un modèle de sous-ensemble se crée en choisissant d'abord ses modèles de terminal, puis un sous-ensemble porté par chacun d'eux ; le catalogue se filtre par modèle de terminal ; la composition d'un modèle de sous-ensemble ne propose que les pièces de son sous-ensemble qui partagent un de ses modèles de terminal.

Tant que la migration n'est pas appliquée, les écrans restent comme avant (type de terminal).

Types de terminal proposés : partout où une liste « Type terminal » reste (pièce et modèle de sous-ensemble avant la migration, filtres du catalogue et du stock, Configuration, Stock défectueux, import des pièces), les valeurs sont celles des modèles de terminal configurés (`typesTerminalConfigures`, `useModelesTerminal`), plus la valeur en cours et les types présents au parc ou au stock ; 2020 et 2031 tant qu'aucun modèle n'existe. La liste suit un modèle créé, modifié ou supprimé (`notifyTerminalModelesUpdated`).

Règles de la base : un type d'origine ne se supprime pas (il se désactive) ; un type ajouté utilisé par un modèle ou un terminal ne se supprime pas ; un modèle utilisé par un terminal non plus. L'historique des types ajoutés est journalisé dans `terminal_sous_ensembles_historique`, comme celui des types d'origine (journalisé une seule fois).

## Code

| Fichier | Rôle |
|---|---|
| `src/features/sousEnsembles/sousEnsemblesModel.js` | Règles pures : code d'un type, contrôles, ordre |
| `src/features/sousEnsembles/sousEnsemblesRepository.js` | Seul accès au catalogue et aux modèles |
| `src/components/maintenance/ModelesSousEnsemblesPanel.jsx` | Écran Modèles et sous-ensembles |
| `src/features/sousEnsembles/rattachementsRepository.js` | Seul accès aux rattachements des pièces et modèles de sous-ensembles |
| `src/pages/maintenance/PiecesSousEnsemblesTab.jsx` | Pièces détachées : modèle(s) de terminal puis sous-ensemble |

Tests : `tests/unit/sousEnsembles.test.js`, `tests/db/sous-ensembles.mjs` (reprise, synchronisation dans les deux sens, historique, protections), `tests/db/modeles-terminal.mjs` (rattachements : reprise, cohérence, type suivi), `tests/42-terminaux-mobi.spec.ts` (écrans).
