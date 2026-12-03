// Demandes de modification du planning MOBI (comme le planning 20XX) : le technicien demande une
// indisponibilité ou un changement de date ; le chef d'agence puis l'Exploitation les traitent.
// Règles pures ; l'accès à la base est dans mobiDemandesRepository.js.
import { MAINTENANCE_REQUEST_STATUSES, MAINTENANCE_REQUEST_TYPES } from '@/lib/maintenancePlanningRequests';
import { PLANNING_STATUTS, localDate } from './mobiPlanningModel.js';

export const DEMANDE_STATUTS = MAINTENANCE_REQUEST_STATUSES;
export const DEMANDE_TYPES = MAINTENANCE_REQUEST_TYPES;
export const DEMANDE_EN_COURS = [DEMANDE_STATUTS.PENDING_CHEF, DEMANDE_STATUTS.PENDING_EXPLOITATION];

const text = (value) => String(value ?? '').trim();

/** Demande en cours (chef ou Exploitation) pour chaque intervention planifiée : Map id → demande. */
export const pendingDemandeByPlanning = (demandes = []) => new Map((demandes || [])
  .filter((demande) => DEMANDE_EN_COURS.includes(demande.statut))
  .map((demande) => [String(demande.mobi_planning_id), demande]));

/** Une modification ne se demande que pour une intervention encore planifiée, à venir (pas passée). */
export const canRequestModification = (row, today = localDate()) => row?.statut === PLANNING_STATUTS.PLANIFIEE
  && text(row.date_prevue).slice(0, 10) >= today;

/** Message d'erreur du formulaire, ou null. */
export function demandeError(form, row, today = localDate()) {
  if (!canRequestModification(row, today)) return 'Cette intervention ne peut plus être modifiée.';
  if (!Object.values(DEMANDE_TYPES).includes(form?.type)) return 'Choisissez le type de demande.';
  if (form.type === DEMANDE_TYPES.DATE_CHANGE) {
    const date = text(form.dateSouhaitee);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Indiquez la nouvelle date souhaitée.';
    if (date < today) return 'La date souhaitée ne peut pas être passée.';
    if (date === text(row.date_prevue).slice(0, 10)) return 'Choisissez une autre date que celle prévue.';
  }
  if (!text(form.motif)) return 'Indiquez le motif de la demande.';
  return null;
}

/** Ligne à insérer dans mobi_planning_demandes. */
export function demandePayload(form, row, technicien) {
  return {
    mobi_planning_id: row.id,
    point_vente_uid: row.point_vente_uid || null,
    code_point_vente: row.code_point_vente || null,
    agence_nom: row.agence_nom || null,
    region: row.region || null,
    terminal_reference: row.terminal_reference || null,
    technicien_id: String(technicien?.id ?? row.technicien_id),
    technicien_matricule: technicien?.matricule || null,
    technicien_nom: text([technicien?.prenom, technicien?.nom].filter(Boolean).join(' ')) || row.technicien_nom || null,
    date_prevue: text(row.date_prevue).slice(0, 10),
    creneau: row.creneau,
    type_demande: form.type,
    date_souhaitee: form.type === DEMANDE_TYPES.DATE_CHANGE ? text(form.dateSouhaitee) : null,
    motif: text(form.motif),
    statut: DEMANDE_STATUTS.PENDING_CHEF,
  };
}

/** Forme commune au tableau des demandes 20XX (PlanningRequestsTable). */
export const asPlanningRequest = (demande) => ({ ...demande, date_planification: demande.date_prevue });
