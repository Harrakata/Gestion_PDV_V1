# Connexion par empreinte ou visage (clés d'accès)

## Principe

**Réservée à la version mobile** (téléphone ou tablette : Android, iPhone, iPad) : sur ordinateur, ni l'option du profil ni le bouton de connexion n'apparaissent, même avec Windows Hello (`isMobileDevice`, `passkeysModel.js`). Facultatif, au choix de chaque utilisateur et pour chaque appareil. Une fois la méthode activée sur un appareil, l'écran de connexion de l'espace propose **les deux méthodes** : « Se connecter avec l'empreinte ou le visage » ou le mot de passe, qui reste toujours valable.

C'est une **clé d'accès** (WebAuthn / passkey) gérée par Supabase Auth :

- l'empreinte, le visage ou le code du téléphone sont vérifiés **par l'appareil lui-même** ;
- l'application et la base ne reçoivent jamais d'image ni d'empreinte, seulement une clé publique ;
- la connexion ouvre une session Supabase normale. Ensuite viennent les mêmes contrôles qu'avec le mot de passe : fiche liée au compte, statut du profil d'espace, droits.

## Mise en service (par client)

1. **Supabase** (projet du client) : activer les clés d'accès dans Authentication (*Passkeys* / *WebAuthn*), puis vérifier que l'identifiant de l'application (*RP ID*) est bien le **domaine du déploiement** (ex. `gpdv.client.com`) et que l'origine `https://…` est autorisée. Une clé créée sur un domaine ne fonctionne pas sur un autre : changer de domaine oblige chacun à réactiver la méthode.
2. **Application** : Espace Exploitation → Profil et Fonctionnalité → activer « Connexion par empreinte ou visage ». La fonctionnalité est désactivée par défaut. Elle peut aussi être coupée au déploiement : `VITE_FEATURES_DISABLED=connexion-biometrique`.
3. Chaque utilisateur l'active ensuite lui-même, sur son téléphone : **Profil → Sécurité → interrupteur « Connexion par empreinte ou visage »**.

## Côté utilisateur

| Action | Où | Effet |
|---|---|---|
| Activer | Profil → Sécurité, interrupteur en tête de l'onglet | Crée une clé d'accès pour le compte, nommée d'après l'appareil (« Android · Chrome »). Elle est mémorisée sur l'appareil pour cet espace. |
| Se connecter | Écran de connexion de l'espace | Bouton proposé seulement si la méthode est activée sur cet appareil, que la fonctionnalité est active et que l'appareil est compatible. |
| Désactiver / retirer | Profil → Sécurité | L'interrupteur retire la clé de cet appareil ; « Autres appareils enregistrés » permet de retirer celle d'un téléphone perdu. Le mot de passe reste valable. |

Téléphone perdu ou remplacé : se connecter avec le mot de passe sur un autre téléphone, puis retirer l'ancien dans « Autres appareils enregistrés ».

## Code

- Règles pures : `src/features/passkeys/passkeysModel.js`. Mémoire de l'appareil `gpdv:passkey:<espace>`, nom de l'appareil, messages d'erreur.
- Seul accès à Supabase Auth : `src/features/passkeys/passkeysRepository.js`. Opérations : `register`, `signIn`, `list`, `rename`, `remove`.
- Écran de connexion : `src/components/passkeys/PasskeyLoginOption.jsx`, inclus dans `SpaceLoginCard` (prop `passkey`) et dans la première étape du Chef d'agence.
- Profil : `src/components/passkeys/PasskeySettingsSection.jsx`, dans l'onglet Sécurité de `EditProfileDialog` (prop `spaceKey`).
- Chaque espace a une fonction `finishLogin` : la suite commune au mot de passe et à l'empreinte (fiche, statut, entrée dans l'espace).
- Tests : `tests/unit/passkeys.test.js` ; `tests/44-passkeys.spec.ts`. Ce dernier utilise une base simulée et le lecteur d'empreinte virtuel de Chromium.

## Limites

- La biométrie sert à **se connecter**. Elle ne prouve pas qui est devant l'appareil au moment d'un pointage. La comparaison du visage pour le pointage est un chantier distinct.
- Un appareil partagé (poste d'agence) : chaque personne active sa propre clé. Le bouton s'affiche dès qu'une clé est mémorisée pour l'espace, et l'appareil propose ensuite les comptes qu'il connaît.
