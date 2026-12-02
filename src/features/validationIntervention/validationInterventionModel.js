// Validation des interventions à distance : règles pures (statuts, relance, planning, demandes, fiche).
// Les mêmes contrôles sont refaits par la base (validation_intervention_*). Voir
// docs/SPEC-VALIDATION-INTERVENTIONS.md.
import { extractMaintenancePlanningDateKey, getMaintenanceShiftFromDateTime } from '@/lib/maintenancePlanning';

export const VALIDATION_TABLE = 'interventions_validations';

export const CIBLES = { T20XX: '20xx', MOBI: 'mobi' };

/** Fonctionnalité (Profil et Fonctionnalité) qui active la validation, par type de terminal. */
export const VALIDATION_FEATURES = { '20xx': 'validation-intervention-20xx', mobi: 'validation-intervention-mobi' };

export const VALIDATION_STATUTS = { EN_ATTENTE: 'en_attente', VALIDEE: 'validee', REFUSEE: 'refusee' };
export const VALIDATION_STATUT_META = {
  en_attente: { label: 'En attente de validation', tone: 'warning' },
  validee: { label: 'Validée', tone: 'success' },
  refusee: { label: 'Refusée', tone: 'danger' },
};

export const DESTINATAIRES = { CHEF_AGENCE: 'chef_agence', GUICHETIERE: 'guichetiere' };
export const DESTINATAIRE_LABELS = { chef_agence: "Chef d'agence", guichetiere: 'Guichetière' };

/** Écran où le destinataire valide (cloche, notification push). */
export const VALIDATION_ROUTES = {
  chef_agence: '/espace-chef-agence/planning-maintenance',
  guichetiere: '/espace-guichetiere/mes-points-vente-mobi',
  technicien: '/espace-technicien',
};

/** Délai minimal entre la demande (ou le dernier rappel) et un nouveau rappel. */
export const RAPPEL_INTERVALLE_MINUTES = 30;
/** Interventions validées que le technicien voit encore dans sa liste (fiche à portée de main). */
export const VALIDEES_VISIBLES_JOURS = 7;

const text = (value) => String(value ?? '').trim();
const key = (value) => text(value).toLowerCase();
const time = (value) => {
  const date = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(date) ? null : date;
};

// ── Relance ─────────────────────────────────────────────────────────────────
/** Moment à partir duquel le technicien peut relancer (null si la demande n'attend plus). */
export function nextReminderAt(row) {
  if (row?.statut !== VALIDATION_STATUTS.EN_ATTENTE) return null;
  const last = time(row.dernier_rappel_le) ?? time(row.created_at) ?? 0;
  return last + RAPPEL_INTERVALLE_MINUTES * 60 * 1000;
}

export const canRemind = (row, now = Date.now()) => {
  const at = nextReminderAt(row);
  return at != null && now >= at;
};

/** Minutes restantes avant de pouvoir relancer (0 si possible). */
export const minutesBeforeReminder = (row, now = Date.now()) => {
  const at = nextReminderAt(row);
  return at == null ? 0 : Math.max(0, Math.ceil((at - now) / 60000));
};

// ── Listes ──────────────────────────────────────────────────────────────────
/**
 * Demandes que le technicien suit : en attente, refusées pas encore vues, validées récemment.
 * Les plus récentes d'abord.
 */
export function technicienVisible(rows = [], now = Date.now()) {
  const since = now - VALIDEES_VISIBLES_JOURS * 24 * 3600 * 1000;
  return (rows || [])
    .filter((row) => row.statut === VALIDATION_STATUTS.EN_ATTENTE
      || (row.statut === VALIDATION_STATUTS.REFUSEE && !row.refus_vu_le)
      || (row.statut === VALIDATION_STATUTS.VALIDEE && (time(row.traitee_le) ?? 0) >= since))
    .sort((a, b) => (time(b.created_at) ?? 0) - (time(a.created_at) ?? 0));
}

/** Références de remplacement réservées par les demandes en attente (minuscules). */
export function reservedReplacements(rows = [], cible = null) {
  return new Set((rows || [])
    .filter((row) => row.statut === VALIDATION_STATUTS.EN_ATTENTE && (!cible || row.cible === cible))
    .flatMap((row) => row.remplacements || [])
    .map(key)
    .filter(Boolean));
}

/** Plannings MOBI dont l'intervention attend sa validation. */
export const pendingPlanningIds = (rows = []) => new Set((rows || [])
  .filter((row) => row.statut === VALIDATION_STATUTS.EN_ATTENTE && row.cible === CIBLES.MOBI && row.planning_id != null)
  .map((row) => String(row.planning_id)));

// ── Planning ────────────────────────────────────────────────────────────────
/**
 * Demande en attente qui correspond à une intervention du planning (PlanningBoard), ou null.
 * MOBI : la demande porte le planning réalisé. 20XX : même règle que l'exécution du planning
 * (technicien, jour, créneau et agence).
 */
export function pendingForPlanningItem(item, rows = []) {
  if (!item || ['realisee', 'annulee'].includes(item.etat)) return null;
  const pending = (rows || []).filter((row) => row.statut === VALIDATION_STATUTS.EN_ATTENTE && row.cible === item.cible);
  if (item.cible === CIBLES.MOBI) {
    return pending.find((row) => row.planning_id != null && String(row.planning_id) === String(item.raw?.id)) || null;
  }
  const raw = item.raw || {};
  return pending.find((row) => String(row.technicien_id ?? '') === String(raw.technicien_id ?? '')
    && extractMaintenancePlanningDateKey(row.date_intervention) === String(raw.date_planification || '').slice(0, 10)
    && getMaintenanceShiftFromDateTime(row.date_intervention) === raw.creneau
    && ((row.agence_id && String(row.agence_id) === String(raw.agence_id))
      || (row.agence_nom && key(row.agence_nom) === key(raw.agence_nom || raw.agenceNom)))) || null;
}

/**
 * Interventions du planning à valider : état « à valider » ; ouvrables (clic) si `canValidate`.
 */
export const A_VALIDER = 'a_valider';
export function withPendingValidations(items = [], rows = [], { canValidate = false } = {}) {
  if (!rows?.length) return items;
  return items.map((item) => {
    const pending = pendingForPlanningItem(item, rows);
    if (!pending) return item;
    return { ...item, etat: A_VALIDER, validationId: pending.id, editable: canValidate || item.editable };
  });
}

// ── Demandes ────────────────────────────────────────────────────────────────
/**
 * Demande 20XX : `row` = ligne de interventions_maintenance préparée par l'écran (sans statut),
 * `items` = sous-ensembles traités, `replacements` = [{ type, sous_ensemble, remplacement }].
 */
export function request20xx({ agence, terminal, technicien, chef, row, items = [], replacements = [], signatureTechnicien, fiche }) {
  const resume = items.length > 1
    ? `${items.length} sous-ensembles · ${items[0]?.typeLabel || ''}`
    : [items[0]?.typeLabel, items[0]?.sousEnsemble, items[0]?.codeLabel].filter(Boolean).join(' · ');
  return {
    cible: CIBLES.T20XX,
    region: agence?.region || null,
    agence_id: agence?.id != null ? String(agence.id) : null,
    agence_nom: text(agence?.nom) || null,
    agence_code_pdv: agence?.codePDV || null,
    terminal_id: terminal?.id != null ? String(terminal.id) : null,
    terminal_reference: terminal?.reference || null,
    type_intervention: row?.type_intervention || null,
    resume: text(resume) || null,
    technicien_id: technicien?.id != null ? String(technicien.id) : null,
    technicien_nom: text([technicien?.prenom, technicien?.nom].filter(Boolean).join(' ')) || text(technicien?.matricule) || null,
    signature_technicien: signatureTechnicien,
    destinataire_role: DESTINATAIRES.CHEF_AGENCE,
    destinataire_id: chef?.id != null ? String(chef.id) : null,
    destinataire_matricule: chef?.matricule || null,
    destinataire_nom: text([chef?.prenom, chef?.nom].filter(Boolean).join(' ')),
    remplacements: replacements.map((item) => item.remplacement).filter(Boolean),
    payload: {
      agence_id: agence?.id != null ? String(agence.id) : null,
      type_terminal: terminal?.type_terminal || null,
      intervention: row,
      remplacements: replacements,
    },
    fiche: fiche || {},
  };
}

/** Demande MOBI : `payload` = corps de mobi_enregistrer_intervention, sans la signature de l'agence. */
export function requestMobi({ point, payload, destinataire, technicienNom, planningId = null, codeLabel = '' }) {
  const { signature: _signature, signature_technicien: signatureTechnicien, ...rest } = payload || {};
  const resume = [
    rest.type === 'curative' ? 'Curative' : 'Préventive',
    codeLabel || rest.code_panne,
    rest.remplacer ? `${point?.terminalReference} → ${rest.nouveau_terminal_reference}` : null,
  ].filter(Boolean).join(' · ');
  return {
    cible: CIBLES.MOBI,
    region: point?.region || null,
    agence_nom: text(point?.agenceNom) || null,
    agence_code_pdv: point?.agenceCodePDV || null,
    point_vente_uid: point?.pointVenteUid || null,
    code_point_vente: point?.codePointVente || null,
    terminal_reference: point?.terminalReference || null,
    planning_id: planningId,
    type_intervention: rest.type || null,
    resume,
    technicien_id: rest.technicien_id || null,
    technicien_nom: rest.technicien_nom || technicienNom || null,
    signature_technicien: signatureTechnicien,
    destinataire_role: destinataire?.role,
    destinataire_id: destinataire?.id != null ? String(destinataire.id) : null,
    destinataire_matricule: destinataire?.matricule || null,
    destinataire_nom: text(destinataire?.nom),
    remplacements: rest.remplacer && rest.nouveau_terminal_reference ? [rest.nouveau_terminal_reference] : [],
    payload: { ...rest, signataire_role: destinataire?.role, signataire_nom: text(destinataire?.nom) },
    fiche: {},
  };
}

// ── Fiche d'intervention ────────────────────────────────────────────────────
/**
 * Données de la fiche (buildFicheInterventionHtml) d'une demande validée.
 * 20XX : la fiche préparée par le technicien ; MOBI : construite depuis la demande.
 */
export function ficheParams(row, { signature, signataireNom, validationDate }) {
  const fiche = row?.fiche || {};
  const signataireRole = row?.destinataire_role || DESTINATAIRES.CHEF_AGENCE;
  const common = {
    validationDate,
    validationState: 'Validation complete',
    techSig: row?.signature_technicien || null,
    chefSig: signature || row?.signature_validation || null,
    chefAgenceName: text(signataireNom) || row?.traitee_par_nom || row?.destinataire_nom || 'N/A',
    signataireRole,
  };
  if (row?.cible !== CIBLES.MOBI) {
    return {
      ...fiche,
      ...common,
      technicienName: fiche.technicienName || row?.technicien_nom || 'N/A',
      agenceNom: fiche.agenceNom || row?.agence_nom || 'N/A',
      terminalRef: fiche.terminalRef || row?.terminal_reference || 'N/A',
    };
  }
  const payload = row.payload || {};
  const curative = payload.type === 'curative';
  const typeLabel = curative ? 'Curative' : 'Préventive';
  const codeLabel = fiche.codeLabel || payload.code_panne || 'Aucun code panne';
  const remplacementValue = payload.remplacer ? `${row.terminal_reference} → ${payload.nouveau_terminal_reference}` : 'Aucun remplacement';
  const commentValue = text(payload.commentaire) || 'Aucun commentaire';
  return {
    ...common,
    typeLabel,
    codeLabel,
    detailLabel: 'Point de vente',
    detailValue: row.code_point_vente || 'N/A',
    remplacementValue,
    commentValue,
    technicienName: row.technicien_nom || 'N/A',
    techMatricule: fiche.techMatricule || 'Sans matricule',
    chefRef: DESTINATAIRE_LABELS[signataireRole],
    agenceNom: row.agence_nom || 'N/A',
    terminalRef: [row.terminal_reference, row.code_point_vente].filter(Boolean).join(' · ') || 'N/A',
    sousEnsemble: 'Terminal MOBI',
    photos: [],
    interventions: [{
      sousEnsemble: row.terminal_reference || 'Terminal MOBI',
      typeLabel,
      codeLabel,
      detailValue: curative ? codeLabel : 'Maintenance préventive',
      remplacementValue,
      commentaire: commentValue,
    }],
  };
}

/** Chemin de la fiche dans le stockage (stable : une nouvelle tentative remplace la précédente). */
export const fichePath = (row) => `${row?.cible === CIBLES.MOBI ? 'validations_mobi' : 'validations_maintenance'}/validation_intervention_${row?.id}.html`;
