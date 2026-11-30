// Campagnes d'interventions : règles pures (périodes, périmètre, échéances, couverture des zones,
// proposition de planning, avancement). Les mêmes contrôles sont refaits par la base
// (campagne_lancer, campagne_planifier).

export const CAMPAGNE_TABLES = { CAMPAGNES: 'campagnes', ECHEANCES: 'campagne_echeances' };

export const CIBLES = { T20XX: '20xx', MOBI: 'mobi' };
export const CIBLE_LABELS = { '20xx': 'Terminaux 20XX', mobi: 'Terminaux MOBI' };

export const PERIODICITES = ['semaine', 'mois', 'trimestre', 'semestre', 'annee'];
export const PERIODICITE_LABELS = { semaine: 'Par semaine', mois: 'Par mois', trimestre: 'Par trimestre', semestre: 'Par semestre', annee: 'Par année' };

export const MODES = { EXPLOITATION: 'exploitation', TECHNICIEN: 'technicien' };
export const MODE_LABELS = { exploitation: "Planifié par l'Exploitation", technicien: 'Planifié par les techniciens des zones' };

export const CAMPAGNE_STATUTS = { BROUILLON: 'brouillon', LANCEE: 'lancee', CLOTUREE: 'cloturee', ANNULEE: 'annulee' };
export const CAMPAGNE_STATUT_META = {
  brouillon: { label: 'Brouillon', tone: 'neutral' },
  lancee: { label: 'En cours', tone: 'info' },
  cloturee: { label: 'Clôturée', tone: 'success' },
  annulee: { label: 'Annulée', tone: 'neutral' },
};

/** État d'une intervention de campagne (échéance). */
export const ECHEANCE_ETATS = {
  A_PLANIFIER: 'a_planifier', NON_PLANIFIEE: 'non_planifiee', PLANIFIEE: 'planifiee', EN_RETARD: 'en_retard', REALISEE: 'realisee', ANNULEE: 'annulee',
};
export const ECHEANCE_ETAT_META = {
  a_planifier: { label: 'À planifier', tone: 'warning' },
  non_planifiee: { label: 'Non planifiée (période passée)', tone: 'danger' },
  planifiee: { label: 'Planifiée', tone: 'info' },
  en_retard: { label: 'En retard', tone: 'danger' },
  realisee: { label: 'Réalisée', tone: 'success' },
  annulee: { label: 'Annulée', tone: 'neutral' },
};

const CRENEAUX = ['matin', 'apres_midi'];

// ── Dates (locales, AAAA-MM-JJ) ──────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, '0');
const toKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const fromKey = (key) => {
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const todayKey = () => toKey(new Date());
const addDays = (key, days) => {
  const date = fromKey(key);
  date.setDate(date.getDate() + days);
  return toKey(date);
};
const isWorkday = (key) => {
  const day = fromKey(key).getDay();
  return day !== 0 && day !== 6; // lundi → vendredi
};
const text = (value) => String(value ?? '').trim();
const norm = (value) => text(value).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Durée moyenne d'une période, en jours. */
const PERIOD_DAYS = { semaine: 7, mois: 365.25 / 12, trimestre: 365.25 / 4, semestre: 365.25 / 2, annee: 365.25 };
const dayNumber = (key) => {
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
};

/**
 * Périodes de la campagne : sa durée est découpée en périodes égales, autant que la périodicité en
 * contient (arrondi, au moins une). Exemple : du 30/11 au 30/12, « par mois » → une seule période
 * de 31 jours ; sur trois mois → trois périodes d'environ un mois.
 */
export function campaignPeriods(debut, fin, periodicite) {
  if (!debut || !fin || debut > fin || !PERIODICITES.includes(periodicite)) return [];
  const total = dayNumber(fin) - dayNumber(debut) + 1;
  const count = Math.min(total, Math.max(1, Math.round(total / PERIOD_DAYS[periodicite])));
  return Array.from({ length: count }, (_, i) => ({
    debut: addDays(debut, Math.round((i * total) / count)),
    fin: addDays(debut, Math.round(((i + 1) * total) / count) - 1),
  }));
}

// ── Périmètre ────────────────────────────────────────────────────────────────
const byName = (a, b) => text(a.nom).localeCompare(text(b.nom), 'fr');

/**
 * Identifiant d'une agence dans le périmètre : son code PDV, sinon son nom (une agence sans code
 * restait introuvable et toutes celles sans code se confondaient).
 */
export const agenceKey = (agence) => text(agence?.codePDV) || `nom:${norm(agence?.nom)}`;
export const normalizeAgenceKeys = (keys = []) => [...new Set((keys || []).map(text).filter(Boolean))];

/** Choix d'agences du périmètre : une ligne par identifiant (les homonymes de code sont regroupés), triées par nom, avec région et secteur. */
export function perimeterOptions(agences = []) {
  const byKey = new Map();
  for (const agence of [...(agences || [])].sort(byName)) {
    const key = agenceKey(agence);
    if (!byKey.has(key)) byKey.set(key, { value: key, noms: [], code: text(agence.codePDV), region: text(agence.region), secteur: text(agence.secteur) });
    const entry = byKey.get(key);
    if (!entry.noms.includes(text(agence.nom))) entry.noms.push(text(agence.nom));
  }
  return [...byKey.values()].map(({ value, noms, code, region, secteur }) => ({
    value, label: code ? `${noms.join(' / ')} · ${code}` : noms.join(' / '), nom: noms.join(' / '), code, region, secteur,
  }));
}

/** Agences des régions et secteurs donnés. */
export const agencesOfZones = (agences = [], { regions = [], secteurs = [] } = {}) => {
  const r = new Set(regions.map(norm));
  const s = new Set(secteurs.map(norm));
  return (agences || []).filter((agence) => r.has(norm(agence.region)) || s.has(norm(agence.secteur)));
};

/**
 * Agences du périmètre : la liste « agences » (codes PDV) est le périmètre ; régions et secteurs
 * servent à la remplir. Ancien brouillon sans liste : agences des régions et secteurs choisis.
 */
export function perimeterAgencies(agences = [], perimetre = {}) {
  const codes = normalizeAgenceKeys(perimetre.agences);
  if (codes.length) {
    const wanted = new Set(codes);
    return (agences || []).filter((agence) => wanted.has(agenceKey(agence))).sort(byName);
  }
  return agencesOfZones(agences, perimetre).sort(byName);
}

/**
 * Nouveau périmètre quand on change les régions ou les secteurs : les agences des régions ou
 * secteurs ajoutés entrent dans la liste, celles des régions ou secteurs retirés en sortent (sauf
 * si elles restent couvertes par une autre région ou un autre secteur choisi).
 */
export function updatePerimeter(agences = [], perimetre = {}, patch = {}) {
  const before = { regions: perimetre.regions || [], secteurs: perimetre.secteurs || [] };
  const after = { regions: patch.regions ?? before.regions, secteurs: patch.secteurs ?? before.secteurs };
  const added = agencesOfZones(agences, {
    regions: after.regions.filter((value) => !before.regions.includes(value)),
    secteurs: after.secteurs.filter((value) => !before.secteurs.includes(value)),
  });
  const stillCovered = new Set(agencesOfZones(agences, after).map(agenceKey));
  const removed = new Set(agencesOfZones(agences, {
    regions: before.regions.filter((value) => !after.regions.includes(value)),
    secteurs: before.secteurs.filter((value) => !after.secteurs.includes(value)),
  }).map(agenceKey).filter((code) => !stillCovered.has(code)));
  const current = normalizeAgenceKeys(perimetre.agences).filter((code) => !removed.has(code));
  const codes = [...new Set([...current, ...added.map(agenceKey)])];
  return { ...perimetre, ...after, agences: codes };
}

/** Points de vente Mobi actifs d'une agence (par code PDV, sinon par nom). */
const pointsOfAgence = (points, agence) => (points || []).filter((point) => (point.agenceCodePDV && text(point.agenceCodePDV) === text(agence.codePDV))
  || (!point.agenceCodePDV && norm(point.agenceNom) === norm(agence.nom)));

/**
 * Couverture par les zones : chaque élément à traiter (agence pour les 20XX, point de vente pour
 * les MOBI) et son technicien responsable. zoneOf(element, kind) → { zone_id, zone_nom, technicien_id, technicien_nom } | null
 */
export function campaignCoverage({ cibles = [], agences = [], points = [], zoneOf }) {
  const rows = [];
  for (const agence of agences) {
    if (cibles.includes(CIBLES.T20XX)) rows.push({ cible: CIBLES.T20XX, agence, point: null, ...resolveZone(zoneOf, agence, CIBLES.T20XX) });
    if (cibles.includes(CIBLES.MOBI)) {
      for (const point of pointsOfAgence(points, agence)) rows.push({ cible: CIBLES.MOBI, agence, point, ...resolveZone(zoneOf, point, CIBLES.MOBI) });
    }
  }
  return {
    rows,
    covered: rows.filter((row) => row.technicien_id),
    uncovered: rows.filter((row) => !row.technicien_id),
    agencesSansZone: [...new Set(rows.filter((row) => !row.zone_id).map((row) => row.agence.nom))],
  };
}
const resolveZone = (zoneOf, element, kind) => {
  const zone = zoneOf ? zoneOf(element, kind) : null;
  return { zone_id: zone?.zone_id || null, zone_nom: zone?.zone_nom || null, technicien_id: zone?.technicien_id ? String(zone.technicien_id) : null, technicien_nom: zone?.technicien_nom || null };
};

/** Erreur d'une campagne avant enregistrement (null si complète). */
export function campagneError(draft) {
  if (!text(draft?.nom)) return 'Donnez un nom à la campagne.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text(draft.date_debut)) || !/^\d{4}-\d{2}-\d{2}$/.test(text(draft.date_fin))) return 'Indiquez la période.';
  if (draft.date_fin < draft.date_debut) return 'La fin doit suivre le début.';
  if (!(draft.cibles || []).length) return 'Choisissez les terminaux concernés (20XX, MOBI).';
  if (!PERIODICITES.includes(draft.periodicite)) return 'Choisissez la périodicité.';
  const n = Number(draft.nb_interventions);
  if (!Number.isInteger(n) || n < 1 || n > 31) return "Le nombre d'interventions doit être entre 1 et 31.";
  if (!Object.values(MODES).includes(draft.mode_planification)) return 'Choisissez qui planifie.';
  const p = draft.perimetre || {};
  if (!(p.agences || []).length) return 'Choisissez le périmètre : régions, secteurs ou agences.';
  return null;
}

/**
 * Échéances à créer au lancement : par période, rang (1..N) et élément (agence 20XX, point de
 * vente MOBI), avec le technicien responsable de la zone.
 */
export function buildEcheances({ campagne, coverage, today = todayKey() }) {
  const periods = campaignPeriods(campagne.date_debut, campagne.date_fin, campagne.periodicite)
    .filter((period) => period.fin >= today); // pas d'intervention due dans une période déjà terminée
  const n = Number(campagne.nb_interventions) || 1;
  const rows = [];
  for (const period of periods) {
    for (let rang = 1; rang <= n; rang += 1) {
      for (const row of coverage.rows) {
        rows.push({
          cible: row.cible,
          agence_code: agenceKey(row.agence),
          agence_id: row.agence.id != null ? String(row.agence.id) : null,
          agence_nom: row.agence.nom || null,
          region: row.agence.region || null,
          secteur: row.agence.secteur || null,
          point_vente_uid: row.point?.pointVenteUid || null,
          code_point_vente: row.point?.codePointVente || null,
          periode_debut: period.debut,
          periode_fin: period.fin,
          rang,
          zone_id: row.zone_id,
          zone_nom: row.zone_nom,
          technicien_id: row.technicien_id,
          technicien_nom: row.technicien_nom,
        });
      }
    }
  }
  return rows;
}

// ── Proposition de planning ──────────────────────────────────────────────────
/**
 * Répartit les échéances à planifier : **une intervention par jour et par technicien** autant que
 * possible, sur des jours ouvrés (lundi → vendredi) étalés régulièrement sur toute la période (à
 * partir de demain, ou d'aujourd'hui si la période se termine aujourd'hui). Les jours où le
 * technicien a déjà une intervention sont évités, ainsi qu'un jour où l'agence (20XX) ou le point
 * de vente (MOBI) est déjà planifié.
 * Période trop courte (plus d'interventions que de jours libres) : les interventions en trop
 * débordent après la période, jusqu'à la fin de la campagne (campagneFin), toujours une par jour et
 * régulièrement réparties (ligne « hors_periode »). Sans place restante, l'intervention va sur le
 * jour le moins chargé du technicien, au créneau le moins chargé, et est signalée (surcharge).
 * @returns {{ lignes: Array<{echeance_id, date, creneau, technicien_id, technicien_nom, surcharge?, hors_periode?}>, nonPlacees: Array }}
 */
export function proposePlanning(echeances = [], { existing20xx = [], existingMobi = [], today = todayKey(), technicienParDefaut = null, campagneFin = null } = {}) {
  const techLoad = new Map(); // technicien|jour → { matin, apres_midi }
  const loadOf = (technicienId, day) => {
    const key = `${technicienId}|${day}`;
    if (!techLoad.has(key)) techLoad.set(key, { matin: 0, apres_midi: 0 });
    return techLoad.get(key);
  };
  const totalOf = (technicienId, day) => { const load = loadOf(technicienId, day); return load.matin + load.apres_midi; };
  const agenceDays = new Set(); // agence|jour (20XX)
  const pointDays = new Set(); // point de vente|jour (MOBI)
  const slotOf = (creneau) => (creneau === 'apres_midi' ? 'apres_midi' : 'matin');
  existing20xx.filter((row) => row.statut !== 'annulee').forEach((row) => {
    const day = text(row.date_planification).slice(0, 10);
    loadOf(row.technicien_id, day)[slotOf(row.creneau)] += 1;
    agenceDays.add(`${row.agence_id}|${day}`);
  });
  existingMobi.filter((row) => row.statut === 'planifiee').forEach((row) => {
    const day = text(row.date_prevue).slice(0, 10);
    loadOf(row.technicien_id, day)[slotOf(row.creneau)] += 1;
    pointDays.add(`${row.point_vente_uid}|${day}`);
  });

  const lignes = [];
  const nonPlacees = [];
  // Groupes : un technicien sur une période.
  const groups = new Map();
  for (const e of echeances) {
    const technicien = e.technicien_id ? { id: String(e.technicien_id), nom: e.technicien_nom } : technicienParDefaut;
    if (!technicien?.id) { nonPlacees.push({ echeance: e, raison: 'Aucun technicien (zone non couverte).' }); continue; }
    const key = `${technicien.id}|${e.periode_debut}|${e.periode_fin}`;
    if (!groups.has(key)) groups.set(key, { technicien, debut: e.periode_debut, fin: e.periode_fin, items: [] });
    groups.get(key).items.push(e);
  }

  const tomorrow = addDays(today, 1);
  const ordered = [...groups.values()].sort((a, b) => a.debut.localeCompare(b.debut) || a.technicien.id.localeCompare(b.technicien.id));
  for (const group of ordered) {
    const tech = group.technicien.id;
    const earliest = group.fin >= tomorrow ? tomorrow : today;
    const start = group.debut > earliest ? group.debut : earliest;
    const allDays = [];
    for (let day = start; day <= group.fin; day = addDays(day, 1)) allDays.push(day);
    // Jours ouvrés ; une période faite seulement de week-end garde ses jours.
    const days = allDays.filter(isWorkday).length ? allDays.filter(isWorkday) : allDays;
    // Suite de la campagne après la période (débordement d'une période trop courte).
    const extension = [];
    if (campagneFin && campagneFin > group.fin) {
      const from = addDays(group.fin, 1) > earliest ? addDays(group.fin, 1) : earliest;
      for (let day = from; day <= campagneFin; day = addDays(day, 1)) if (isWorkday(day)) extension.push(day);
    }
    // 1re intervention de chaque élément, puis la 2e… ; par agence, puis point de vente.
    const items = [...group.items].sort((a, b) => a.rang - b.rang || text(a.agence_nom).localeCompare(text(b.agence_nom), 'fr')
      || (a.cible === b.cible ? 0 : a.cible === CIBLES.T20XX ? -1 : 1)
      || text(a.code_point_vente).localeCompare(text(b.code_point_vente), 'fr', { numeric: true }));
    const elementFree = (e, day) => (e.cible === CIBLES.T20XX ? !agenceDays.has(`${e.agence_id}|${day}`) : !pointDays.has(`${e.point_vente_uid}|${day}`));
    const assign = (e, day, surcharge) => {
      const load = loadOf(tech, day);
      const creneau = load.matin <= load.apres_midi ? 'matin' : 'apres_midi';
      load[creneau] += 1;
      if (e.cible === CIBLES.T20XX) agenceDays.add(`${e.agence_id}|${day}`);
      else pointDays.add(`${e.point_vente_uid}|${day}`);
      lignes.push({
        echeance_id: e.id, date: day, creneau, technicien_id: tech, technicien_nom: group.technicien.nom || null,
        ...(surcharge ? { surcharge: true } : {}), ...(day > e.periode_fin ? { hors_periode: true } : {}),
      });
    };
    // Une par jour libre du technicien, régulièrement espacées sur le lot de jours ; renvoie le reste.
    const spreadOver = (subset, pool) => {
      const leftover = [];
      subset.forEach((e, index) => {
        if (!pool.length) { leftover.push(e); return; }
        const target = Math.min(pool.length - 1, Math.floor(((index + 0.5) * pool.length) / subset.length));
        const fits = (i) => i >= 0 && i < pool.length && totalOf(tech, pool[i]) === 0 && elementFree(e, pool[i]);
        let day = null;
        for (let gap = 0; gap < pool.length && !day; gap += 1) {
          if (fits(target + gap)) day = pool[target + gap];
          else if (fits(target - gap)) day = pool[target - gap];
        }
        if (day) assign(e, day, false);
        else leftover.push(e);
      });
      return leftover;
    };
    const freeIn = (pool) => pool.filter((day) => totalOf(tech, day) === 0);

    // 1) Dans la période : autant d'interventions que de jours libres.
    const periodFree = freeIn(days);
    let rest = [...spreadOver(items.slice(0, periodFree.length), periodFree), ...items.slice(periodFree.length)];
    // 2) Le reste déborde sur la suite de la campagne.
    if (rest.length) rest = spreadOver(rest, freeIn(extension));
    // 3) Plus de jour libre : jour le moins chargé (le plus proche de sa place régulière), signalé.
    const pool = [...days, ...extension];
    rest.forEach((e, index) => {
      if (!pool.length) { nonPlacees.push({ echeance: e, raison: 'Plus de jour disponible dans la période.' }); return; }
      const candidates = pool.filter((candidate) => elementFree(e, candidate));
      if (!candidates.length) {
        nonPlacees.push({ echeance: e, raison: e.cible === CIBLES.T20XX ? 'Agence déjà planifiée chaque jour de la période.' : 'Point de vente déjà planifié chaque jour de la période.' });
        return;
      }
      const targetDay = pool[Math.min(pool.length - 1, Math.floor(((index + 0.5) * pool.length) / rest.length))];
      const distance = (candidate) => Math.abs(fromKey(candidate) - fromKey(targetDay));
      const day = candidates.reduce((best, candidate) => {
        const diff = totalOf(tech, candidate) - totalOf(tech, best);
        return diff < 0 || (diff === 0 && distance(candidate) < distance(best)) ? candidate : best;
      });
      assign(e, day, totalOf(tech, day) > 0);
    });
  }
  lignes.sort((a, b) => a.date.localeCompare(b.date) || String(a.technicien_id).localeCompare(String(b.technicien_id)) || (a.creneau === b.creneau ? 0 : a.creneau === 'matin' ? -1 : 1));
  return { lignes, nonPlacees };
}

/** Erreur d'une ligne de planning (date dans la période, pas passée, technicien choisi). */
export function ligneError(ligne, echeance, today = todayKey(), campagneFin = null) {
  if (!echeance) return 'Intervention inconnue.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text(ligne?.date))) return 'Date manquante.';
  if (ligne.date < echeance.periode_debut) return 'Date hors de la période.';
  // Après la période : permis jusqu'à la fin de la campagne (période trop courte).
  if (ligne.date > echeance.periode_fin && !(campagneFin && ligne.date <= campagneFin)) return campagneFin ? 'Date après la fin de la campagne.' : 'Date hors de la période.';
  if (ligne.date < today) return 'Date passée.';
  if (!CRENEAUX.includes(ligne.creneau)) return 'Créneau invalide.';
  if (!text(ligne.technicien_id)) return 'Technicien manquant.';
  return null;
}

// ── Avancement ───────────────────────────────────────────────────────────────
/**
 * État de chaque échéance d'après le planning lié.
 * @param planning20xx Map planning_maintenance.id → statut d'exécution ('effectuee', 'non_effectuee', 'planifiee', 'annulee')
 * @param planningMobi Map mobi_planning.id → ligne (statut, date_prevue)
 */
export function echeanceEtat(e, { planning20xx = new Map(), planningMobi = new Map(), today = todayKey() } = {}) {
  if (e.statut === 'annulee') return ECHEANCE_ETATS.ANNULEE;
  if (e.statut === 'a_planifier') return e.periode_fin < today ? ECHEANCE_ETATS.NON_PLANIFIEE : ECHEANCE_ETATS.A_PLANIFIER;
  if (e.cible === CIBLES.T20XX) {
    const status = planning20xx.get(String(e.planning_ref));
    if (status === 'effectuee') return ECHEANCE_ETATS.REALISEE;
    if (status === 'annulee') return ECHEANCE_ETATS.ANNULEE;
    if (status === 'non_effectuee') return ECHEANCE_ETATS.EN_RETARD;
    return ECHEANCE_ETATS.PLANIFIEE;
  }
  const row = planningMobi.get(String(e.planning_ref));
  if (row?.statut === 'realisee') return ECHEANCE_ETATS.REALISEE;
  if (row?.statut === 'annulee') return ECHEANCE_ETATS.ANNULEE;
  if (row && text(row.date_prevue).slice(0, 10) < today) return ECHEANCE_ETATS.EN_RETARD;
  return ECHEANCE_ETATS.PLANIFIEE;
}

const emptyCounts = () => ({ total: 0, a_planifier: 0, non_planifiee: 0, planifiee: 0, en_retard: 0, realisee: 0, annulee: 0 });

/** Compteurs globaux, par technicien et par agence ; taux de planification et de réalisation. */
export function campaignProgress(echeances = [], context = {}) {
  const total = emptyCounts();
  const byTechnicien = new Map();
  const byAgence = new Map();
  const add = (map, key, label, etat) => {
    if (!map.has(key)) map.set(key, { key, label, ...emptyCounts() });
    const entry = map.get(key);
    entry.total += 1;
    entry[etat] += 1;
  };
  const etats = new Map();
  for (const e of echeances) {
    const etat = echeanceEtat(e, context);
    etats.set(e.id, etat);
    total.total += 1;
    total[etat] += 1;
    add(byTechnicien, String(e.technicien_id || ''), e.technicien_nom || 'Sans technicien', etat);
    add(byAgence, text(e.agence_code), e.agence_nom || text(e.agence_code), etat);
  }
  const utiles = total.total - total.annulee;
  const rate = (value) => (utiles ? Math.round((value * 100) / utiles) : 0);
  return {
    total,
    etats,
    tauxPlanification: rate(total.planifiee + total.en_retard + total.realisee),
    tauxRealisation: rate(total.realisee),
    byTechnicien: [...byTechnicien.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr')),
    byAgence: [...byAgence.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr')),
  };
}

/**
 * État de suivi d'une campagne, d'après son avancement (campaignProgress) :
 * à lancer, en retard (date ou période passée sans intervention), à planifier, dans les temps,
 * réalisée, clôturée (complète ou non), annulée.
 */
export function campaignHealth(campagne, progress) {
  const total = progress?.total || emptyCounts();
  const utiles = total.total - total.annulee;
  switch (campagne?.statut) {
    case CAMPAGNE_STATUTS.BROUILLON: return { key: 'a_lancer', label: 'À lancer', tone: 'neutral' };
    case CAMPAGNE_STATUTS.ANNULEE: return { key: 'annulee', label: 'Annulée', tone: 'neutral' };
    case CAMPAGNE_STATUTS.CLOTUREE:
      return utiles && total.realisee < utiles
        ? { key: 'cloturee_incomplete', label: 'Clôturée incomplète', tone: 'warning' }
        : { key: 'cloturee', label: 'Clôturée', tone: 'success' };
    default:
      if (total.en_retard + total.non_planifiee > 0) return { key: 'en_retard', label: 'En retard', tone: 'danger' };
      if (total.a_planifier > 0) return { key: 'a_planifier', label: 'À planifier', tone: 'warning' };
      if (utiles && total.realisee === utiles) return { key: 'realisee', label: 'Réalisée', tone: 'success' };
      return { key: 'dans_les_temps', label: 'Dans les temps', tone: 'info' };
  }
}

/**
 * Message de rappel proposé au technicien d'une intervention de campagne, selon son état :
 * à planifier, non planifiée (période passée), planifiée, en retard.
 * @param formatDay (clé de jour) => date affichée ; creneauLabel (créneau) => libellé
 */
export function campaignReminderMessage({ campagne, echeance, etat, prevue = null, formatDay = (day) => day, creneauLabel = (value) => value }) {
  const qui = echeance?.technicien_nom ? `Bonjour ${echeance.technicien_nom},` : 'Bonjour,';
  const quoi = `l'intervention ${echeance?.cible === CIBLES.MOBI ? 'MOBI' : '20XX'} ${echeance?.code_point_vente || echeance?.agence_nom || ''}`.trim();
  const ou = echeance?.code_point_vente && echeance?.agence_nom ? ` (${echeance.agence_nom})` : '';
  const de = `de la campagne « ${campagne?.nom || ''} »`;
  const periode = `du ${formatDay(echeance?.periode_debut)} au ${formatDay(echeance?.periode_fin)}`;
  const quand = prevue?.date ? `le ${formatDay(prevue.date)}${prevue.creneau ? ` (${String(creneauLabel(prevue.creneau)).toLowerCase()})` : ''}` : '';
  switch (etat) {
    case ECHEANCE_ETATS.EN_RETARD:
      return `${qui} ${quoi}${ou} ${de} était prévue ${quand} et n'a pas encore été réalisée. Merci de la réaliser au plus vite ou de nous signaler le problème.`;
    case ECHEANCE_ETATS.PLANIFIEE:
      return `${qui} ${quoi}${ou} ${de} est prévue ${quand}. Merci de bien la réaliser à cette date.`;
    case ECHEANCE_ETATS.NON_PLANIFIEE:
      return `${qui} ${quoi}${ou} ${de} devait être réalisée ${periode} et n'a pas été planifiée. Merci de la planifier au plus vite.`;
    default:
      return `${qui} ${quoi}${ou} ${de} est à planifier ${periode}. Merci de la planifier.`;
  }
}

