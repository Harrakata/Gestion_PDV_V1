import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRENEAUX, PLANNING_ETATS, addDays, localDate, planningError, planningEtat, planningRows, sortPlanning, summarizePlanning, technicianTodo,
} from '../../src/features/mobi/mobiPlanningModel.js';
import { copyPreviousPlanning, periodBounds, previousBounds } from '../../src/features/mobi/mobiPlanningModel.js';

const TODAY = '2026-11-30';
const point = { pointVenteUid: 'pv-1', codePointVente: 'PV-001', agenceNom: 'Gombe', region: 'Nord', terminalReference: 'MOB-1' };

test('dates locales : fin de mois et passage d’année', () => {
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(localDate(new Date(2026, 10, 30, 23, 30)), '2026-11-30');
});

test('état : en retard, aujourd’hui, à venir, réalisée, annulée', () => {
  assert.equal(planningEtat({ statut: 'planifiee', date_prevue: '2026-11-29' }, TODAY), PLANNING_ETATS.EN_RETARD);
  assert.equal(planningEtat({ statut: 'planifiee', date_prevue: TODAY }, TODAY), PLANNING_ETATS.AUJOURDHUI);
  assert.equal(planningEtat({ statut: 'planifiee', date_prevue: '2026-12-02' }, TODAY), PLANNING_ETATS.A_VENIR);
  assert.equal(planningEtat({ statut: 'realisee', date_prevue: '2026-11-01' }, TODAY), PLANNING_ETATS.REALISEE);
  assert.equal(planningEtat({ statut: 'annulee', date_prevue: '2026-11-01' }, TODAY), PLANNING_ETATS.ANNULEE);
});

test('planifier : contrôles et lignes créées', () => {
  const draft = { points: [point], date: '2026-12-02', creneau: CRENEAUX.MATIN, technicienId: 7, type: 'preventive', notes: ' Vérifier batterie ' };
  assert.equal(planningError(draft, { today: TODAY }), null);
  assert.match(planningError({ ...draft, points: [] }, { today: TODAY }), /point de vente/);
  assert.match(planningError({ ...draft, date: '2026-11-29' }, { today: TODAY }), /passée/);
  assert.match(planningError({ ...draft, technicienId: '' }, { today: TODAY }), /technicien/);
  assert.match(planningError(draft, { today: TODAY, existing: [{ id: 3, statut: 'planifiee', date_prevue: '2026-12-02', point_vente_uid: 'pv-1', code_point_vente: 'PV-001' }] }), /Déjà planifié.*PV-001/);
  assert.equal(planningError({ ...draft, id: 3 }, { today: TODAY, existing: [{ id: 3, statut: 'planifiee', date_prevue: '2026-12-02', point_vente_uid: 'pv-1' }] }), null);

  const [row] = planningRows(draft, { technicien: { prenom: 'Ali', nom: 'Traoré' }, auteur: 'Awa Diallo' });
  assert.deepEqual(row, {
    date_prevue: '2026-12-02', creneau: 'matin', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', agence_nom: 'Gombe', region: 'Nord',
    terminal_reference: 'MOB-1', type: 'preventive', technicien_id: '7', technicien_nom: 'Ali Traoré', notes: 'Vérifier batterie', campagne_id: null, maj_par_nom: 'Awa Diallo',
  });
});

test('suivi : compteurs, tri, à faire du technicien', () => {
  const rows = [
    { id: 1, statut: 'planifiee', date_prevue: '2026-12-05', creneau: 'apres_midi', technicien_id: '7', code_point_vente: 'PV-2' },
    { id: 2, statut: 'planifiee', date_prevue: '2026-11-28', creneau: 'matin', technicien_id: '7', code_point_vente: 'PV-1' },
    { id: 3, statut: 'realisee', date_prevue: '2026-11-20', creneau: 'matin', technicien_id: '7' },
    { id: 4, statut: 'planifiee', date_prevue: '2026-12-05', creneau: 'matin', technicien_id: '8' },
    { id: 5, statut: 'planifiee', date_prevue: '2027-01-30', creneau: 'matin', technicien_id: '7' },
  ];
  assert.deepEqual(summarizePlanning(rows, TODAY), { a_venir: 3, aujourdhui: 0, en_retard: 1, realisee: 1, annulee: 0 });
  assert.deepEqual(sortPlanning(rows, TODAY).map((row) => row.id), [2, 4, 1, 5, 3]);
  assert.deepEqual(technicianTodo(rows, 7, { today: TODAY }).map((row) => row.id), [2, 1]);
});


test('calendrier : bornes du mois, de la semaine, période précédente', () => {
  assert.deepEqual(periodBounds('month', '2026-11-30'), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(periodBounds('week', '2026-12-03'), { from: '2026-11-30', to: '2026-12-06' });
  assert.deepEqual(previousBounds('week', '2026-12-03'), { from: '2026-11-23', to: '2026-11-29' });
  assert.deepEqual(previousBounds('month', '2027-01-15'), { from: '2026-12-01', to: '2026-12-31' });
});

test('copie de la semaine précédente : même jour, sans date passée ni doublon', () => {
  const source = [
    { statut: 'planifiee', date_prevue: '2026-11-24', creneau: 'matin', point_vente_uid: 'pv-1', technicien_id: 7, code_point_vente: 'PV-1' }, // mardi → 01/12
    { statut: 'realisee', date_prevue: '2026-11-26', creneau: 'apres_midi', point_vente_uid: 'pv-2', technicien_id: 7 }, // jeudi → 03/12, déjà pris
    { statut: 'annulee', date_prevue: '2026-11-25', creneau: 'matin', point_vente_uid: 'pv-3', technicien_id: 7 },
    { statut: 'planifiee', date_prevue: '2026-11-23', creneau: 'matin', point_vente_uid: 'pv-4', technicien_id: 8 }, // lundi → 30/11, passé
  ];
  const { rows, ignorees } = copyPreviousPlanning(source, {
    view: 'week', day: '2026-12-02', today: '2026-12-01', auteur: 'Awa',
    existing: [{ statut: 'planifiee', point_vente_uid: 'pv-2', date_prevue: '2026-12-03' }],
  });
  assert.deepEqual(rows.map((row) => [row.point_vente_uid, row.date_prevue, row.creneau, row.technicien_id, row.maj_par_nom]), [['pv-1', '2026-12-01', 'matin', '7', 'Awa']]);
  assert.equal(ignorees, 2);
});
