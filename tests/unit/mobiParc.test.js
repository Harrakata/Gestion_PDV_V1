import test from 'node:test';
import assert from 'node:assert/strict';
import { ASSIGNMENT_FILTERS, availableMobiTerminals, buildMobiAssignments, terminalAssignmentState } from '../../src/lib/mobiParc.js';

const points = [
  { codePointVente: 'PV-1', terminalReference: 'T-1', agenceNom: 'Gombe', statut: 'Actif' },
  // Ancienne version : le terminal T-2 a quitté ce point de vente.
  { codePointVente: 'PV-2', terminalReference: 'T-2', agenceNom: 'Gombe', statut: 'Inactif' },
  { codePointVente: 'PV-3', terminalReference: ' t-4 ', agenceNom: 'Kalaban', statut: 'Actif' },
];
const terminals = [
  { reference: 'T-1', statut: 'Actif' },
  { reference: 'T-2', statut: 'Actif' },
  { reference: 'T-3', statut: 'Inactif' },
  { reference: 'T-4', statut: 'Actif' },
  { reference: 'T-5', statut: 'Actif', etat_technique: 'defectueux' },
  { reference: 'T-6', statut: 'Inactif', etat_technique: 'hors_service' },
];

test('parc Mobi : assigné = équipe un point de vente actif (référence sans casse ni espaces)', () => {
  const assignments = buildMobiAssignments(points);
  assert.deepEqual(terminals.map((terminal) => terminalAssignmentState(terminal, assignments).key), [
    ASSIGNMENT_FILTERS.ASSIGNE, ASSIGNMENT_FILTERS.DISPONIBLE, ASSIGNMENT_FILTERS.INACTIF, ASSIGNMENT_FILTERS.ASSIGNE,
    ASSIGNMENT_FILTERS.DEFECTUEUX, ASSIGNMENT_FILTERS.HORS_SERVICE,
  ]);
  assert.equal(terminalAssignmentState(terminals[3], assignments).point.codePointVente, 'PV-3');
});

test('parc Mobi : stock disponible = actifs, opérationnels, sans point de vente', () => {
  assert.deepEqual(availableMobiTerminals(terminals, points).map((terminal) => terminal.reference), ['T-2']);
  assert.deepEqual(availableMobiTerminals([], null), []);
});
