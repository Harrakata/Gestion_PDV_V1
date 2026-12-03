// SMS envoyés au parieur (paiement de gain) : étapes du circuit qui déclenchent un SMS et texte
// de chaque message, réglés dans Paramètres → Notification SMS (app_settings/sms_parieur).
// L'envoi est fait par la fonction serveur notify-parieur-sms, qui relit ce réglage.
// Règles pures (testées par tests/unit/smsParieur.test.js).

export const SMS_SETTING_KEY = 'sms_parieur';
// Un SMS standard : 160 caractères (au-delà, envoyé en plusieurs parties, facturées).
export const SMS_SEGMENT_LENGTH = 160;

/** Variables utilisables dans un message : remplacées à l'envoi par les données de la demande. */
export const SMS_VARIABLES = [
  { key: 'prenom', label: 'Prénom du gagnant', example: 'Moussa' },
  { key: 'nom', label: 'Nom du gagnant', example: 'Traoré' },
  { key: 'montant', label: 'Montant du gain', example: '2 500 000 F CFA' },
  { key: 'code', label: 'Code de la demande', example: 'PG-2026-0042' },
  { key: 'agence', label: 'Agence de paiement', example: 'Gombe' },
];

/**
 * Étapes du circuit de paiement, dans l'ordre. Les trois SMS historiques (autorisation, refus,
 * paiement) restent actifs par défaut ; les autres sont à activer.
 */
export const SMS_STEPS = [
  {
    key: 'submitted',
    label: 'Demande soumise',
    hint: 'À la création de la demande par l’agence.',
    defaultActive: false,
    defaultMessage: '{prenom}, votre demande de paiement de gain de {montant} (demande {code}) a bien été enregistrée. Elle est en cours de validation.',
  },
  {
    key: 'chef_validated',
    label: 'Validée par le chef d’agence',
    hint: 'Quand le chef d’agence valide la demande.',
    defaultActive: false,
    defaultMessage: '{prenom}, votre demande de paiement de gain {code} a été validée par votre agence. Elle poursuit son circuit de validation.',
  },
  {
    key: 'regional_validated',
    label: 'Validée par le directeur régional',
    hint: 'Quand le directeur régional valide la demande.',
    defaultActive: false,
    defaultMessage: '{prenom}, votre demande de paiement de gain {code} a été validée par la direction régionale.',
  },
  {
    key: 'general_validated',
    label: 'Validée par le directeur général',
    hint: 'Quand le directeur général valide la demande.',
    defaultActive: false,
    defaultMessage: '{prenom}, votre demande de paiement de gain {code} a été validée par la direction générale.',
  },
  {
    key: 'authorized',
    label: 'Autorisée pour paiement',
    hint: 'Quand l’Exploitation autorise le paiement dans une agence.',
    defaultActive: true,
    defaultMessage: '{prenom}, votre gain de {montant} (demande {code}) est autorisé. Vous pouvez vous faire payer à l’agence {agence}. Munissez-vous de votre pièce d’identité et de votre ticket.',
  },
  {
    key: 'rejected',
    label: 'Refusée',
    hint: 'Quand la demande est refusée, quel que soit le niveau.',
    defaultActive: true,
    defaultMessage: '{prenom}, votre demande de paiement de gain {code} n’a pas pu être validée. Veuillez vous rapprocher de votre agence pour plus d’informations.',
  },
  {
    key: 'paid',
    label: 'Payée',
    hint: 'Quand l’agence confirme le paiement final.',
    defaultActive: true,
    defaultMessage: '{prenom}, le paiement de votre gain de {montant} (demande {code}) a bien été effectué à l’agence {agence}. Merci de votre confiance.',
  },
];

const STEP_KEYS = SMS_STEPS.map((step) => step.key);

/**
 * Réglage complet : chaque étape avec son état et son message (valeurs par défaut sinon).
 * `translate` : texte par défaut dans la langue affichée (les variables {…} sont conservées).
 */
export function normalizeSmsSettings(value, translate = (text) => text) {
  const etapes = value?.etapes || {};
  return {
    etapes: Object.fromEntries(SMS_STEPS.map((step) => {
      const saved = etapes[step.key] || {};
      return [step.key, {
        actif: typeof saved.actif === 'boolean' ? saved.actif : step.defaultActive,
        message: typeof saved.message === 'string' && saved.message.trim() ? saved.message : translate(step.defaultMessage),
      }];
    })),
  };
}

/** Message avec ses variables remplacées ; une variable inconnue reste telle quelle. */
export function renderSmsTemplate(template, values = {}) {
  return String(template || '').replace(/\{(\w+)\}/g, (match, key) => (
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key] ?? '') : match
  )).replace(/^\s*,\s*/, '').replace(/\s{2,}/g, ' ').trim();
}

export const SMS_EXAMPLE_VALUES = Object.fromEntries(SMS_VARIABLES.map(({ key, example }) => [key, example]));

/** Variables inconnues d'un message (fautes de frappe), pour prévenir avant d'enregistrer. */
export const unknownSmsVariables = (template) => [...String(template || '').matchAll(/\{(\w+)\}/g)]
  .map((match) => match[1])
  .filter((key, index, list) => !SMS_VARIABLES.some((variable) => variable.key === key) && list.indexOf(key) === index);

/** Nombre de SMS facturés pour un message (160 caractères par SMS, 153 par partie au-delà). */
export const smsSegments = (text) => {
  const length = String(text || '').length;
  if (length <= SMS_SEGMENT_LENGTH) return 1;
  return Math.ceil(length / 153);
};

/**
 * Étape « nouvelle » d'un changement de statut journalisé (recordPaiementGainEvent), ou null.
 * Les SMS d'autorisation (Exploitation), de refus par le chef d'agence et de paiement sont
 * envoyés par leur écran, comme avant : ils ne sont pas repris ici (pas de double envoi).
 */
export function smsStepOfTransition({ actionType, actorType, statusBefore, statusAfter }, { REJECTED = 'Refusée', AUTHORIZED = 'Autorisée pour paiement', PAID = 'Payée' } = {}) {
  if (!statusAfter) return null;
  if (!statusBefore) return 'submitted';
  if (statusAfter === AUTHORIZED || statusAfter === PAID) return null;
  if (statusAfter === REJECTED) return actorType === 'chef_agence' ? null : 'rejected';
  if (!/validation/.test(String(actionType || ''))) return null;
  return { chef_agence: 'chef_validated', directeur_regional: 'regional_validated', directeur_general: 'general_validated' }[actorType] || null;
}

export const isSmsStep = (key) => STEP_KEYS.includes(key);
