import { amountsOfOperation, dueOfAmounts } from '../../lib/salaryReconciliation.js';

// ════════════════════════════════════════════════════════════════════════════
//  Clôture de caisse — règles pures (sans base ni écran).
//
//  1. Le soir, la guichetière déclare le montant qu'elle remet (statut « declaree »).
//  2. Le chef d'agence confirme le montant reçu (statut « recue ») : c'est le versement du jour.
//  3. Une fois l'état du système importé, l'écart = reçu − dû est figé (« rapprochement »).
//  4. Hors tolérance : la guichetière justifie, le chef valide ou refuse (décision définitive).
//  Les écarts négatifs répétés sur une période sont signalés (récidive).
// ════════════════════════════════════════════════════════════════════════════

export const CLOTURE_TABLE = 'clotures_caisse';
export const CLOTURE_SETTING_KEY = 'cloture_caisse';

export const CLOTURE_STATUTS = { DECLAREE: 'declaree', RECUE: 'recue' };
export const CLOTURE_DECISIONS = { VALIDEE: 'validee', REFUSEE: 'refusee' };
export const DECLARANTS = { GUICHETIERE: 'guichetiere', CHEF_AGENCE: 'chef_agence', EXPLOITATION: 'exploitation' };

/** État affiché d'une clôture, déduit de ses données et de l'état du système. */
export const CLOTURE_ETATS = {
  A_RECEVOIR: 'a_recevoir',
  ATTENTE_ETAT: 'attente_etat',
  CONFORME: 'conforme',
  A_JUSTIFIER: 'a_justifier',
  A_VALIDER: 'a_valider',
  VALIDEE: 'validee',
  REFUSEE: 'refusee',
  NON_DECLAREE: 'non_declaree',
};

export const CLOTURE_ETAT_LABELS = {
  a_recevoir: 'À recevoir',
  attente_etat: "En attente de l'état",
  conforme: 'Conforme',
  a_justifier: 'Écart à justifier',
  a_valider: 'Justification à valider',
  validee: 'Écart validé',
  refusee: 'Écart refusé',
  non_declaree: 'Non déclarée',
};

export const CLOTURE_ETAT_TONES = {
  a_recevoir: 'warning',
  attente_etat: 'neutral',
  conforme: 'success',
  a_justifier: 'danger',
  a_valider: 'warning',
  validee: 'info',
  refusee: 'danger',
  non_declaree: 'danger',
};

/** États qui demandent une action (ordre d'affichage). */
export const ETATS_A_TRAITER = ['non_declaree', 'a_recevoir', 'a_justifier', 'a_valider'];

export const MOTIFS_ECART = [
  { value: 'erreur_rendu', label: 'Erreur de rendu de monnaie' },
  { value: 'faux_billet', label: 'Faux billet' },
  { value: 'gain_paye', label: 'Gain payé non enregistré' },
  { value: 'erreur_terminal', label: 'Erreur de saisie au terminal' },
  { value: 'vol_perte', label: 'Vol ou perte' },
  { value: 'autre', label: 'Autre motif' },
];
export const motifLabel = (value) => MOTIFS_ECART.find((motif) => motif.value === value)?.label || value || '';

// ── Réglages (Paramètres → Clôture de caisse) ───────────────────────────────
export const DEFAULT_CLOTURE_SETTINGS = { tolerance: 0, recidiveSeuil: 3, recidiveJours: 30 };

const bounded = (value, min, max, fallback, integer = false) => {
  const number = Number(value);
  if (value === null || value === '' || !Number.isFinite(number)) return fallback;
  const rounded = integer ? Math.round(number) : number;
  return Math.min(max, Math.max(min, rounded));
};

/** Réglages lus en base, bornés (une valeur absente ou invalide reprend la valeur par défaut). */
export const readClotureSettings = (value) => {
  const source = value && typeof value === 'object' ? value : {};
  return {
    tolerance: bounded(source.tolerance, 0, 1e12, DEFAULT_CLOTURE_SETTINGS.tolerance),
    recidiveSeuil: bounded(source.recidiveSeuil, 1, 31, DEFAULT_CLOTURE_SETTINGS.recidiveSeuil, true),
    recidiveJours: bounded(source.recidiveJours, 7, 90, DEFAULT_CLOTURE_SETTINGS.recidiveJours, true),
  };
};

// ── Outils ──────────────────────────────────────────────────────────────────
export const codeOf = (value) => String(value ?? '').trim();
/** Jour AAAA-MM-JJ d'une date ou d'un horodatage ISO. */
export const dayOf = (value) => {
  const text = String(value ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : '';
};
const round2 = (value) => Math.round(value * 100) / 100;
const hasText = (value) => String(value ?? '').trim() !== '';
const numberOrNull = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));

/** Jour AAAA-MM-JJ local. */
export const localDay = (date = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
/** Ajoute des jours à un jour AAAA-MM-JJ. */
export const addDays = (day, days) => {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d + days));
};

/** Montant saisi (espaces, virgule décimale acceptés) ; null si illisible. */
export const parseAmount = (text) => {
  const cleaned = String(text ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  return Number(cleaned);
};

/** Contrôle d'une déclaration ; renvoie le message d'erreur ou null. */
export const declarationError = ({ day, amount }, today = localDay()) => {
  if (!dayOf(day)) return 'Choisissez la date de la caisse.';
  if (day > today) return 'La date de la caisse ne peut pas être dans le futur.';
  if (amount === null || amount === undefined) return 'Saisissez le montant remis, sans lettres (exemple : 125000).';
  if (amount < 0) return 'Le montant ne peut pas être négatif.';
  return null;
};

// ── État du système : montant dû par guichetière et par jour ────────────────
const ZERO = Object.freeze({ enregistre: 0, annule: 0, paye: 0, avance: 0, retrait: 0, du: 0, operations: 0 });

/**
 * Index des montants dus. `lastSystemDay` = dernier jour importé : tout jour jusqu'à celui-ci
 * est connu (dû 0 sans opération), un jour plus récent est « en attente de l'état ».
 */
export const buildDueIndex = (operations, lastSystemDay = '') => {
  const byKey = new Map();
  operations.forEach((operation) => {
    const day = dayOf(operation.date_op);
    const code = codeOf(operation.operateur);
    if (!day || !code) return;
    const key = `${code}|${day}`;
    const sum = byKey.get(key) || { ...ZERO };
    const amounts = amountsOfOperation(operation);
    Object.keys(amounts).forEach((name) => { sum[name] += amounts[name]; });
    sum.operations += 1;
    byKey.set(key, sum);
  });
  byKey.forEach((sum) => { sum.du = round2(dueOfAmounts(sum)); });
  const known = (day) => Boolean(lastSystemDay) && day <= lastSystemDay;
  return {
    lastSystemDay,
    known,
    /** Montants du jour, ZERO si le jour est importé sans opération, null s'il ne l'est pas. */
    get: (code, day) => byKey.get(`${codeOf(code)}|${day}`) || (known(day) ? ZERO : null),
    /** Paires (code, jour) ayant au moins une opération. */
    activity: () => [...byKey.entries()].map(([key, sum]) => {
      const [code, day] = key.split('|');
      return { code, day, ...sum };
    }),
  };
};

// ── Évaluation d'une clôture ────────────────────────────────────────────────
/**
 * Écart et état d'une clôture. Une décision fige l'écart enregistré ; sinon l'écart suit
 * l'état du système (`due`), et à défaut le dernier rapprochement enregistré.
 */
export const assessCloture = (cloture, due, settings = DEFAULT_CLOTURE_SETTINGS) => {
  const recue = cloture.statut === CLOTURE_STATUTS.RECUE;
  const remis = numberOrNull(recue ? cloture.montant_recu : cloture.montant_declare) ?? 0;
  const stored = numberOrNull(cloture.montant_du);
  const decided = Boolean(cloture.decision);
  const du = decided && stored !== null ? stored : (due ? due.du : stored);
  const ecart = du === null ? null : round2(remis - du);
  const horsTolerance = ecart === null ? null : Math.abs(ecart) > settings.tolerance;

  let etat;
  if (cloture.decision === CLOTURE_DECISIONS.VALIDEE) etat = CLOTURE_ETATS.VALIDEE;
  else if (cloture.decision === CLOTURE_DECISIONS.REFUSEE) etat = CLOTURE_ETATS.REFUSEE;
  else if (!recue) etat = CLOTURE_ETATS.A_RECEVOIR;
  else if (ecart === null) etat = CLOTURE_ETATS.ATTENTE_ETAT;
  else if (!horsTolerance) etat = CLOTURE_ETATS.CONFORME;
  else if (hasText(cloture.justification)) etat = CLOTURE_ETATS.A_VALIDER;
  else etat = CLOTURE_ETATS.A_JUSTIFIER;

  return { remis, du, ecart, horsTolerance, etat, decided, due: due || null };
};

/** Valeurs de rapprochement à enregistrer, ou null si rien ne change (ou rien à figer). */
export const snapshotOf = (cloture, assessment, now = new Date()) => {
  if (cloture.decision || cloture.statut !== CLOTURE_STATUTS.RECUE || assessment.du === null) return null;
  const same = numberOrNull(cloture.montant_du) === assessment.du
    && numberOrNull(cloture.ecart) === assessment.ecart
    && cloture.hors_tolerance === assessment.horsTolerance;
  if (same) return null;
  return { montant_du: assessment.du, ecart: assessment.ecart, hors_tolerance: assessment.horsTolerance, rapproche_le: now.toISOString() };
};

/** Une guichetière peut-elle encore justifier ? (jusqu'à la décision) */
export const canJustify = (cloture) => !cloture.decision;
/** Le chef peut-il trancher ? (écart hors tolérance déjà justifié) */
export const canDecide = (assessment) => assessment.etat === CLOTURE_ETATS.A_VALIDER;

// ── Vue d'ensemble : clôtures + guichetières sans clôture ───────────────────
/**
 * Lignes d'un périmètre sur une période : chaque clôture évaluée, plus une ligne « non déclarée »
 * pour chaque guichetière du périmètre ayant des opérations un jour sans clôture.
 * @param people guichetières du périmètre { codePrepose, nom, prenom, agenceAssigne }
 */
export const buildClotureRows = ({ clotures, dueIndex, people = [], settings = DEFAULT_CLOTURE_SETTINGS, from = '', to = '' }) => {
  const byCode = new Map(people.map((person) => [codeOf(person.codePrepose), person]).filter(([code]) => code));
  const nameOf = (code, fallback) => {
    const person = byCode.get(code);
    return [person?.prenom, person?.nom].filter(Boolean).join(' ').trim() || fallback || code;
  };
  const seen = new Set();
  const rows = clotures.map((cloture) => {
    const code = codeOf(cloture.code_prepose);
    const day = dayOf(cloture.date_caisse);
    seen.add(`${code}|${day}`);
    return {
      key: cloture.id,
      code,
      day,
      nom: cloture.guichetiere_nom || nameOf(code),
      agence: cloture.agence || byCode.get(code)?.agenceAssigne || '',
      cloture,
      ...assessCloture(cloture, dueIndex ? dueIndex.get(code, day) : null, settings),
    };
  });
  if (dueIndex) {
    dueIndex.activity().forEach((activity) => {
      if (!byCode.has(activity.code) || seen.has(`${activity.code}|${activity.day}`)) return;
      if ((from && activity.day < from) || (to && activity.day > to)) return;
      rows.push({
        key: `manquante-${activity.code}-${activity.day}`,
        code: activity.code,
        day: activity.day,
        nom: nameOf(activity.code),
        agence: byCode.get(activity.code)?.agenceAssigne || '',
        cloture: null,
        remis: null,
        du: activity.du,
        ecart: null,
        horsTolerance: null,
        etat: CLOTURE_ETATS.NON_DECLAREE,
        decided: false,
        due: activity,
      });
    });
  }
  const rank = (etat) => {
    const index = ETATS_A_TRAITER.indexOf(etat);
    return index === -1 ? ETATS_A_TRAITER.length : index;
  };
  return rows.sort((a, b) => b.day.localeCompare(a.day) || rank(a.etat) - rank(b.etat) || a.nom.localeCompare(b.nom, 'fr'));
};

/** Compteurs d'une liste de lignes. */
export const summarizeClotures = (rows) => rows.reduce((sum, row) => {
  sum[row.etat] = (sum[row.etat] || 0) + 1;
  if (row.ecart !== null && row.ecart < 0) sum.manquant += -row.ecart;
  if (row.ecart !== null && row.ecart > 0) sum.excedent += row.ecart;
  if (row.remis !== null) sum.remis += row.remis;
  return sum;
}, { manquant: 0, excedent: 0, remis: 0 });

// ── Récidives ───────────────────────────────────────────────────────────────
/**
 * Guichetières ayant au moins `recidiveSeuil` écarts négatifs hors tolérance sur les
 * `recidiveJours` derniers jours (décidés ou non : un écart validé reste un manque).
 * @param facts [{ code, nom, agence, day, ecart, horsTolerance }]
 * @returns [{ code, nom, agence, count, manquant, last }] du plus grand nombre au plus petit
 */
export const findRecidives = (facts, settings = DEFAULT_CLOTURE_SETTINGS, today = localDay()) => {
  const since = addDays(today, -(settings.recidiveJours - 1));
  const byCode = new Map();
  facts.forEach((fact) => {
    if (!fact.day || fact.day < since || fact.day > today) return;
    if (fact.ecart === null || fact.ecart === undefined || !(fact.ecart < 0) || fact.horsTolerance !== true) return;
    const entry = byCode.get(fact.code) || { code: fact.code, nom: fact.nom, agence: fact.agence, count: 0, manquant: 0, last: '' };
    entry.count += 1;
    entry.manquant = round2(entry.manquant - fact.ecart);
    if (fact.day > entry.last) entry.last = fact.day;
    byCode.set(fact.code, entry);
  });
  return [...byCode.values()]
    .filter((entry) => entry.count >= settings.recidiveSeuil)
    .sort((a, b) => b.count - a.count || b.manquant - a.manquant || a.nom.localeCompare(b.nom, 'fr'));
};

/** Faits enregistrés d'une clôture (dernier rapprochement), pour un calcul sans l'état du système. */
export const storedFactOf = (cloture) => ({
  code: codeOf(cloture.code_prepose),
  nom: cloture.guichetiere_nom || codeOf(cloture.code_prepose),
  agence: cloture.agence || '',
  day: dayOf(cloture.date_caisse),
  ecart: numberOrNull(cloture.ecart),
  horsTolerance: cloture.hors_tolerance === true,
});

/** Historique par guichetière sur une liste de lignes évaluées. */
export const historyByGuichetiere = (rows) => {
  const byCode = new Map();
  rows.forEach((row) => {
    const entry = byCode.get(row.code) || {
      code: row.code, nom: row.nom, agence: row.agence, clotures: 0, nonDeclarees: 0, ecartsNegatifs: 0, refusees: 0, manquant: 0, excedent: 0,
    };
    if (row.etat === CLOTURE_ETATS.NON_DECLAREE) entry.nonDeclarees += 1;
    else entry.clotures += 1;
    if (row.ecart !== null && row.ecart < 0 && row.horsTolerance) entry.ecartsNegatifs += 1;
    if (row.etat === CLOTURE_ETATS.REFUSEE) entry.refusees += 1;
    if (row.ecart !== null && row.ecart < 0) entry.manquant = round2(entry.manquant - row.ecart);
    if (row.ecart !== null && row.ecart > 0) entry.excedent = round2(entry.excedent + row.ecart);
    byCode.set(row.code, entry);
  });
  return [...byCode.values()].sort((a, b) => b.ecartsNegatifs - a.ecartsNegatifs || b.manquant - a.manquant || a.nom.localeCompare(b.nom, 'fr'));
};
