// Parc des terminaux Mobi : état de chaque terminal (règles pures).
// « Assigné » s'il équipe un point de vente Mobi actif (version en cours) ; sinon « défectueux » ou
// « hors service » selon son état technique (atelier) ; sinon « inactif » ou « disponible ».

export const ASSIGNMENT_FILTERS = {
  ALL: '__all__',
  ASSIGNE: 'assigne',
  DISPONIBLE: 'disponible',
  DEFECTUEUX: 'defectueux',
  HORS_SERVICE: 'hors_service',
  INACTIF: 'inactif',
};

const key = (value) => String(value ?? '').trim().toLowerCase();

/** Référence du terminal → version active du point de vente qui l'utilise. */
export function buildMobiAssignments(points = []) {
  const byTerminal = new Map();
  for (const point of points || []) {
    if (point?.statut !== 'Actif') continue;
    const reference = key(point.terminalReference);
    if (reference) byTerminal.set(reference, point);
  }
  return byTerminal;
}

/** { key: valeur de ASSIGNMENT_FILTERS (hors ALL), point } */
export function terminalAssignmentState(terminal, assignments) {
  const point = assignments?.get(key(terminal?.reference)) || null;
  if (point) return { key: ASSIGNMENT_FILTERS.ASSIGNE, point };
  const etat = key(terminal?.etat_technique) || 'operationnel';
  if (etat === ASSIGNMENT_FILTERS.DEFECTUEUX) return { key: ASSIGNMENT_FILTERS.DEFECTUEUX, point: null };
  if (etat === ASSIGNMENT_FILTERS.HORS_SERVICE) return { key: ASSIGNMENT_FILTERS.HORS_SERVICE, point: null };
  if (String(terminal?.statut || 'Actif') === 'Inactif') return { key: ASSIGNMENT_FILTERS.INACTIF, point: null };
  return { key: ASSIGNMENT_FILTERS.DISPONIBLE, point: null };
}

/** Terminal utilisable sur un point de vente : actif et opérationnel (état technique). */
export const isMobiTerminalUsable = (terminal) => String(terminal?.statut || 'Actif') === 'Actif'
  && (key(terminal?.etat_technique) || 'operationnel') === 'operationnel';

/** Terminaux actifs, opérationnels et sans point de vente (stock disponible). */
export function availableMobiTerminals(terminals = [], points = []) {
  const assignments = buildMobiAssignments(points);
  return (terminals || []).filter((terminal) => terminalAssignmentState(terminal, assignments).key === ASSIGNMENT_FILTERS.DISPONIBLE);
}
