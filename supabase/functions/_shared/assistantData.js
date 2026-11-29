import { validateLookup } from './assistantAccess.js';
import { normalizeAssistantText } from './assistantKnowledge.js';
import { buildTerminalMonitoringGroups } from '../../../src/lib/maintenanceMonitoring.js';

async function readBounded(createQuery, maximum = 1000) {
  const rows = [];
  while (rows.length < maximum) {
    const { data, error } = await createQuery().range(rows.length, Math.min(rows.length + 249, maximum - 1));
    if (error) throw new Error('La source demandée est indisponible ou non autorisée.');
    if (!data?.length) return { rows, truncated: false };
    rows.push(...data);
  }
  return { rows, truncated: true };
}

const matches = (values, query) => {
  const haystack = normalizeAssistantText(values.join(' '));
  return normalizeAssistantText(query).split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
};

// ── Clôtures de caisse ──────────────────────────────────────────────────────
const CLOTURE_DAYS = 30;
const CLOTURE_STATES = ['a_recevoir', 'a_justifier', 'a_valider', 'conforme', 'en_attente_rapprochement', 'validee', 'refusee'];
const hasText = (value) => String(value ?? '').trim() !== '';
// État d'après les valeurs enregistrées (dernier rapprochement), sans l'état du système.
const clotureState = (row) => {
  if (row.decision === 'validee') return 'validee';
  if (row.decision === 'refusee') return 'refusee';
  if (row.statut !== 'recue') return 'a_recevoir';
  if (row.hors_tolerance === null || row.hors_tolerance === undefined) return 'en_attente_rapprochement';
  if (!row.hors_tolerance) return 'conforme';
  return hasText(row.justification) ? 'a_valider' : 'a_justifier';
};
const isoDay = (date) => date.toISOString().slice(0, 10);

async function lookupClotures(client, access, { query, status, limit }, consultedAt) {
  if (status && !CLOTURE_STATES.includes(status)) throw new Error(`Statut de clôture inconnu. Valeurs possibles : ${CLOTURE_STATES.join(', ')}.`);
  const scope = access.clotureScope;
  let agencyNames = null;
  if (scope.kind === 'codePDV') {
    const { data, error } = await client.from('agences').select('nom').eq('is_current', true).eq('codePDV', scope.value);
    if (error) throw new Error('La source demandée est indisponible ou non autorisée.');
    agencyNames = (data || []).map((row) => row.nom).filter(Boolean);
    if (!agencyNames.length) throw new Error('Aucune agence trouvée pour votre périmètre.');
  }
  const since = isoDay(new Date(Date.now() - (CLOTURE_DAYS - 1) * 86400000));
  // Le périmètre vient du profil authentifié, jamais des arguments du modèle.
  const snapshot = await readBounded(() => {
    let request = client.from('clotures_caisse')
      .select('id, code_prepose, guichetiere_nom, agence, secteur, region, date_caisse, statut, montant_declare, montant_recu, montant_du, ecart, hors_tolerance, justification, motif_ecart, decision')
      .gte('date_caisse', since).order('date_caisse', { ascending: false }).order('id');
    if (agencyNames) request = request.in('agence', agencyNames);
    else if (scope.kind === 'nom') request = request.eq('agence', scope.value);
    else if (scope.kind === 'secteur') request = request.eq('secteur', scope.value);
    else if (scope.kind === 'region') request = request.eq('region', scope.value);
    else if (scope.kind === 'code_prepose') request = request.eq('code_prepose', scope.value);
    return request;
  });
  const rows = snapshot.rows
    .map((row) => ({ ...row, etat: clotureState(row) }))
    .filter((row) => matches([row.guichetiere_nom, row.code_prepose, row.agence, row.secteur, row.region], query) && (!status || row.etat === status));
  return {
    entity: 'clotures_caisse', consultedAt, matchedInSnapshot: rows.length, truncated: snapshot.truncated,
    note: `Clôtures des ${CLOTURE_DAYS} derniers jours. Écart enregistré au dernier rapprochement : l'écran Clôtures de caisse le recalcule avec l'état du système. en_attente_rapprochement : caisse reçue, écart pas encore enregistré. Les guichetières qui n'ont rien déclaré n'apparaissent qu'à l'écran.`,
    rows: rows.slice(0, limit).map((row) => ({
      date: row.date_caisse, guichetiere: row.guichetiere_nom || row.code_prepose, codePrepose: row.code_prepose, agence: row.agence,
      etat: row.etat, montantDeclare: row.montant_declare, montantRecu: row.montant_recu, montantDu: row.montant_du, ecart: row.ecart,
      justifiee: hasText(row.justification), motif: row.motif_ecart || null,
    })),
    source: { title: 'Clôtures de caisse', path: access.menus.find((menu) => ['clotures-caisse', 'caisse', 'cloture-caisse', 'chiffres-daffaires'].includes(menu.key))?.path || null },
  };
}

export async function lookupAssistantData(client, access, rawInput) {
  const input = validateLookup(rawInput);
  const { entity, query, status, limit } = input;
  const enabled = { agences: access.canReadAgencies, terminaux: access.canReadTerminals, terminaux_mobi: access.canReadMobi, clotures_caisse: access.canReadClotures };
  if (!enabled[entity]) throw new Error('Votre profil ne permet pas de consulter cette source.');
  const entityScope = entity === 'clotures_caisse' ? access.clotureScope : access.scope;
  if (!entityScope || (entityScope.kind !== 'all' && !entityScope.value)) throw new Error('Aucun périmètre attribué à ce profil.');
  const consultedAt = new Date().toISOString();
  if (entity === 'clotures_caisse') return lookupClotures(client, access, input, consultedAt);
  if (entity === 'terminaux_mobi') {
    const snapshot = await readBounded(() => client.from('terminaux_mobi').select('id, reference, modele, statut').order('id'));
    const rows = snapshot.rows.filter((row) => matches([row.reference, row.modele], query) && (!status || normalizeAssistantText(row.statut) === normalizeAssistantText(status)));
    return { entity, consultedAt, rows: rows.slice(0, limit), matchedInSnapshot: rows.length, truncated: snapshot.truncated,
      source: { title: 'Référentiel Terminaux Mobi', path: access.menus.find((menu) => menu.key === 'terminaux-mobi')?.path || null } };
  }
  const agencies = await readBounded(() => {
    let request = client.from('agences').select('id, nom, codePDV, region, secteur, nbreTerminaux').eq('is_current', true).order('id');
    if (access.scope.kind !== 'all') request = request.eq(access.scope.kind, access.scope.value);
    return request;
  });
  if (entity === 'agences') {
    if (status) throw new Error("Le référentiel agence n'a pas de statut d'ouverture temps réel. Consulter les terminaux pour l'état opérationnel.");
    const rows = agencies.rows.filter((row) => matches([row.nom, row.codePDV, row.region, row.secteur], query));
    return { entity, consultedAt, rows: rows.slice(0, limit), matchedInSnapshot: rows.length, truncated: agencies.truncated,
      note: 'Fiches courantes. nbreTerminaux est un nombre déclaré, pas un nombre de terminaux opérationnels.',
      source: { title: 'Référentiel Agences', path: access.menus.find((menu) => ['agences', 'maintenance-terminaux', 'maintenance'].includes(menu.key))?.path || null } };
  }
  const byId = Object.fromEntries(agencies.rows.map((agency) => [String(agency.id), agency]));
  // Scope is established from the authenticated profile, never from model arguments.
  const terminals = { rows: [], truncated: agencies.truncated };
  for (let i = 0; i < agencies.rows.length; i += 100) {
    const batch = await readBounded(() => client.from('terminaux')
      .select('id, agence_id, reference, type_terminal, statut, imprimante_reference, lecteur_reference, ecran_reference, afficheur_reference, buc_reference, carrosserie_reference, alimentation_reference, bouton_marche_arret_reference, afficheur_terminal_reference, circuit_afficheur_client_reference, circuit_bac_uc_reference, carte_mere_bac_uc_reference, ssd_reference')
      .in('agence_id', agencies.rows.slice(i, i + 100).map((agency) => agency.id)).order('id'), 1000 - terminals.rows.length);
    terminals.rows.push(...batch.rows);
    terminals.truncated ||= batch.truncated;
    if (terminals.rows.length >= 1000) { terminals.truncated = true; break; }
  }
  const matched = terminals.rows.filter((row) => {
    const agency = byId[String(row.agence_id)] || {};
    return matches([row.reference, row.type_terminal, agency.nom, agency.codePDV, agency.region, agency.secteur], query)
      && (!status || normalizeAssistantText(row.statut) === normalizeAssistantText(status));
  });
  const selected = matched.slice(0, limit);
  let interventions = { rows: [], truncated: false };
  let maintenanceUnavailable = false;
  if (selected.length) {
    try {
      interventions = await readBounded(() => client.from('interventions_maintenance')
        .select('id, terminal_id, type_intervention, sous_ensemble, statut, date_intervention, date_fin')
        .in('terminal_id', selected.map((terminal) => terminal.id)).order('date_intervention', { ascending: false }).order('id'));
    } catch { maintenanceUnavailable = true; }
  }
  const groups = buildTerminalMonitoringGroups(selected, interventions.rows, byId);
  return {
    entity, consultedAt, matchedInSnapshot: matched.length, truncated: terminals.truncated,
    note: 'Terminaux rattachés aux agences courantes accessibles. Les terminaux sans agence ne sont pas inclus.',
    rows: groups.map((group) => ({
      reference: group.terminalReference, agence: group.agenceNom, region: group.regionNom,
      statut: group.terminalStatus, type: group.terminalType,
      suivi: maintenanceUnavailable || interventions.truncated ? 'Suivi indisponible ou incomplet' : group.followUp.label,
      detailSuivi: maintenanceUnavailable || interventions.truncated ? null : group.followUp.detail,
      derniereIntervention: maintenanceUnavailable || interventions.truncated ? null : group.latestIntervention?.date_intervention || null,
    })),
    source: { title: 'Terminaux et suivi maintenance', path: access.menus.find((menu) => ['maintenance-terminaux', 'maintenance'].includes(menu.key))?.path || null },
  };
}
