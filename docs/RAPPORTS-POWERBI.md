# Rapports Power BI par profil

## Principe

L'onglet **États comptables → Rapport Power BI** affiche les rapports attribués à la personne connectée. S'il y en a plusieurs, elle choisit le rapport dans la barre du haut.

- **Déclarer les rapports** dans **Paramètres → Rapports Power BI**. Pour chaque rapport :
  - un nom ;
  - le lien intégré (iframe) ;
  - le lien web, facultatif ;
  - l'option « Ouvrir dans le navigateur » ;
  - deux cases : **Directeurs régionaux** et **Directeur général**.
- **Attribuer les rapports aux profils Exploitation** dans **Profil et Fonctionnalité → profil → États comptables → Rapport Power BI**. Chaque rapport y apparaît comme un sous-onglet, avec le niveau Aucun accès, Lecture ou Écriture (Lecture et Écriture affichent le rapport).
  - Un rapport non réglé dans un profil reste invisible pour ce profil.
  - Attribuer un rapport ouvre en lecture « États comptables » et « Rapport Power BI » s'ils étaient fermés.
- Les modèles de profil fonctionnent de la même manière.
- Le premier administrateur (aucun profil encore créé) voit tous les rapports.

## Reprise de l'ancien réglage

L'ancien lien unique devient le rapport **« Rapport BI »** (identifiant `principal`). Il garde l'accès d'avant :
- tant qu'un profil n'a pas de réglage pour ce rapport, il suit l'onglet « Rapport Power BI » ;
- les directeurs régionaux et le directeur général le voient toujours.

## Données

- **Paramètres** : `app_settings/powerbi_ccope_url`, de la forme `{ reports: [{ id, nom, iframeUrl, webUrl, showWebButton, directeurs: { regional, general } }] }`.
  - Les anciens champs du premier rapport (`iframeUrl`, `webUrl`, `showWebButton`) sont aussi écrits, pour les versions déjà installées.
  - L'enregistrement reste soumis à la règle de la section Paramètres « Rapports Power BI ».
- **Droits** : clés `chiffres-daffaires.rapport-bi.<id>` dans `profils_exploitation.permissions`. Ce sont les seules clés hors catalogue que `normalizeAppSpaceProfilePermissions` conserve.
- **Code** :
  - règles : `src/features/powerbi/powerBiReportsModel.js` ;
  - accès : `powerBiReportsRepository.js` ;
  - écran Paramètres : `src/components/parametres/PowerBiReportsSection.jsx` ;
  - affichage : `PowerBiPanel` dans `src/pages/exploitation/CcopePage.jsx` ;
  - ouverture plein écran : `/pbi-viewer?rapport=<id>`.
- **Tests** : `tests/unit/powerBiReports.test.js` et `tests/47-powerbi-rapports.spec.ts`.

## Garder le rapport dans l'application

Option par rapport, **active par défaut** : « Garder le rapport dans l'application ».

Le contenu de l'iframe (servi par Microsoft) ne peut pas être modifié. L'application pose donc deux caches non cliquables, de la couleur de la barre Power BI :
- l'un sur le lien « Microsoft Power BI », à gauche ;
- l'autre sur les boutons partager et plein écran, à droite.

La navigation entre les pages, au centre, reste utilisable. Un bouton « Plein écran » de l'application met le rapport en plein écran sans le sortir de la page. Le bouton « Ouvrir dans le navigateur » est retiré.

Dimensions des caches : `POWERBI_BAR` dans `CcopePage.jsx`, réglées sur la barre « Publier sur le web » (36 px, #eaeaea). Elles sont à ajuster si Microsoft change cette barre.

## Limite

Masquer un rapport dans l'application ne protège pas ses données. Un lien « Publier sur le web » de Power BI reste public pour qui le connaît. Pour des données sensibles, utilisez des liens d'intégration sécurisés (connexion Microsoft, ou Power BI Embedded avec sécurité au niveau des lignes).
