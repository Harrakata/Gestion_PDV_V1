import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./_aliasLoader.mjs', import.meta.url);
const {
  DEMANDE_STATUTS, DEMANDE_TYPES, asPlanningRequest, canRequestModification, demandeError, demandePayload, pendingDemandeByPlanning,
} = await import('../../src/features/mobi/mobiDemandesModel.js');

const today = '2026-12-03';
const row = { id: 70, statut: 'planifiee', date_prevue: '2026-12-05', creneau: 'matin', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', agence_nom: 'Gombe', region: 'Nord', terminal_reference: 'MOB-1', technicien_id: '7', technicien_nom: 'Ali Traoré' };

test('demande MOBI : seulement sur une intervention planifiée à venir', () => {
  assert.equal(canRequestModification(row, today), true);
  assert.equal(canRequestModification({ ...row, date_prevue: '2026-12-02' }, today), false, 'passée');
  assert.equal(canRequestModification({ ...row, statut: 'realisee' }, today), false, 'réalisée');
});

test('demande MOBI : contrôles du formulaire', () => {
  const ok = { type: DEMANDE_TYPES.UNAVAILABILITY, motif: 'Formation' };
  assert.equal(demandeError(ok, row, today), null);
  assert.match(demandeError({ ...ok, motif: ' ' }, row, today), /motif/);
  assert.match(demandeError({ type: DEMANDE_TYPES.DATE_CHANGE, motif: 'x' }, row, today), /nouvelle date/);
  assert.match(demandeError({ type: DEMANDE_TYPES.DATE_CHANGE, dateSouhaitee: '2026-12-01', motif: 'x' }, row, today), /passée/);
  assert.match(demandeError({ type: DEMANDE_TYPES.DATE_CHANGE, dateSouhaitee: '2026-12-05', motif: 'x' }, row, today), /autre date/);
  assert.equal(demandeError({ type: DEMANDE_TYPES.DATE_CHANGE, dateSouhaitee: '2026-12-08', motif: 'x' }, row, today), null);
});

test('demande MOBI : ligne enregistrée, demande en cours par intervention', () => {
  const payload = demandePayload({ type: DEMANDE_TYPES.DATE_CHANGE, dateSouhaitee: '2026-12-08', motif: '  Formation  ' }, row, { id: 7, prenom: 'Ali', nom: 'Traoré', matricule: 'T-7' });
  assert.deepEqual(
    [payload.mobi_planning_id, payload.technicien_id, payload.technicien_nom, payload.date_prevue, payload.date_souhaitee, payload.motif, payload.statut],
    [70, '7', 'Ali Traoré', '2026-12-05', '2026-12-08', 'Formation', DEMANDE_STATUTS.PENDING_CHEF],
  );
  assert.equal(demandePayload({ type: DEMANDE_TYPES.UNAVAILABILITY, dateSouhaitee: '2026-12-08', motif: 'x' }, row, null).date_souhaitee, null);
  const pending = pendingDemandeByPlanning([
    { id: 1, mobi_planning_id: 70, statut: DEMANDE_STATUTS.REFUSED_CHEF },
    { id: 2, mobi_planning_id: 70, statut: DEMANDE_STATUTS.PENDING_EXPLOITATION },
  ]);
  assert.equal(pending.get('70').id, 2);
  assert.equal(asPlanningRequest({ date_prevue: '2026-12-05' }).date_planification, '2026-12-05');
});
