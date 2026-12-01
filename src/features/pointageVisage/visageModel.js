// Vérification du visage au pointage : règles pures.
// La comparaison se fait sur l'appareil ; la base ne garde que le RÉSULTAT (ni photo, ni score,
// ni empreinte du visage).

export const VISAGE_FEATURE_KEY = 'pointage-visage';

/** Que faire quand le visage n'est pas reconnu (Paramètres → Pointage). */
export const VISAGE_MODES = Object.freeze({
  BLOQUER: 'bloquer',
  A_VERIFIER: 'a_verifier',
  VALIDATION_CHEF: 'validation_chef',
});

export const VISAGE_MODE_OPTIONS = [
  { value: VISAGE_MODES.BLOQUER, label: 'Bloquer le pointage', hint: 'La guichetière ne peut pas pointer tant que son visage n’est pas reconnu.' },
  { value: VISAGE_MODES.A_VERIFIER, label: 'Enregistrer « à vérifier »', hint: 'Le pointage est enregistré ; le chef d’agence l’accepte ou le refuse ensuite dans Suivi pointage.' },
  { value: VISAGE_MODES.VALIDATION_CHEF, label: 'Validation immédiate par le chef d’agence', hint: 'Le chef d’agence présent autorise le pointage en saisissant son mot de passe.' },
];

/**
 * Exigence de ressemblance : distance maximale entre les deux visages (0 = identiques).
 * Plus elle est basse, plus la comparaison est stricte (moins d'erreurs d'identité, plus de refus).
 */
export const VISAGE_EXIGENCES = Object.freeze({ souple: 0.6, normale: 0.5, stricte: 0.42 });
export const VISAGE_EXIGENCE_OPTIONS = [
  { value: 'souple', label: 'Souple' },
  { value: 'normale', label: 'Normale' },
  { value: 'stricte', label: 'Stricte' },
];

export const DEFAULT_VISAGE_SETTINGS = Object.freeze({ mode: VISAGE_MODES.A_VERIFIER, exigence: 'normale' });

/** Réglages lus dans app_settings/general (clé reconnaissanceFaciale), valeurs inconnues → défaut. */
export function normalizeVisageSettings(value) {
  const mode = Object.values(VISAGE_MODES).includes(value?.mode) ? value.mode : DEFAULT_VISAGE_SETTINGS.mode;
  const exigence = Object.hasOwn(VISAGE_EXIGENCES, value?.exigence) ? value.exigence : DEFAULT_VISAGE_SETTINGS.exigence;
  return { mode, exigence };
}

/** Résultat de la comparaison sur l'appareil. */
export const VISAGE_RESULTATS = Object.freeze({
  RECONNU: 'reconnu',
  NON_RECONNU: 'non_reconnu',
  // Photo de profil absente ou sans visage, comparaison impossible (hors-ligne, appareil…).
  INDISPONIBLE: 'indisponible',
});

/** Distance euclidienne entre deux descripteurs de visage (128 valeurs). */
export function faceDistance(a, b) {
  if (!a?.length || !b?.length || a.length !== b.length) return Number.POSITIVE_INFINITY;
  let sum = 0;
  for (let index = 0; index < a.length; index += 1) {
    const delta = a[index] - b[index];
    sum += delta * delta;
  }
  return Math.sqrt(sum);
}

/** Les deux visages sont-ils la même personne, à l'exigence choisie ? */
export function isSameFace(reference, candidate, exigence = DEFAULT_VISAGE_SETTINGS.exigence) {
  const limit = VISAGE_EXIGENCES[exigence] ?? VISAGE_EXIGENCES.normale;
  return faceDistance(reference, candidate) <= limit;
}

/**
 * Suite à donner au résultat, selon le réglage :
 *  - 'continuer' : visage reconnu ;
 *  - 'bloquer'   : pointage impossible (réessayer ou annuler) ;
 *  - 'a_verifier': pointage possible, enregistré à vérifier ;
 *  - 'chef'      : pointage possible après validation du chef d'agence présent.
 */
export function visageNextAction(resultat, mode) {
  if (resultat === VISAGE_RESULTATS.RECONNU) return 'continuer';
  if (mode === VISAGE_MODES.BLOQUER) return 'bloquer';
  if (mode === VISAGE_MODES.VALIDATION_CHEF) return 'chef';
  return 'a_verifier';
}

/** Statut enregistré avec le pointage. */
export const VISAGE_STATUTS = Object.freeze({
  CONFORME: 'conforme',
  A_VERIFIER: 'a_verifier',
  VALIDE_CHEF: 'valide_chef',
  ACCEPTE: 'accepte',
  REFUSE: 'refuse',
});

/**
 * Colonnes ajoutées au pointage.
 * @param resultat VISAGE_RESULTATS
 * @param chefValidation { nom } : chef d'agence qui a autorisé le pointage sur place
 */
export function pointageVisageFields(resultat, chefValidation = null, now = new Date()) {
  if (resultat === VISAGE_RESULTATS.RECONNU) return { visage_resultat: resultat, visage_statut: VISAGE_STATUTS.CONFORME };
  if (chefValidation?.nom) {
    return { visage_resultat: resultat, visage_statut: VISAGE_STATUTS.VALIDE_CHEF, visage_decision_par: chefValidation.nom, visage_decision_at: now.toISOString() };
  }
  return { visage_resultat: resultat, visage_statut: VISAGE_STATUTS.A_VERIFIER };
}

/**
 * Décision du chef d'agence sur un pointage « à vérifier ».
 * Un refus pose aussi le marqueur commun des pointages refusés (geo_refused) : salaires, statistiques,
 * tableaux de bord et notification de la guichetière l'écartent déjà.
 */
export function visageDecisionFields(decision, chefNom, now = new Date()) {
  if (decision !== VISAGE_STATUTS.ACCEPTE && decision !== VISAGE_STATUTS.REFUSE) throw new Error('Décision inconnue.');
  if (!chefNom) throw new Error('Chef d’agence inconnu.');
  const at = now.toISOString();
  const fields = { visage_statut: decision, visage_decision_par: chefNom, visage_decision_at: at };
  return decision === VISAGE_STATUTS.REFUSE ? { ...fields, geo_refused: true, geo_refused_at: at } : fields;
}

/** Un pointage refusé ne compte plus (comme un refus hors zone). */
export const isPointageRefused = (pointage) => pointage?.geo_refused === true || pointage?.visage_statut === VISAGE_STATUTS.REFUSE;

export const isPointageAVerifier = (pointage) => pointage?.visage_statut === VISAGE_STATUTS.A_VERIFIER;

const STATUT_META = {
  [VISAGE_STATUTS.CONFORME]: { label: 'Visage reconnu', tone: 'success' },
  [VISAGE_STATUTS.A_VERIFIER]: { label: 'À vérifier', tone: 'warning' },
  [VISAGE_STATUTS.VALIDE_CHEF]: { label: 'Validé par le chef', tone: 'info' },
  [VISAGE_STATUTS.ACCEPTE]: { label: 'Accepté', tone: 'success' },
  [VISAGE_STATUTS.REFUSE]: { label: 'Refusé', tone: 'destructive' },
};

/** Libellé et couleur du badge ; null pour un pointage sans vérification du visage. */
export const visageStatutMeta = (statut) => STATUT_META[statut] || null;

export const VISAGE_RESULTAT_LABELS = {
  [VISAGE_RESULTATS.RECONNU]: 'Visage reconnu',
  [VISAGE_RESULTATS.NON_RECONNU]: 'Visage non reconnu',
  [VISAGE_RESULTATS.INDISPONIBLE]: 'Vérification impossible',
};
