import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./_aliasLoader.mjs', import.meta.url);
const {
  A_VALIDER, RAPPEL_INTERVALLE_MINUTES, canRemind, fichePath, ficheParams, minutesBeforeReminder, pendingForPlanningItem,
  pendingPlanningIds, request20xx, requestMobi, reservedReplacements, technicienVisible, withPendingValidations,
} = await import('../../src/features/validationIntervention/validationInterventionModel.js');
const { interventionError } = await import('../../src/features/mobi/mobiMaintenanceModel.js');

const SIG = 'data:image/png;base64,AAA';
const NOW = new Date('2026-12-02T10:00:00').getTime();
const minutesAgo = (n) => new Date(NOW - n * 60000).toISOString();

test('relance : 30 minutes après la demande ou le dernier rappel, seulement en attente', () => {
  assert.equal(RAPPEL_INTERVALLE_MINUTES, 30);
  const row = { statut: 'en_attente', created_at: minutesAgo(10), dernier_rappel_le: null };
  assert.equal(canRemind(row, NOW), false);
  assert.equal(minutesBeforeReminder(row, NOW), 20);
  assert.equal(canRemind({ ...row, created_at: minutesAgo(31) }, NOW), true);
  assert.equal(canRemind({ ...row, created_at: minutesAgo(90), dernier_rappel_le: minutesAgo(5) }, NOW), false);
  assert.equal(canRemind({ ...row, statut: 'validee', created_at: minutesAgo(90) }, NOW), false);
  assert.equal(minutesBeforeReminder({ statut: 'refusee' }, NOW), 0);
});

test('liste du technicien : en attente, refus non vus, validées depuis moins de 7 jours', () => {
  const rows = [
    { id: 1, statut: 'en_attente', created_at: minutesAgo(5) },
    { id: 2, statut: 'refusee', created_at: minutesAgo(50), refus_vu_le: null },
    { id: 3, statut: 'refusee', created_at: minutesAgo(60), refus_vu_le: minutesAgo(1) },
    { id: 4, statut: 'validee', created_at: minutesAgo(70), traitee_le: minutesAgo(60) },
    { id: 5, statut: 'validee', created_at: minutesAgo(20000), traitee_le: minutesAgo(8 * 24 * 60) },
  ];
  assert.deepEqual(technicienVisible(rows, NOW).map((row) => row.id), [1, 2, 4]);
});

test('réservations : remplacements et plannings des demandes en attente', () => {
  const rows = [
    { statut: 'en_attente', cible: 'mobi', remplacements: ['MOB-2'], planning_id: 12 },
    { statut: 'en_attente', cible: '20xx', remplacements: ['imp-2'] },
    { statut: 'validee', cible: 'mobi', remplacements: ['MOB-3'], planning_id: 13 },
  ];
  assert.deepEqual([...reservedReplacements(rows, 'mobi')], ['mob-2']);
  assert.deepEqual([...reservedReplacements(rows)].sort(), ['imp-2', 'mob-2']);
  assert.deepEqual([...pendingPlanningIds(rows)], ['12']);
});

test('planning : intervention à valider (MOBI par planning, 20XX par technicien, jour, créneau, agence)', () => {
  const pending = [
    { id: 1, statut: 'en_attente', cible: 'mobi', planning_id: 12 },
    { id: 2, statut: 'en_attente', cible: '20xx', technicien_id: '7', agence_id: '10', date_intervention: '2026-12-02T09:30:00' },
  ];
  const mobi = { cible: 'mobi', etat: 'en_retard', editable: false, raw: { id: 12 } };
  const t20xx = { cible: '20xx', etat: 'aujourdhui', editable: false, raw: { technicien_id: 7, agence_id: 10, date_planification: '2026-12-02', creneau: 'matin' } };
  assert.equal(pendingForPlanningItem(mobi, pending)?.id, 1);
  assert.equal(pendingForPlanningItem(t20xx, pending)?.id, 2);
  assert.equal(pendingForPlanningItem({ ...t20xx, raw: { ...t20xx.raw, creneau: 'apres_midi' } }, pending), null);
  assert.equal(pendingForPlanningItem({ ...t20xx, raw: { ...t20xx.raw, agence_id: 11 } }, pending), null);
  assert.equal(pendingForPlanningItem({ ...mobi, etat: 'realisee' }, pending), null);

  const [a, b, c] = withPendingValidations([mobi, t20xx, { cible: 'mobi', etat: 'a_venir', raw: { id: 99 } }], pending, { canValidate: true });
  assert.deepEqual([a.etat, a.validationId, a.editable], [A_VALIDER, 1, true]);
  assert.deepEqual([b.etat, b.validationId], [A_VALIDER, 2]);
  assert.equal(c.etat, 'a_venir');
  assert.equal(withPendingValidations([mobi], pending)[0].editable, false, 'technicien : lecture seule');
});

test('demande 20XX : destinataire chef d’agence, remplacements réservés, contenu à enregistrer', () => {
  const request = request20xx({
    agence: { id: 10, nom: 'Gombe', codePDV: '001', region: 'Nord' },
    terminal: { id: 1, reference: 'T-1', type_terminal: '20XX' },
    technicien: { id: 7, prenom: 'Ali', nom: 'Traoré' },
    chef: { id: 3, prenom: 'Moussa', nom: 'Diop', matricule: 'C-3' },
    row: { terminal_id: '1', type_intervention: 'curative' },
    items: [{ sousEnsemble: 'IMP-1', typeLabel: 'Curative', codeLabel: 'P1 - Bourrage' }],
    replacements: [{ type: 'imprimante', sous_ensemble: 'IMP-1', remplacement: 'IMP-2' }],
    signatureTechnicien: SIG,
  });
  assert.equal(request.cible, '20xx');
  assert.equal(request.destinataire_role, 'chef_agence');
  assert.equal(request.destinataire_nom, 'Moussa Diop');
  assert.equal(request.technicien_nom, 'Ali Traoré');
  assert.equal(request.resume, 'Curative · IMP-1 · P1 - Bourrage');
  assert.deepEqual(request.remplacements, ['IMP-2']);
  assert.deepEqual(request.payload, { agence_id: '10', type_terminal: '20XX', intervention: { terminal_id: '1', type_intervention: 'curative' }, remplacements: [{ type: 'imprimante', sous_ensemble: 'IMP-1', remplacement: 'IMP-2' }] });
});

test('demande MOBI : sans signature de l’agence, signataire choisi par le technicien', () => {
  const point = { pointVenteUid: 'pv-1', codePointVente: 'PV-001', agenceNom: 'Gombe', terminalReference: 'MOB-1', region: 'Nord' };
  const request = requestMobi({
    point,
    planningId: 12,
    codeLabel: 'MP-02 · Batterie',
    payload: { type: 'curative', point_vente_uid: 'pv-1', code_panne: 'MP-02', remplacer: true, nouveau_terminal_reference: 'MOB-2', technicien_id: '7', technicien_nom: 'Ali', signature: null, signature_technicien: SIG },
    destinataire: { role: 'guichetiere', nom: 'Fanta Keita', id: 4, matricule: 'G-1' },
  });
  assert.equal(request.signature_technicien, SIG);
  assert.equal('signature' in request.payload, false);
  assert.equal('signature_technicien' in request.payload, false);
  assert.deepEqual([request.destinataire_role, request.destinataire_id, request.destinataire_matricule], ['guichetiere', '4', 'G-1']);
  assert.deepEqual(request.remplacements, ['MOB-2']);
  assert.equal(request.planning_id, 12);
  assert.equal(request.resume, 'Curative · MP-02 · Batterie · MOB-1 → MOB-2');
});

test('fiche : 20XX depuis la fiche préparée, MOBI depuis la demande ; signataire', () => {
  const t20xx = ficheParams({ cible: '20xx', fiche: { typeLabel: 'Curative', agenceNom: 'Gombe' }, signature_technicien: SIG, destinataire_role: 'chef_agence', destinataire_nom: 'Moussa Diop' }, { signature: 'data:image/png;base64,CCC', signataireNom: 'M. Diop', validationDate: 'mercredi' });
  assert.deepEqual([t20xx.typeLabel, t20xx.techSig, t20xx.chefSig, t20xx.chefAgenceName, t20xx.validationState], ['Curative', SIG, 'data:image/png;base64,CCC', 'M. Diop', 'Validation complete']);
  const mobi = ficheParams({ cible: 'mobi', id: 5, code_point_vente: 'PV-001', terminal_reference: 'MOB-1', agence_nom: 'Gombe', technicien_nom: 'Ali', destinataire_role: 'guichetiere', traitee_par_nom: 'Fanta Keita',
    payload: { type: 'curative', code_panne: 'MP-02', remplacer: true, nouveau_terminal_reference: 'MOB-2', commentaire: '' }, fiche: {} }, { validationDate: 'x' });
  assert.equal(mobi.signataireRole, 'guichetiere');
  assert.equal(mobi.chefAgenceName, 'Fanta Keita');
  assert.equal(mobi.remplacementValue, 'MOB-1 → MOB-2');
  assert.equal(mobi.interventions.length, 1);
  assert.equal(fichePath({ id: 5, cible: 'mobi' }), 'validations_mobi/validation_intervention_5.html');
  assert.equal(fichePath({ id: 6, cible: '20xx' }), 'validations_maintenance/validation_intervention_6.html');
});

test('MOBI : la signature de l’agence n’est pas demandée en validation à distance', () => {
  const draft = { point: { terminalReference: 'MOB-1' }, type: 'preventive', signataireRole: 'chef_agence', signataireNom: 'Moussa', signatureTechnicien: SIG, signature: null };
  assert.match(interventionError(draft), /Faites signer/);
  assert.equal(interventionError(draft, { remote: true }), null);
  assert.match(interventionError({ ...draft, signatureTechnicien: null }, { remote: true }), /technicien/);
});
