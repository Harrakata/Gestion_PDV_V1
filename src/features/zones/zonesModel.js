// ════════════════════════════════════════════════════════════════════════════
//  Zones techniciens — règles pures (sans base ni écran).
//
//  Une zone regroupe des agences (avec leurs terminaux fixes) et/ou des points de vente Mobi.
//  Des techniciens en ont la charge par périodes [debut, fin) : un titulaire, et un remplaçant
//  ponctuel qui prend la main pendant sa période. Responsable à un instant : le remplaçant en
//  période, sinon le titulaire en période.
//
//  Point de vente Mobi : il appartient à la zone qui le liste ; sinon, à la zone de son agence.
//  Voir docs/SPEC-ZONES-TECHNICIENS.md. Module sans dépendance (tests/unit/zonesTechniciens.test.js).
// ════════════════════════════════════════════════════════════════════════════

export const ZONE_FEATURE_KEY = 'zones-techniciens';

export const ZONE_TABLES = {
  ZONES: 'zones_techniciens',
  PERIMETRE: 'zones_techniciens_perimetre',
  AFFECTATIONS: 'zones_techniciens_affectations',
  RAPPELS: 'zones_techniciens_rappels',
  EVENEMENTS: 'zones_techniciens_evenements',
};

export const ELEMENT_TYPES = { AGENCE: 'agence', PVM: 'point_vente_mobi' };

export const ROLES = { TITULAIRE: 'titulaire', REMPLACANT: 'remplacant' };
export const ROLE_LABELS = { titulaire: 'Titulaire', remplacant: 'Remplaçant' };

export const ZONE_STATUTS = { ACTIVE: 'active', ARCHIVEE: 'archivee' };

export const ZONE_ETATS = {
  SANS_TECHNICIEN: 'sans_technicien',
  EN_RETARD: 'en_retard',
  EN_ATTENTE: 'actions_en_attente',
  A_JOUR: 'a_jour',
  ARCHIVEE: 'archivee',
};

export const ZONE_ETAT_META = {
  sans_technicien: { label: 'Sans technicien', tone: 'danger' },
  en_retard: { label: 'En retard', tone: 'danger' },
  actions_en_attente: { label: 'Actions en attente', tone: 'warning' },
  a_jour: { label: 'À jour', tone: 'success' },
  archivee: { label: 'Archivée', tone: 'neutral' },
};

export const ACTION_KINDS = { TICKET: 'ticket', PLANNING: 'planning', PREVENTIVE: 'preventive' };

const ACTIVE_TICKET_STATUTS = new Set(['ouvert', 'en_cours']);
const DAY_MS = 24 * 3600 * 1000;
/** Maintenances planifiées affichées à l'avance. */
export const PLANNING_HORIZON_DAYS = 14;

// ── Outils ───────────────────────────────────────────────────────────────────
/** Instant (ms) d'une date ; null si vide ou illisible. */
export const timeOf = (value) => {
  if (value == null || value === '') return null;
  const ms = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
};
const nowMs = (now) => timeOf(now) ?? Date.now();
const endOf = (row) => timeOf(row?.fin) ?? Infinity;
const startOf = (row) => timeOf(row?.debut) ?? -Infinity;

/** Comparaison de noms : accents, casse et espaces ignorés (comme app_security.norm). */
export const normName = (value) => String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const normKey = (value) => String(value ?? '').trim();
export const elementKey = (type, cle) => `${type}:${normKey(cle)}`;
export const technicienName = (technicien) => [technicien?.prenom, technicien?.nom].filter(Boolean).join(' ').trim()
  || technicien?.matricule || technicien?.technicien_nom || '';

// ── Périodes des techniciens ─────────────────────────────────────────────────
export const isCancelled = (row) => row?.annulee === true;
/** La période couvre-t-elle cet instant ? [debut, fin) */
export const periodCovers = (row, at) => !isCancelled(row) && startOf(row) <= at && endOf(row) > at;
export const periodsOverlap = (a, b) => startOf(a) < endOf(b) && startOf(b) < endOf(a);

const latestFirst = (a, b) => startOf(b) - startOf(a);

/** Techniciens en charge d'une zone à un instant. */
export const responsibleAt = (affectations, at = Date.now()) => {
  const when = nowMs(at);
  const covering = (affectations || []).filter((row) => periodCovers(row, when)).sort(latestFirst);
  const titulaire = covering.find((row) => row.role !== ROLES.REMPLACANT) || null;
  const remplacant = covering.find((row) => row.role === ROLES.REMPLACANT) || null;
  return { titulaire, remplacant, responsable: remplacant || titulaire };
};

/** Périodes en cours, programmées, passées et annulées (les plus proches d'abord). */
export const classifyAffectations = (affectations, at = Date.now()) => {
  const when = nowMs(at);
  const groups = { enCours: [], programmees: [], passees: [], annulees: [] };
  (affectations || []).forEach((row) => {
    if (isCancelled(row)) groups.annulees.push(row);
    else if (periodCovers(row, when)) groups.enCours.push(row);
    else if (startOf(row) > when) groups.programmees.push(row);
    else groups.passees.push(row);
  });
  groups.enCours.sort(latestFirst);
  groups.programmees.sort((a, b) => startOf(a) - startOf(b));
  groups.passees.sort((a, b) => endOf(b) - endOf(a));
  groups.annulees.sort(latestFirst);
  return groups;
};

/** Prochain changement de responsable programmé : début d'une période ou fin de l'actuelle. */
export const nextChange = (affectations, at = Date.now()) => {
  const when = nowMs(at);
  const candidates = [];
  (affectations || []).filter((row) => !isCancelled(row)).forEach((row) => {
    if (startOf(row) > when) candidates.push({ at: startOf(row), type: 'debut', affectation: row });
    if (periodCovers(row, when) && endOf(row) !== Infinity) candidates.push({ at: endOf(row), type: 'fin', affectation: row });
  });
  candidates.sort((a, b) => a.at - b.at);
  return candidates[0] || null;
};

/** Erreur de saisie d'une période (null si elle peut être enregistrée). */
export const affectationError = (candidate, existing = []) => {
  if (!normKey(candidate?.technicien_id)) return 'Choisissez un technicien.';
  const debut = timeOf(candidate.debut);
  if (debut == null) return 'Indiquez le début de la période.';
  const fin = timeOf(candidate.fin);
  if (candidate.fin && fin == null) return 'La fin de la période est illisible.';
  if (fin != null && fin <= debut) return 'La fin doit suivre le début.';
  const role = candidate.role === ROLES.REMPLACANT ? ROLES.REMPLACANT : ROLES.TITULAIRE;
  const clash = (existing || []).find((row) => !isCancelled(row)
    && String(row.id) !== String(candidate.id ?? '')
    && (row.role === ROLES.REMPLACANT ? ROLES.REMPLACANT : ROLES.TITULAIRE) === role
    && periodsOverlap(row, candidate));
  if (clash) {
    return role === ROLES.REMPLACANT
      ? `Un remplaçant est déjà prévu sur cette période : ${clash.technicien_nom || clash.technicien_id}.`
      : `Un titulaire est déjà en charge sur cette période : ${clash.technicien_nom || clash.technicien_id}.`;
  }
  return null;
};

/**
 * Changement immédiat de technicien (rôle donné) : la période en cours se termine maintenant, la
 * nouvelle commence maintenant et s'arrête au début de la prochaine période programmée du même
 * rôle (pour ne jamais la chevaucher).
 * @returns {{ error } | { close: { id, fin } | null, open: object }}
 */
export const planChangeNow = ({ affectations, role = ROLES.TITULAIRE, technicien, motif = null, at = Date.now() }) => {
  const when = nowMs(at);
  const sameRole = (affectations || []).filter((row) => !isCancelled(row) && (row.role || ROLES.TITULAIRE) === role);
  const current = sameRole.filter((row) => periodCovers(row, when)).sort(latestFirst)[0] || null;
  if (current && String(current.technicien_id) === String(technicien?.id)) return { error: 'Ce technicien est déjà en charge de la zone.' };
  const nextStart = sameRole.map(startOf).filter((start) => start > when).sort((a, b) => a - b)[0];
  const open = {
    technicien_id: normKey(technicien?.id),
    technicien_nom: technicienName(technicien) || null,
    role,
    debut: new Date(when).toISOString(),
    fin: nextStart != null ? new Date(nextStart).toISOString() : null,
    motif: motif || null,
  };
  if (!open.technicien_id) return { error: 'Choisissez un technicien.' };
  return { close: current ? { id: current.id, fin: open.debut } : null, open };
};

/** Fin d'une période maintenant ; une période pas encore commencée est annulée. */
export const planEnd = (row, at = Date.now()) => {
  const when = nowMs(at);
  if (isCancelled(row)) return { error: 'Cette période est déjà annulée.' };
  if (startOf(row) > when) return { patch: { annulee: true } };
  if (endOf(row) <= when) return { error: 'Cette période est déjà terminée.' };
  return { patch: { fin: new Date(when).toISOString() } };
};

// ── Périmètre ────────────────────────────────────────────────────────────────
export const isOpen = (row) => !row?.fin;

/** Éléments actuels d'une zone (agences puis points de vente, par nom). */
export const zoneElements = (perimetre, zoneId) => (perimetre || [])
  .filter((row) => isOpen(row) && String(row.zone_id) === String(zoneId))
  .sort((a, b) => a.element_type.localeCompare(b.element_type) || String(a.element_nom || '').localeCompare(String(b.element_nom || '')));

/**
 * Ce qu'il faut écrire pour que le périmètre d'une zone devienne `wanted`. Un élément déjà dans
 * une autre zone en est retiré (déplacé).
 * @param wanted [{ element_type, element_cle, element_nom, agence_nom }]
 * @param openRows lignes ouvertes de TOUTES les zones
 * @returns {{ close: string[], open: object[], moved: [{ row, fromZoneId }] }}
 */
export const perimeterPlan = ({ zoneId, wanted, openRows }) => {
  const open = (openRows || []).filter(isOpen);
  const wantedByKey = new Map((wanted || [])
    .filter((item) => normKey(item.element_cle))
    .map((item) => [elementKey(item.element_type, item.element_cle), item]));
  const mine = open.filter((row) => String(row.zone_id) === String(zoneId));
  const mineKeys = new Set(mine.map((row) => elementKey(row.element_type, row.element_cle)));
  const close = mine.filter((row) => !wantedByKey.has(elementKey(row.element_type, row.element_cle))).map((row) => row.id);
  const moved = [];
  const toOpen = [];
  wantedByKey.forEach((item, key) => {
    if (mineKeys.has(key)) return;
    const elsewhere = open.find((row) => String(row.zone_id) !== String(zoneId) && elementKey(row.element_type, row.element_cle) === key);
    if (elsewhere) {
      close.push(elsewhere.id);
      moved.push({ row: elsewhere, fromZoneId: elsewhere.zone_id });
    }
    toOpen.push({
      zone_id: zoneId,
      element_type: item.element_type,
      element_cle: normKey(item.element_cle),
      element_nom: item.element_nom || null,
      agence_nom: item.agence_nom || null,
    });
  });
  return { close, open: toOpen, moved };
};

/**
 * Résolution des zones : à quelle zone appartient une agence, un point de vente, un ticket.
 * @param zones lignes zones_techniciens (seules les actives comptent)
 * @param perimetre lignes zones_techniciens_perimetre (seules les ouvertes comptent)
 * @param agences agences en cours { id, nom, codePDV }
 * @param pvms points de vente Mobi actifs { codePointVente, agenceNom, terminalReference }
 */
export const buildZoneResolver = ({ zones = [], perimetre = [], agences = [], pvms = [] }) => {
  const activeZones = new Map(zones.filter((zone) => zone.statut !== ZONE_STATUTS.ARCHIVEE).map((zone) => [String(zone.id), zone]));
  const byElement = new Map();
  perimetre.filter(isOpen).forEach((row) => {
    if (activeZones.has(String(row.zone_id))) byElement.set(elementKey(row.element_type, row.element_cle), String(row.zone_id));
  });

  const agenceZone = new Map(); // nom normalisé → zone
  const agenceIdZone = new Map();
  const agencesByZone = new Map();
  agences.forEach((agence) => {
    const zoneId = byElement.get(elementKey(ELEMENT_TYPES.AGENCE, agence.codePDV));
    if (!zoneId) return;
    agenceZone.set(normName(agence.nom), zoneId);
    if (agence.id != null) agenceIdZone.set(String(agence.id), zoneId);
    if (!agencesByZone.has(zoneId)) agencesByZone.set(zoneId, []);
    agencesByZone.get(zoneId).push(agence);
  });

  const pvmZone = (pvm) => byElement.get(elementKey(ELEMENT_TYPES.PVM, pvm.codePointVente)) || agenceZone.get(normName(pvm.agenceNom)) || null;
  const mobiRefZone = new Map();
  const pvmsByZone = new Map();
  pvms.forEach((pvm) => {
    const zoneId = pvmZone(pvm);
    if (!zoneId) return;
    const explicit = byElement.has(elementKey(ELEMENT_TYPES.PVM, pvm.codePointVente));
    if (normKey(pvm.terminalReference)) mobiRefZone.set(normKey(pvm.terminalReference), zoneId);
    if (!pvmsByZone.has(zoneId)) pvmsByZone.set(zoneId, []);
    pvmsByZone.get(zoneId).push({ ...pvm, explicit });
  });

  const zoneOfAgenceNom = (nom) => agenceZone.get(normName(nom)) || null;
  const zoneOfAgenceId = (id) => (id == null ? null : agenceIdZone.get(String(id)) || null);
  const zoneOfMobiRef = (ref) => mobiRefZone.get(normKey(ref)) || null;

  /** Zone d'un ticket : celle enregistrée par la base, sinon terminal Mobi, sinon agence. */
  const zoneOfTicket = (ticket) => {
    if (ticket?.zone_id) return activeZones.has(String(ticket.zone_id)) ? String(ticket.zone_id) : null;
    if (ticket?.terminal_kind === 'mobi' && zoneOfMobiRef(ticket.terminal_reference)) return zoneOfMobiRef(ticket.terminal_reference);
    return zoneOfAgenceNom(ticket?.agence_nom);
  };

  return {
    zone: (zoneId) => activeZones.get(String(zoneId)) || null,
    zoneOfAgenceNom,
    zoneOfAgenceId,
    zoneOfMobiRef,
    zoneOfPvm: pvmZone,
    zoneOfTicket,
    agencesOf: (zoneId) => agencesByZone.get(String(zoneId)) || [],
    pvmsOf: (zoneId) => pvmsByZone.get(String(zoneId)) || [],
  };
};

// ── Actions en attente ───────────────────────────────────────────────────────
export const isActiveTicket = (ticket) => ACTIVE_TICKET_STATUTS.has(ticket?.statut);

/**
 * Actions en attente d'une zone : incidents actifs, maintenances planifiées (à venir ou non
 * effectuées), terminaux à maintenance préventive. Les retards d'abord.
 * @param planning lignes planning_maintenance avec `execution` (planifiee | effectuee | non_effectuee | annulee)
 * @param dueTerminals [{ terminalId, agenceId, reference, agenceNom, detail }] préventives dues
 * @param isOverdue (ticket) → bool, délai de résolution dépassé
 */
export const buildZoneActions = ({ zoneId, resolver, tickets = [], planning = [], dueTerminals = [], isOverdue = () => false, at = Date.now(), horizonDays = PLANNING_HORIZON_DAYS }) => {
  const when = nowMs(at);
  const zone = String(zoneId);
  const actions = [];

  tickets.filter((ticket) => isActiveTicket(ticket) && resolver.zoneOfTicket(ticket) === zone).forEach((ticket) => {
    actions.push({
      kind: ACTION_KINDS.TICKET,
      key: `ticket-${ticket.id}`,
      ref: String(ticket.id),
      titre: ticket.titre || ticket.code || 'Ticket',
      code: ticket.code || null,
      agenceNom: ticket.agence_nom || null,
      date: ticket.created_at || null,
      retard: Boolean(isOverdue(ticket)),
      aAssigner: !normKey(ticket.assigne_a_id),
      assigneId: normKey(ticket.assigne_a_id) || null,
      assigneNom: ticket.assigne_a_nom || null,
      priorite: ticket.priorite || null,
      statut: ticket.statut,
      row: ticket,
    });
  });

  const horizon = when + horizonDays * DAY_MS;
  planning.filter((row) => (resolver.zoneOfAgenceId(row.agence_id) || resolver.zoneOfAgenceNom(row.agence_nom)) === zone).forEach((row) => {
    if (row.execution !== 'non_effectuee' && row.execution !== 'planifiee') return;
    const date = timeOf(row.date_planification);
    if (row.execution === 'planifiee' && (date == null || date > horizon)) return;
    actions.push({
      kind: ACTION_KINDS.PLANNING,
      key: `planning-${row.id}`,
      ref: String(row.id),
      titre: row.execution === 'non_effectuee' ? 'Maintenance planifiée non effectuée' : 'Maintenance planifiée',
      agenceNom: row.agence_nom || null,
      date: row.date_planification || null,
      creneau: row.creneau || null,
      retard: row.execution === 'non_effectuee',
      assigneId: normKey(row.technicien_id) || null,
      assigneNom: row.technicien_label || null,
      row,
    });
  });

  dueTerminals.filter((terminal) => resolver.zoneOfAgenceId(terminal.agenceId) === zone).forEach((terminal) => {
    actions.push({
      kind: ACTION_KINDS.PREVENTIVE,
      key: `preventive-${terminal.terminalId}`,
      ref: String(terminal.terminalId),
      titre: 'Maintenance préventive à faire',
      reference: terminal.reference || null,
      agenceNom: terminal.agenceNom || null,
      detail: terminal.detail || null,
      date: null,
      retard: false,
      row: terminal,
    });
  });

  const order = { [ACTION_KINDS.TICKET]: 0, [ACTION_KINDS.PLANNING]: 1, [ACTION_KINDS.PREVENTIVE]: 2 };
  return actions.sort((a, b) => Number(b.retard) - Number(a.retard)
    || order[a.kind] - order[b.kind]
    || (timeOf(a.date) ?? Infinity) - (timeOf(b.date) ?? Infinity));
};

export const summarizeActions = (actions = []) => ({
  total: actions.length,
  retard: actions.filter((action) => action.retard).length,
  tickets: actions.filter((action) => action.kind === ACTION_KINDS.TICKET).length,
  aAssigner: actions.filter((action) => action.kind === ACTION_KINDS.TICKET && action.aAssigner).length,
  planning: actions.filter((action) => action.kind === ACTION_KINDS.PLANNING).length,
  nonEffectuees: actions.filter((action) => action.kind === ACTION_KINDS.PLANNING && action.retard).length,
  preventives: actions.filter((action) => action.kind === ACTION_KINDS.PREVENTIVE).length,
});

/** État affiché d'une zone. */
export const zoneEtat = ({ zone, responsable, summary }) => {
  if (zone?.statut === ZONE_STATUTS.ARCHIVEE) return ZONE_ETATS.ARCHIVEE;
  if (!responsable) return ZONE_ETATS.SANS_TECHNICIEN;
  if (summary?.retard > 0) return ZONE_ETATS.EN_RETARD;
  if (summary?.total > 0) return ZONE_ETATS.EN_ATTENTE;
  return ZONE_ETATS.A_JOUR;
};

// ── Vue d'un technicien ──────────────────────────────────────────────────────
/**
 * Zones d'un technicien : celles dont il a la charge maintenant (avec, pour un titulaire, son
 * remplaçant éventuel) et ses périodes programmées.
 * @param affectations toutes les affectations des zones concernées
 */
export const zonesOfTechnicien = (affectations, technicienId, at = Date.now()) => {
  const when = nowMs(at);
  const id = normKey(technicienId);
  const byZone = new Map();
  (affectations || []).forEach((row) => {
    const key = String(row.zone_id);
    if (!byZone.has(key)) byZone.set(key, []);
    byZone.get(key).push(row);
  });
  const current = [];
  const upcoming = [];
  (affectations || []).filter((row) => !isCancelled(row) && normKey(row.technicien_id) === id).forEach((row) => {
    if (periodCovers(row, when)) {
      const { responsable, remplacant } = responsibleAt(byZone.get(String(row.zone_id)), when);
      current.push({
        zoneId: String(row.zone_id),
        affectation: row,
        responsable: normKey(responsable?.technicien_id) === id,
        remplacePar: row.role !== ROLES.REMPLACANT && remplacant && normKey(remplacant.technicien_id) !== id ? remplacant : null,
      });
    } else if (startOf(row) > when) {
      upcoming.push({ zoneId: String(row.zone_id), affectation: row });
    }
  });
  upcoming.sort((a, b) => startOf(a.affectation) - startOf(b.affectation));
  // Une zone n'apparaît qu'une fois parmi les zones en cours (remplaçant d'abord).
  const seen = new Set();
  const unique = current.sort((a, b) => Number(b.responsable) - Number(a.responsable)).filter((item) => !seen.has(item.zoneId) && seen.add(item.zoneId));
  return { current: unique, upcoming };
};

// ── Historique ───────────────────────────────────────────────────────────────
const ELEMENT_LABELS = {
  agence: { ajoute: 'Agence ajoutée', retire: 'Agence retirée' },
  point_vente_mobi: { ajoute: 'Point de vente Mobi ajouté', retire: 'Point de vente Mobi retiré' },
};

/**
 * Libellé d'un événement du journal.
 * @param formatDate (valeur) → texte, à la langue de l'affichage
 * @returns {{ titre: string, detail: string | null }}
 */
export const describeEvent = (event, formatDate = (value) => String(value ?? '')) => {
  const d = event?.details || {};
  const element = d.element_nom ? `${d.element_nom}${d.element_cle && d.element_cle !== d.element_nom ? ` (${d.element_cle})` : ''}` : (d.element_cle || null);
  const period = () => (d.fin ? `${formatDate(d.debut)} → ${formatDate(d.fin)}` : `À partir du ${formatDate(d.debut)}`);
  const who = d.technicien_nom || d.technicien_id || '';
  switch (event?.type) {
    case 'zone_creee': return { titre: 'Zone créée', detail: d.nom || null };
    case 'zone_modifiee': {
      const changes = [];
      if (d.avant?.nom !== d.apres?.nom) changes.push(`Nom : ${d.avant?.nom || '—'} → ${d.apres?.nom || '—'}`);
      if ((d.avant?.code || '') !== (d.apres?.code || '')) changes.push(`Code : ${d.avant?.code || '—'} → ${d.apres?.code || '—'}`);
      if ((d.avant?.description || '') !== (d.apres?.description || '')) changes.push('Description modifiée');
      return { titre: 'Zone modifiée', detail: changes.join(' · ') || null };
    }
    case 'zone_archivee': return { titre: 'Zone archivée', detail: null };
    case 'zone_reactivee': return { titre: 'Zone réactivée', detail: null };
    case 'element_ajoute': return { titre: ELEMENT_LABELS[d.element_type]?.ajoute || 'Élément ajouté', detail: element };
    case 'element_retire': return { titre: ELEMENT_LABELS[d.element_type]?.retire || 'Élément retiré', detail: element };
    case 'technicien_affecte': return {
      titre: d.role === ROLES.REMPLACANT ? 'Remplaçant affecté' : 'Technicien titulaire affecté',
      detail: [who, period(), d.motif ? `« ${d.motif} »` : null].filter(Boolean).join(' · '),
    };
    case 'affectation_modifiee': return { titre: 'Période modifiée', detail: [who, period()].filter(Boolean).join(' · ') };
    case 'affectation_annulee': return { titre: 'Période annulée', detail: [who, period()].filter(Boolean).join(' · ') };
    case 'rappel_envoye': return {
      // Envoi d'une agence (chef d'agence, guichetière) ou rappel de l'Exploitation.
      titre: d.action_type === 'agence' ? "Message d'une agence" : 'Rappel envoyé',
      detail: [who, d.action_libelle].filter(Boolean).join(' · '),
    };
    default: return { titre: event?.type || 'Événement', detail: null };
  }
};

// ── Rappels ──────────────────────────────────────────────────────────────────
/** Libellé court d'une action (rappel, historique). */
export const actionLabel = (action, formatDate = (value) => String(value ?? '')) => {
  if (!action) return 'Rappel';
  switch (action.kind) {
    case ACTION_KINDS.TICKET: return [`Ticket ${action.code || action.ref}`, action.titre, action.agenceNom].filter(Boolean).join(' · ');
    case ACTION_KINDS.PLANNING: return [action.titre, action.agenceNom, action.date ? formatDate(action.date) : null].filter(Boolean).join(' · ');
    case ACTION_KINDS.PREVENTIVE: return [action.titre, action.reference ? `Terminal ${action.reference}` : null, action.agenceNom].filter(Boolean).join(' · ');
    default: return action.titre || 'Rappel';
  }
};

/** Message proposé pour un rappel (modifiable avant l'envoi). */
export const reminderMessage = (action, zoneNom, formatDate = (value) => String(value ?? '')) => {
  const zone = zoneNom ? `Zone ${zoneNom}` : null;
  if (!action) return [zone, 'Merci de faire le point sur les actions en attente de votre zone.'].filter(Boolean).join(' — ');
  const late = action.retard ? ' Cette action est en retard.' : '';
  switch (action.kind) {
    case ACTION_KINDS.TICKET:
      return `${zone ? `${zone} — ` : ''}Le ticket ${action.code || action.ref} (${action.agenceNom || 'agence non renseignée'}) attend votre intervention : ${action.titre}.${late}`;
    case ACTION_KINDS.PLANNING:
      return `${zone ? `${zone} — ` : ''}Maintenance planifiée le ${action.date ? formatDate(action.date) : '—'} à ${action.agenceNom || 'l’agence'} : merci de la réaliser ou de la replanifier.${late}`;
    case ACTION_KINDS.PREVENTIVE:
      return `${zone ? `${zone} — ` : ''}Maintenance préventive à faire sur le terminal ${action.reference || action.ref} (${action.agenceNom || 'agence non renseignée'}).`;
    default:
      return zone || '';
  }
};
