# Vérification du visage au pointage

## Principe

Au pointage, après le matricule, la guichetière se présente devant la caméra. Son visage est comparé à **sa photo de profil**, sur l'appareil :

- la comparaison est faite dans le navigateur par la bibliothèque `@vladmandic/face-api` ;
- **rien ne quitte l'appareil** : ni la capture, ni la photo analysée, ni l'empreinte du visage ;
- la base ne garde **que le résultat** (`visage_resultat`, `visage_statut`), sans photo ni score.

| Résultat | Sens |
|---|---|
| `reconnu` | Même personne que la photo de profil |
| `non_reconnu` | Visage différent |
| `indisponible` | Photo de profil absente ou sans visage net, ou comparaison impossible sur l'appareil |

Si aucun visage n'est visible devant la caméra, la photo est simplement à reprendre ; rien n'est enregistré.

## Réglages (Paramètres → Pointage → Vérification du visage)

**Si le visage n'est pas reconnu** (ou si la vérification est impossible) :

| Option | Effet | `visage_statut` |
|---|---|---|
| Bloquer le pointage | Pas de suite possible : reprendre la photo ou annuler | — (rien d'enregistré) |
| Enregistrer « à vérifier » (défaut) | Le pointage est enregistré. Le chef d'agence l'accepte ou le refuse ensuite dans **Suivi pointage → Pointages à vérifier** | `a_verifier`, puis `accepte` ou `refuse` |
| Validation immédiate par le chef d'agence | Le chef présent saisit son mot de passe sur la borne | `valide_chef` (+ nom du chef et heure) |

Un visage reconnu est enregistré `conforme`.

**Exigence de ressemblance** : Souple, Normale (conseillée) ou Stricte. Plus l'exigence est stricte, moins une autre personne peut pointer à la place de la guichetière, mais plus il y a de refus (lumière, lunettes, photo de profil ancienne).

## Décision du chef d'agence

- **Accepter** : le pointage compte normalement.
- **Refuser** : le pointage est annulé avec le même marqueur que les refus hors zone (`geo_refused`). Salaires, statistiques, tableaux de bord et suivi l'écartent donc déjà. La guichetière en est notifiée (« Hors zone agence ou visage non reconnu — annulé(s) »).

Validation sur place : le mot de passe est vérifié sur le compte du chef connecté à son espace sur cet appareil. La vérification passe par un client sans session (`publicSupabase`) : aucune session n'est ouverte ni remplacée sur la borne.

## Mise en service (par client)

1. Appliquer la migration `supabase/migrations/202612041200_pointage_visage.sql`.
2. Activer « Vérification du visage au pointage » dans Exploitation → Profil et Fonctionnalité. Elle est désactivée par défaut. **Désactivée, le pointage passe du matricule directement à la signature.**
3. Choisir l'option et l'exigence dans Paramètres → Pointage.
4. Vérifier que chaque guichetière a une **photo de profil récente, de face et nette**. Sans photo, l'option choisie s'applique directement.
5. **Recommandé** : un essai sur site avant la généralisation (quelques guichetières, appareils réels), pour régler l'exigence.

## Technique

- Règles pures : `src/features/pointageVisage/visageModel.js`. Accès à la base : `visageRepository.js` (décision du chef, vérification du mot de passe).
- Moteur : `src/lib/faceEngine.js`.
  - Il est chargé au premier pointage seulement : bibliothèque ≈ 1,3 Mo, modèles ≈ 6,7 Mo.
  - Calcul par WebGL, sinon par le processeur.
  - La photo de profil est analysée une fois par page, en mémoire.
- Modèles : copiés depuis `node_modules/@vladmandic/face-api/model` au build et servis sous `/models/face/` (`vite.config.js`). Aucun binaire dans le dépôt. Ils sont gardés hors-ligne après le premier usage (cache du service worker).
- Écran : `src/pages/pointage/FacialRecognitionStep.jsx`. Chef d'agence : `src/pages/chef_agence/SuiviPointagePage.jsx`.
- Tests :
  - `tests/unit/pointageVisage.test.js` ;
  - `tests/45-pointage-visage.spec.ts`, avec caméra simulée. Le résultat de la comparaison y est imposé, uniquement sur le serveur de développement (`window.__gpdvFaceResult`). Un test charge le vrai moteur et ses modèles.

## Limites

- **Pas de détection de photo présentée à la caméra** (vivacité). Une photo imprimée de la guichetière pourrait être reconnue. La signature et le contrôle de géolocalisation restent en place.
- La qualité dépend de la photo de profil et de la caméra. L'option « à vérifier » limite l'effet des refus à tort.
- Hors-ligne : la comparaison fonctionne si les modèles ont déjà été téléchargés sur l'appareil. La validation par le chef demande une connexion.
