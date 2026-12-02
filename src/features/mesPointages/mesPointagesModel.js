// Historique des pointages de la guichetière : périodes et scores (règles pures).
// Règle existante (cf. lib/pointageMonitoring) : attendus = jours planifiés × créneaux par jour ;
// manquants = attendus − pointés. Seuls les jours planifiés passés ou du jour comptent : un jour
// planifié à venir n'est pas encore « manquant ».

const pad = (n) => String(n).padStart(2, '0');
export const toDayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const addDays = (date, days) => { const copy = new Date(date); copy.setDate(copy.getDate() + days); return copy; };

export const PERIOD_PRESETS = [
  { key: 'aujourdhui', label: "Aujourd'hui" },
  { key: '7j', label: '7 jours' },
  { key: 'mois', label: 'Ce mois' },
  { key: 'mois-precedent', label: 'Mois précédent' },
  { key: '3mois', label: '3 mois' },
];
export const DEFAULT_PERIOD = 'mois';

/** Bornes { from, to } (« AAAA-MM-JJ », incluses) d'une période prédéfinie. */
export function presetRange(key, today = new Date()) {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  switch (key) {
    case 'aujourdhui': return { from: toDayKey(day), to: toDayKey(day) };
    case '7j': return { from: toDayKey(addDays(day, -6)), to: toDayKey(day) };
    case 'mois-precedent': {
      const start = new Date(day.getFullYear(), day.getMonth() - 1, 1);
      return { from: toDayKey(start), to: toDayKey(new Date(day.getFullYear(), day.getMonth(), 0)) };
    }
    case '3mois': return { from: toDayKey(new Date(day.getFullYear(), day.getMonth() - 2, 1)), to: toDayKey(day) };
    case 'mois':
    default: return { from: toDayKey(new Date(day.getFullYear(), day.getMonth(), 1)), to: toDayKey(new Date(day.getFullYear(), day.getMonth() + 1, 0)) };
  }
}

/** Période prédéfinie correspondant exactement aux dates choisies, sinon null (dates personnalisées). */
export const presetOf = (from, to, today = new Date()) =>
  PERIOD_PRESETS.find(({ key }) => { const range = presetRange(key, today); return range.from === from && range.to === to; })?.key ?? null;

const inRange = (dayKey, from, to) => Boolean(dayKey) && (!from || dayKey >= from) && (!to || dayKey <= to);

/** Pointages de la période, éventuellement d'un seul créneau (index 0, 1…). */
export const filterPointages = (pointages = [], { from, to, creneau = null } = {}) =>
  pointages.filter((pointage) => inRange(String(pointage?.date || '').slice(0, 10), from, to)
    && (creneau === null || Number(pointage?.creneauIndex ?? 0) === Number(creneau)));

/**
 * Scores de la période.
 * @returns {{ pointes, attendus, manquants, taux, joursPlanifies, joursComplets, joursIncomplets, aVerifier }}
 *  taux : pointés / attendus en % (null sans jour planifié échu).
 */
export function summarizePointages({ pointages = [], planningDates = [], creneauxCount = 2, from, to, today = new Date(), creneau = null }) {
  const todayKey = toDayKey(today);
  const lastCounted = to && to < todayKey ? to : todayKey;
  const slots = creneau === null ? Math.max(1, Number(creneauxCount) || 1) : 1;
  const periodPointages = filterPointages(pointages, { from, to, creneau });
  const byDay = new Map();
  for (const pointage of periodPointages) {
    const key = String(pointage.date).slice(0, 10);
    byDay.set(key, (byDay.get(key) || 0) + 1);
  }
  const planned = [...new Set(planningDates.map((date) => String(date || '').slice(0, 10)))]
    .filter((key) => inRange(key, from, lastCounted));
  let attendus = 0;
  let pointesPlanifies = 0;
  let joursComplets = 0;
  for (const key of planned) {
    const count = Math.min(byDay.get(key) || 0, slots);
    attendus += slots;
    pointesPlanifies += count;
    if (count >= slots) joursComplets += 1;
  }
  return {
    pointes: periodPointages.length,
    attendus,
    manquants: Math.max(attendus - pointesPlanifies, 0),
    taux: attendus === 0 ? null : Math.round((pointesPlanifies / attendus) * 100),
    joursPlanifies: planned.length,
    joursComplets,
    joursIncomplets: planned.length - joursComplets,
    aVerifier: periodPointages.filter((pointage) => pointage?.visage_statut === 'a_verifier').length,
  };
}

/** Libellé du contrôle du visage d'un pointage (null s'il n'y en a pas). */
export const VISAGE_CONTROLE_LABELS = {
  conforme: { label: 'Visage reconnu', tone: 'success' },
  a_verifier: { label: 'À vérifier', tone: 'warning' },
  accepte: { label: 'Accepté par le chef', tone: 'success' },
  valide_chef: { label: 'Validé par le chef', tone: 'info' },
};
export const visageControle = (pointage) => VISAGE_CONTROLE_LABELS[pointage?.visage_statut] || null;
