import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CODE_TYPES, INTERVENTION_TYPES, REPARATION_RESULTATS, SIGNATAIRES,
  activeCodes, activePoints, codeError, defectiveStock, etatTechnique, interventionError, interventionPayload, interventionStepError, pointMatches, reparationError,
} from '../../src/features/mobi/mobiMaintenanceModel.js';

const point = { pointVenteUid: 'pv-1', codePointVente: 'PV-001', agenceNom: 'Gombe', terminalReference: 'MOB-1', guichetiereNom: 'Fanta Keita', statut: 'Actif', dateDebutValidite: '2026-02-01' };
const draft = (extra = {}) => ({
  point, type: INTERVENTION_TYPES.CURATIVE, codePanne: 'MP-02', remplacer: true, nouveauTerminal: 'MOB-2',
  signataireRole: SIGNATAIRES.GUICHETIERE, signataireNom: 'Fanta Keita', signature: 'data:image/png;base64,AAA', signatureTechnicien: 'data:image/png;base64,TTT', ...extra,
});

test('intervention : contrôles avant envoi', () => {
  const options = { availableReferences: ['MOB-2'] };
  assert.equal(interventionError(draft(), options), null);
  assert.match(interventionError(draft({ point: null }), options), /point de vente/);
  assert.match(interventionError(draft({ codePanne: '' }), options), /code de panne/);
  assert.equal(interventionError(draft({ type: INTERVENTION_TYPES.PREVENTIVE, codePanne: '', remplacer: false }), options), null);
  assert.match(interventionError(draft({ nouveauTerminal: '' }), options), /terminal de remplacement/);
  assert.match(interventionError(draft({ nouveauTerminal: 'mob-1' }), options), /autre terminal/);
  assert.match(interventionError(draft({ nouveauTerminal: 'MOB-9' }), options), /plus disponible/);
  assert.match(interventionError(draft({ signataireRole: 'directeur' }), options), /qui signe/);
  assert.match(interventionError(draft({ signataireNom: ' ' }), options), /nom du signataire/);
  assert.match(interventionError(draft({ signature: null }), options), /signer/);
  assert.match(interventionError(draft({ signatureTechnicien: null }), options), /technicien/);
});

test('intervention : étapes de la fiche (comme la 20XX)', () => {
  const options = { availableReferences: ['MOB-2'] };
  // Étape 1 : seulement le point de vente et le type.
  assert.match(interventionStepError(draft({ point: null }), 1, options), /point de vente/);
  assert.equal(interventionStepError(draft({ codePanne: '', signature: null }), 1, options), null);
  // Étape 2 : panne et remplacement, pas encore les signatures.
  assert.match(interventionStepError(draft({ codePanne: '' }), 2, options), /code de panne/);
  assert.equal(interventionStepError(draft({ signature: null, signatureTechnicien: null }), 2, options), null);
  // Étape 3 : tout, signatures comprises (celle de l'agence attend la validation à distance).
  assert.match(interventionStepError(draft({ signatureTechnicien: null }), 3, options), /technicien/);
  assert.equal(interventionStepError(draft({ signature: null }), 3, { ...options, remote: true }), null);
});

test('intervention : corps envoyé à la base', () => {
  assert.deepEqual(interventionPayload(draft({ commentaire: '  Batterie gonflée ' }), { id: 7, prenom: 'Ali', nom: 'Traoré' }), {
    type: 'curative', point_vente_uid: 'pv-1', code_panne: 'MP-02', commentaire: 'Batterie gonflée', remplacer: true,
    nouveau_terminal_reference: 'MOB-2', technicien_id: '7', technicien_nom: 'Ali Traoré', signataire_role: 'guichetiere',
    signataire_nom: 'Fanta Keita', signature: 'data:image/png;base64,AAA', signature_technicien: 'data:image/png;base64,TTT', planning_id: null,
  });
  assert.equal(interventionPayload(draft({ remplacer: false }), null).nouveau_terminal_reference, null);
});

test('points actifs : une ligne par point de vente (version la plus récente), recherche', () => {
  const rows = activePoints([
    point,
    { ...point, statut: 'Inactif', terminalReference: 'MOB-0' },
    { ...point, pointVenteUid: 'pv-2', codePointVente: 'PV-002', terminalReference: 'MOB-4' },
  ]);
  assert.deepEqual(rows.map((row) => row.codePointVente), ['PV-001', 'PV-002']);
  assert.equal(pointMatches(rows[0], 'fanta'), true);
  assert.equal(pointMatches(rows[0], 'mob-4'), false);
});

test('stock défectueux : terminaux défectueux avec leur dernier remplacement', () => {
  const terminals = [
    { id: 1, reference: 'MOB-1', etat_technique: 'defectueux' },
    { id: 2, reference: 'MOB-2' },
    { id: 3, reference: 'MOB-3', etat_technique: 'defectueux' },
  ];
  const interventions = [
    { id: 10, remplacement: true, terminal_reference: 'MOB-1', date_intervention: '2026-11-01T10:00:00Z' },
    { id: 11, remplacement: true, terminal_reference: 'mob-1', date_intervention: '2026-11-20T10:00:00Z' },
    { id: 12, remplacement: false, terminal_reference: 'MOB-3', date_intervention: '2026-11-21T10:00:00Z' },
  ];
  const stock = defectiveStock(terminals, interventions);
  assert.deepEqual(stock.map((row) => [row.terminal.reference, row.origine?.id ?? null]), [['MOB-1', 11], ['MOB-3', null]]);
  assert.equal(etatTechnique({}), 'operationnel');
});

test('atelier : réparation et codes', () => {
  assert.equal(reparationError({ terminal: 'MOB-1', actions: ['MR-01'], resultat: REPARATION_RESULTATS.REPARE }), null);
  assert.match(reparationError({ terminal: 'MOB-1', actions: [], resultat: REPARATION_RESULTATS.REPARE }), /au moins une action/);
  assert.equal(reparationError({ terminal: 'MOB-1', actions: [], resultat: REPARATION_RESULTATS.HORS_SERVICE }), null);
  assert.match(reparationError({ terminal: '' }), /terminal/);

  const codes = [
    { id: 1, type: CODE_TYPES.PANNE, code: 'MP-10', libelle: 'B', actif: true },
    { id: 2, type: CODE_TYPES.PANNE, code: 'MP-2', libelle: 'A', actif: true },
    { id: 3, type: CODE_TYPES.PANNE, code: 'MP-3', libelle: 'C', actif: false },
    { id: 4, type: CODE_TYPES.REPARATION, code: 'MR-01', libelle: 'Redémarrer', actif: true },
  ];
  assert.deepEqual(activeCodes(codes, CODE_TYPES.PANNE).map((code) => code.code), ['MP-2', 'MP-10']);
  assert.match(codeError({ type: CODE_TYPES.PANNE, code: 'mp-2', libelle: 'X' }, codes), /existe déjà/);
  assert.equal(codeError({ id: 2, type: CODE_TYPES.PANNE, code: 'MP-2', libelle: 'X' }, codes), null);
  assert.equal(codeError({ type: CODE_TYPES.REPARATION, code: 'MP-2', libelle: 'X' }, codes), null);
});

test('périmètre de supervision : agences et points de vente du secteur ou de la région', async () => {
  const { agenceNamesInPerimeter, pointsInPerimeter } = await import('../../src/features/mobi/mobiMaintenanceModel.js');
  const agences = [
    { nom: 'Gombe', codePDV: '001', secteur: 'Secteur 1', region: 'Nord' },
    { nom: 'Limete', codePDV: '002', secteur: 'Secteur 2', region: 'Nord' },
    { nom: 'Matadi', codePDV: '003', secteur: 'Secteur 3', region: 'Sud' },
  ];
  const points = [
    { codePointVente: 'PV-1', agenceNom: 'Gombe', agenceCodePDV: '001' },
    { codePointVente: 'PV-2', agenceNom: 'limete' },
    { codePointVente: 'PV-3', agenceNom: 'Matadi', agenceCodePDV: '003' },
  ];
  assert.deepEqual(agenceNamesInPerimeter(agences, { kind: 'secteur', value: 'secteur 1' }), ['Gombe']);
  assert.deepEqual(agenceNamesInPerimeter(agences, { kind: 'region', value: 'Nord' }), ['Gombe', 'Limete']);
  assert.equal(agenceNamesInPerimeter(agences, { kind: 'tout' }), null);
  assert.deepEqual(pointsInPerimeter(points, agences, { kind: 'region', value: 'Nord' }).map((p) => p.codePointVente), ['PV-1', 'PV-2']);
  assert.deepEqual(pointsInPerimeter(points, agences, { kind: 'secteur', value: 'Secteur 3' }).map((p) => p.codePointVente), ['PV-3']);
  assert.equal(pointsInPerimeter(points, agences, { kind: 'tout' }).length, 3);
  assert.deepEqual(pointsInPerimeter(points, agences, { kind: 'region', value: '' }), []);
});
