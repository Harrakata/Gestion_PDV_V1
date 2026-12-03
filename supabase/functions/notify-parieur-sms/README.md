# Edge Function : `notify-parieur-sms`

Envoie un SMS au parieur (gagnant) via **Twilio** aux étapes du circuit de paiement de gain
choisies dans **Paramètres → Notification SMS** (réglage `app_settings/sms_parieur`) :

| `event`              | Déclenché                                            | Actif sans réglage |
|----------------------|-----------------------------------------------------|--------------------|
| `submitted`          | Création de la demande par l'agence                 | non |
| `chef_validated`     | Validation du chef d'agence                         | non |
| `regional_validated` | Validation du directeur régional                    | non |
| `general_validated`  | Validation du directeur général                     | non |
| `authorized`         | Exploitation → « Valider l'autorisation »           | oui |
| `rejected`           | Refus (chef d'agence, directeur régional ou général)| oui |
| `paid`               | Chef d'agence → « Confirmer le paiement final »     | oui |

Pour chaque étape, Paramètres → Notification SMS règle l'envoi (actif ou non) et le texte, avec les
variables `{prenom}` `{nom}` `{montant}` `{code}` `{agence}`. Une étape désactivée répond
`{ skipped: true, reason: "disabled" }` sans rien envoyer ni journaliser. Sans texte personnalisé,
le message par défaut (français ou anglais selon la langue du client) est utilisé.

Les étapes de soumission, de validation et de refus hors chef d'agence partent de
`recordPaiementGainEvent` (`src/lib/paiementGainService.js`, règle `smsStepOfTransition` de
`src/features/paiementGain/smsParieurModel.js`) ; l'autorisation, le refus du chef et le paiement
restent envoyés par leur écran.

Droits : écriture sur Paramètres et sur sa section « Notification SMS », contrôlée par la base
(`supabase/migrations/202612081200_sms_parieur.sql`).

Le numéro de téléphone provient de la colonne `demandes_paiement_gain."telephoneGagnant"`
(saisi à la création de la demande). Chaque tentative est journalisée dans
`paiement_gain_sms_notifications` (statut `sent` / `failed` / `skipped`).

## 1. Pré-requis base de données

Appliquer la migration :

```
supabase/migrations/add_paiement_gain_sms.sql
```

(ou via `migrate.sh`, déjà ajoutée au `manifest.txt`).

## 2. Secrets à configurer

Créer un compte Twilio, puis :

```bash
supabase secrets set \
  TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx \
  TWILIO_AUTH_TOKEN=your_auth_token \
  TWILIO_FROM=+1xxxxxxxxxx
```

Variantes possibles :

- `TWILIO_MESSAGING_SID` peut remplacer `TWILIO_FROM` (Messaging Service Twilio).
- `SMS_DEFAULT_COUNTRY_CODE` (défaut `+226`, Burkina Faso) : indicatif ajouté
  automatiquement aux numéros saisis sans préfixe international (ex. `70000000`
  → `+22670000000`).

`SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY` sont déjà
injectés par Supabase.

## 3. Déploiement

```bash
supabase functions deploy notify-parieur-sms
```

## 4. Comportement

- **Best-effort** : un échec d'envoi (ou un numéro absent/invalide) ne bloque ni
  n'annule jamais l'action métier (autorisation / refus / paiement). Le front
  affiche seulement un avertissement « SMS non envoyé ».
- **Sécurité** : la fonction exige un JWT Supabase valide (utilisateur connecté).
  Les secrets Twilio et la `service_role` restent exclusivement côté serveur.
- **Traçabilité** : voir la table `paiement_gain_sms_notifications`.
