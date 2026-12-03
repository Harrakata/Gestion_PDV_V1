// Maintenance des terminaux MOBI : règles pures (intervention du technicien, atelier).
// Les mêmes contrôles sont refaits par la base (mobi_enregistrer_intervention / _reparation).

export const MOBI_TABLES = {
  CODES: 'mobi_codes',
  INTERVENTIONS: 'mobi_interventions',
  REPARATIONS: 'mobi_reparations',
  TERMINAUX: 'terminaux_mobi',
  POINTS: 'points_vente_mobi',
  PLANNING: 'mobi_planning',
};

export const CODE_TYPES = { PANNE: 'panne', REPARATION: 'reparation' };
export const CODE_TYPE_LABELS = { panne: 'Code panne', reparation: 'Action de réparation' };

export const INTERVENTION_TYPES = { PREVENTIVE: 'preventive', CURATIVE: 'curative' };
export const INTERVENTION_TYPE_LABELS = { preventive: 'Préventive', curative: 'Curative' };

export const SIGNATAIRES = { CHEF_AGENCE: 'chef_agence', GUICHETIERE: 'guichetiere' };
export const SIGNATAIRE_LABELS = { chef_agence: "Chef d'agence", guichetiere: 'Guichetière' };

export const ETATS_TECHNIQUES = { OPERATIONNEL: 'operationnel', DEFECTUEUX: 'defectueux', HORS_SERVICE: 'hors_service' };
export const ETAT_TECHNIQUE_LABELS = { operationnel: 'Opérationnel', defectueux: 'Défectueux', hors_service: 'Hors service' };

export const REPARATION_RESULTATS = { REPARE: 'repare', HORS_SERVICE: 'hors_service' };
export const REPARATION_RESULTAT_LABELS = { repare: 'Réparé, remis en stock', hors_service: 'Hors service' };

const text = (value) => String(value ?? '').trim();
const key = (value) => text(value).toLowerCase();

/** État technique d'un terminal (colonne absente avant la migration : opérationnel). */
export const etatTechnique = (terminal) => text(terminal?.etat_technique) || ETATS_TECHNIQUES.OPERATIONNEL;

export const activeCodes = (codes = [], type) => (codes || [])
  .filter((code) => code.type === type && code.actif !== false)
  .sort((a, b) => text(a.code).localeCompare(text(b.code), 'fr', { numeric: true }));

/** Points de vente actifs (une ligne par point de vente : la version en cours). */
export function activePoints(points = []) {
  const byUid = new Map();
  for (const point of points || []) {
    if (point?.statut !== 'Actif') continue;
    const current = byUid.get(point.pointVenteUid);
    if (!current || text(point.dateDebutValidite) > text(current.dateDebutValidite)) byUid.set(point.pointVenteUid, point);
  }
  return [...byUid.values()].sort((a, b) => text(a.codePointVente).localeCompare(text(b.codePointVente), 'fr', { numeric: true }));
}

export const pointMatches = (point, query) => {
  const q = key(query);
  if (!q) return true;
  return [point.codePointVente, point.agenceNom, point.terminalReference, point.guichetiereNom, point.guichetiereMatricule, point.region]
    .some((value) => key(value).includes(q));
};

/**
 * Erreurs d'une intervention avant envoi (null si complète).
 * draft : { type, point, codePanne, remplacer, nouveauTerminal, signataireRole, signataireNom, signature, signatureTechnicien }
 * remote : validation à distance (le signataire signe depuis son espace, pas sur cet appareil).
 */
// Fiche d'intervention en trois étapes, comme la fiche 20XX : 1. point de vente et type,
// 2. détails (panne, commentaire, remplacement), 3. signatures.
const selectionError = (draft) => {
  if (!draft?.point) return 'Choisissez le point de vente.';
  if (!Object.values(INTERVENTION_TYPES).includes(draft.type)) return "Choisissez le type d'intervention.";
  return null;
};
const detailsError = (draft, availableReferences) => {
  if (draft.type === INTERVENTION_TYPES.CURATIVE && !text(draft.codePanne)) return 'Une intervention curative demande un code de panne.';
  if (draft.remplacer) {
    const nouveau = key(draft.nouveauTerminal);
    if (!nouveau) return 'Choisissez le terminal de remplacement.';
    if (nouveau === key(draft.point.terminalReference)) return 'Choisissez un autre terminal pour le remplacement.';
    if (!availableReferences.map(key).includes(nouveau)) return "Ce terminal n'est plus disponible.";
  }
  return null;
};
const signaturesError = (draft, remote) => {
  if (!Object.values(SIGNATAIRES).includes(draft.signataireRole)) return 'Choisissez qui signe : chef d’agence ou guichetière.';
  if (!text(draft.signataireNom)) return 'Indiquez le nom du signataire.';
  if (!String(draft.signatureTechnicien || '').startsWith('data:image/')) return 'Signez l’intervention (technicien).';
  if (!remote && !String(draft.signature || '').startsWith('data:image/')) return "Faites signer l'intervention.";
  return null;
};

/** Ce qui manque pour quitter l'étape `step` (1, 2 ou 3) ; null si l'étape est complète. */
export function interventionStepError(draft, step, { availableReferences = [], remote = false } = {}) {
  return selectionError(draft)
    || (step >= 2 ? detailsError(draft, availableReferences) : null)
    || (step >= 3 ? signaturesError(draft, remote) : null);
}

export function interventionError(draft, options = {}) {
  return interventionStepError(draft, 3, options);
}

/** Corps envoyé à mobi_enregistrer_intervention. */
export function interventionPayload(draft, technicien) {
  return {
    type: draft.type,
    point_vente_uid: draft.point.pointVenteUid,
    code_panne: text(draft.codePanne) || null,
    commentaire: text(draft.commentaire) || null,
    remplacer: Boolean(draft.remplacer),
    nouveau_terminal_reference: draft.remplacer ? text(draft.nouveauTerminal) : null,
    technicien_id: technicien?.id != null ? String(technicien.id) : null,
    technicien_nom: text([technicien?.prenom, technicien?.nom].filter(Boolean).join(' ')) || text(technicien?.matricule) || null,
    signataire_role: draft.signataireRole,
    signataire_nom: text(draft.signataireNom),
    signature: draft.signature,
    signature_technicien: draft.signatureTechnicien,
    planning_id: draft.planningId || null,
    // Vérification GPS sur site (si activée) : position, distance à l'agence, justification hors rayon.
    ...(draft.geo ? {
      latitude: draft.geo.latitude ?? null,
      longitude: draft.geo.longitude ?? null,
      geo_distance_m: draft.geo.geo_distance_m ?? null,
      geo_verified: draft.geo.geo_verified ?? null,
      geo_justification: text(draft.geo.geo_justification) || null,
    } : {}),
  };
}

/** Erreur d'une réparation avant envoi (null si complète). draft : { terminal, actions[], resultat } */
export function reparationError(draft) {
  if (!text(draft?.terminal)) return 'Choisissez le terminal à réparer.';
  if (!Object.values(REPARATION_RESULTATS).includes(draft.resultat)) return 'Indiquez le résultat de la réparation.';
  if (draft.resultat === REPARATION_RESULTATS.REPARE && !(draft.actions || []).length) return 'Indiquez au moins une action de réparation.';
  return null;
}

/**
 * Stock défectueux : terminaux défectueux, avec l'intervention qui les a retirés du terrain
 * (la plus récente où ils ont été remplacés).
 */
export function defectiveStock(terminals = [], interventions = []) {
  const lastReplacement = new Map();
  for (const intervention of interventions || []) {
    if (!intervention.remplacement) continue;
    const ref = key(intervention.terminal_reference);
    const current = lastReplacement.get(ref);
    if (!current || text(intervention.date_intervention) > text(current.date_intervention)) lastReplacement.set(ref, intervention);
  }
  return (terminals || [])
    .filter((terminal) => etatTechnique(terminal) === ETATS_TECHNIQUES.DEFECTUEUX)
    .map((terminal) => ({ terminal, origine: lastReplacement.get(key(terminal.reference)) || null }))
    .sort((a, b) => text(b.origine?.date_intervention).localeCompare(text(a.origine?.date_intervention)) || text(a.terminal.reference).localeCompare(text(b.terminal.reference)));
}

/** Erreur d'un code avant enregistrement ; `codes` = liste actuelle (même type) pour l'unicité. */
export function codeError(draft, codes = []) {
  if (!Object.values(CODE_TYPES).includes(draft?.type)) return 'Type de code invalide.';
  if (!text(draft.code)) return 'Le code est obligatoire.';
  if (!text(draft.libelle)) return 'Le libellé est obligatoire.';
  const duplicate = (codes || []).some((code) => code.type === draft.type && code.id !== draft.id && key(code.code) === key(draft.code));
  return duplicate ? 'Ce code existe déjà.' : null;
}

// ── Périmètre de supervision (chef de secteur, directeur régional / général) ──
const normPerimetre = (value) => String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Noms des agences d'un périmètre : { kind: 'secteur' | 'region', value } ; 'tout' → null (pas de limite).
 */
export function agenceNamesInPerimeter(agences = [], perimetre = null) {
  if (!perimetre || perimetre.kind === 'tout') return null;
  const field = perimetre.kind === 'secteur' ? 'secteur' : 'region';
  const wanted = normPerimetre(perimetre.value);
  return (agences || []).filter((agence) => wanted && normPerimetre(agence[field]) === wanted).map((agence) => agence.nom);
}

/** Points de vente Mobi d'un périmètre : rattachés à l'une de ses agences (code PDV, sinon nom). */
export function pointsInPerimeter(points = [], agences = [], perimetre = null) {
  if (!perimetre || perimetre.kind === 'tout') return points || [];
  const names = agenceNamesInPerimeter(agences, perimetre);
  const inScope = new Set((agences || []).filter((agence) => names.includes(agence.nom)));
  const codes = new Set([...inScope].map((agence) => normPerimetre(agence.codePDV)).filter(Boolean));
  const noms = new Set(names.map(normPerimetre));
  return (points || []).filter((point) => (point.agenceCodePDV && codes.has(normPerimetre(point.agenceCodePDV))) || noms.has(normPerimetre(point.agenceNom)));
}

