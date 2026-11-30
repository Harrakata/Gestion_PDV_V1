// Planification des interventions MOBI : règles pures.
// Une ligne de mobi_planning = une intervention prévue sur un point de vente, un jour, un créneau,
// confiée à un technicien. Elle devient « réalisée » quand le technicien enregistre l'intervention
// depuis son planning (fonction de la base mobi_enregistrer_intervention).

export const CRENEAUX = { MATIN: 'matin', APRES_MIDI: 'apres_midi' };
export const CRENEAU_LABELS = { matin: 'Matin', apres_midi: 'Après-midi' };

export const PLANNING_STATUTS = { PLANIFIEE: 'planifiee', REALISEE: 'realisee', ANNULEE: 'annulee' };

/** État affiché : à venir, aujourd'hui, en retard (date passée sans intervention), réalisée, annulée. */
export const PLANNING_ETATS = { A_VENIR: 'a_venir', AUJOURDHUI: 'aujourdhui', EN_RETARD: 'en_retard', REALISEE: 'realisee', ANNULEE: 'annulee' };
export const PLANNING_ETAT_META = {
  a_venir: { label: 'À venir', tone: 'info' },
  aujourdhui: { label: "Aujourd'hui", tone: 'primary' },
  en_retard: { label: 'En retard', tone: 'danger' },
  realisee: { label: 'Réalisée', tone: 'success' },
  annulee: { label: 'Annulée', tone: 'neutral' },
};

const text = (value) => String(value ?? '').trim();
const pad = (n) => String(n).padStart(2, '0');

/** Date locale AAAA-MM-JJ (jamais toISOString : décalage d'un jour hors UTC). */
export const localDate = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const addDays = (day, days) => {
  const [y, m, d] = String(day).split('-').map(Number);
  return localDate(new Date(y, m - 1, d + days));
};

export function planningEtat(row, today = localDate()) {
  if (row?.statut === PLANNING_STATUTS.REALISEE) return PLANNING_ETATS.REALISEE;
  if (row?.statut === PLANNING_STATUTS.ANNULEE) return PLANNING_ETATS.ANNULEE;
  const day = text(row?.date_prevue).slice(0, 10);
  if (day < today) return PLANNING_ETATS.EN_RETARD;
  return day === today ? PLANNING_ETATS.AUJOURDHUI : PLANNING_ETATS.A_VENIR;
}

/** Erreur d'une planification avant envoi (null si complète). draft : { points[], date, creneau, technicienId, type } */
export function planningError(draft, { today = localDate(), existing = [] } = {}) {
  if (!draft?.points?.length) return 'Choisissez au moins un point de vente.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text(draft.date))) return 'Choisissez la date.';
  if (draft.date < today) return 'La date ne peut pas être passée.';
  if (!Object.values(CRENEAUX).includes(draft.creneau)) return 'Choisissez le créneau.';
  if (!text(draft.technicienId)) return 'Choisissez le technicien.';
  if (!['preventive', 'curative'].includes(draft.type)) return "Choisissez le type d'intervention.";
  const taken = (existing || []).filter((row) => row.statut === PLANNING_STATUTS.PLANIFIEE && row.id !== draft.id
    && text(row.date_prevue).slice(0, 10) === draft.date && draft.points.some((point) => point.pointVenteUid === row.point_vente_uid));
  if (taken.length) return `Déjà planifié ce jour-là : ${taken.map((row) => row.code_point_vente).join(', ')}.`;
  return null;
}

/** Lignes à insérer (une par point de vente). */
export function planningRows(draft, { technicien, auteur } = {}) {
  return draft.points.map((point) => ({
    date_prevue: draft.date,
    creneau: draft.creneau,
    point_vente_uid: point.pointVenteUid,
    code_point_vente: point.codePointVente || null,
    agence_nom: point.agenceNom || null,
    region: point.region || null,
    terminal_reference: point.terminalReference || null,
    type: draft.type,
    technicien_id: String(draft.technicienId),
    technicien_nom: technicien ? text([technicien.prenom, technicien.nom].filter(Boolean).join(' ')) || text(technicien.matricule) || null : null,
    notes: text(draft.notes) || null,
    campagne_id: draft.campagneId || null,
    maj_par_nom: auteur || null,
  }));
}

/** Compteurs : à venir (dont aujourd'hui), en retard, réalisées, annulées. */
export function summarizePlanning(rows = [], today = localDate()) {
  const summary = { a_venir: 0, aujourdhui: 0, en_retard: 0, realisee: 0, annulee: 0 };
  for (const row of rows || []) summary[planningEtat(row, today)] += 1;
  return summary;
}

/** Tri : en retard d'abord, puis par date et créneau. */
export function sortPlanning(rows = [], today = localDate()) {
  const rank = { en_retard: 0, aujourdhui: 1, a_venir: 2, realisee: 3, annulee: 4 };
  return [...(rows || [])].sort((a, b) => rank[planningEtat(a, today)] - rank[planningEtat(b, today)]
    || text(a.date_prevue).localeCompare(text(b.date_prevue))
    || (a.creneau === b.creneau ? 0 : a.creneau === CRENEAUX.MATIN ? -1 : 1)
    || text(a.code_point_vente).localeCompare(text(b.code_point_vente), 'fr', { numeric: true }));
}

/** Planning du technicien à réaliser : planifié, en retard ou à venir dans `horizonDays`. */
export function technicianTodo(rows = [], technicienId, { today = localDate(), horizonDays = 14 } = {}) {
  const limit = addDays(today, horizonDays);
  return sortPlanning((rows || []).filter((row) => row.statut === PLANNING_STATUTS.PLANIFIEE
    && String(row.technicien_id) === String(technicienId)
    && text(row.date_prevue).slice(0, 10) <= limit), today);
}

// ── Calendrier, filtres, copie de période (écran Planification) ─────────────
const fromKey = (key) => {
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** Bornes (incluses) du mois ou de la semaine (lundi → dimanche) qui contient `day`. */
export function periodBounds(view, day) {
  const date = fromKey(day);
  if (view === 'week') {
    const monday = addDays(day, -((date.getDay() + 6) % 7));
    return { from: monday, to: addDays(monday, 6) };
  }
  return { from: localDate(new Date(date.getFullYear(), date.getMonth(), 1)), to: localDate(new Date(date.getFullYear(), date.getMonth() + 1, 0)) };
}

/** Période précédente (même vue). */
export function previousBounds(view, day) {
  const { from } = periodBounds(view, day);
  return periodBounds(view, addDays(from, -1));
}

/**
 * Copie de la période précédente vers la période affichée : même décalage depuis le début de
 * période, interventions non annulées seulement. Écarte les dates passées, hors du mois affiché
 * (copie de mois) et les points de vente déjà planifiés ce jour-là.
 * @returns {{ rows: Array, ignorees: number }} lignes à insérer (sans id)
 */
export function copyPreviousPlanning(sourceRows = [], { view, day, existing = [], today = localDate(), auteur = null }) {
  const source = previousBounds(view, day);
  const target = periodBounds(view, day);
  const taken = new Set((existing || []).filter((row) => row.statut === PLANNING_STATUTS.PLANIFIEE)
    .map((row) => `${row.point_vente_uid}|${text(row.date_prevue).slice(0, 10)}`));
  const offset = (key) => Math.round((fromKey(key) - fromKey(source.from)) / 86400000);
  const rows = [];
  let ignorees = 0;
  for (const row of sourceRows || []) {
    if (row.statut === PLANNING_STATUTS.ANNULEE) continue;
    const date = addDays(target.from, offset(text(row.date_prevue).slice(0, 10)));
    const key = `${row.point_vente_uid}|${date}`;
    if (date < today || date > target.to || taken.has(key)) { ignorees += 1; continue; }
    taken.add(key);
    rows.push({
      date_prevue: date, creneau: row.creneau, point_vente_uid: row.point_vente_uid, code_point_vente: row.code_point_vente,
      agence_nom: row.agence_nom, region: row.region, terminal_reference: row.terminal_reference, type: row.type,
      technicien_id: String(row.technicien_id), technicien_nom: row.technicien_nom, notes: row.notes || null, maj_par_nom: auteur,
    });
  }
  return { rows, ignorees };
}
