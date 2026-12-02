import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./_aliasLoader.mjs', import.meta.url);
const { presetRange, presetOf, filterPointages, summarizePointages, visageControle } = await import('../../src/features/mesPointages/mesPointagesModel.js');

const today = new Date(2026, 11, 2); // 2 décembre 2026

test('périodes prédéfinies : bornes incluses, mois précédent complet', () => {
  assert.deepEqual(presetRange('aujourdhui', today), { from: '2026-12-02', to: '2026-12-02' });
  assert.deepEqual(presetRange('7j', today), { from: '2026-11-26', to: '2026-12-02' });
  assert.deepEqual(presetRange('mois', today), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(presetRange('mois-precedent', today), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(presetRange('3mois', today), { from: '2026-10-01', to: '2026-12-02' });
  assert.equal(presetOf('2026-11-01', '2026-11-30', today), 'mois-precedent');
  assert.equal(presetOf('2026-11-03', '2026-11-30', today), null);
});

test('filtre par période et par créneau', () => {
  const rows = [
    { id: 1, date: '2026-12-01', creneauIndex: 0 },
    { id: 2, date: '2026-12-01', creneauIndex: 1 },
    { id: 3, date: '2026-11-15', creneauIndex: 0 },
  ];
  assert.deepEqual(filterPointages(rows, { from: '2026-12-01', to: '2026-12-31' }).map((r) => r.id), [1, 2]);
  assert.deepEqual(filterPointages(rows, { from: '2026-11-01', to: '2026-12-31', creneau: 0 }).map((r) => r.id), [1, 3]);
});

test('scores : attendus = jours planifiés échus × créneaux, jours à venir non comptés', () => {
  const pointages = [
    { date: '2026-12-01', creneauIndex: 0 }, { date: '2026-12-01', creneauIndex: 1 }, // jour complet
    { date: '2026-12-02', creneauIndex: 0, visage_statut: 'a_verifier' },              // jour incomplet
    { date: '2026-12-03', creneauIndex: 0 },                                           // hors planning, compté dans les pointés
  ];
  const planningDates = ['2026-12-01', '2026-12-02', '2026-12-10']; // le 10 est à venir
  const score = summarizePointages({ pointages, planningDates, creneauxCount: 2, ...presetRange('mois', today), today });
  assert.equal(score.joursPlanifies, 2);
  assert.equal(score.attendus, 4);
  assert.equal(score.manquants, 1);
  assert.equal(score.taux, 75);
  assert.equal(score.joursComplets, 1);
  assert.equal(score.joursIncomplets, 1);
  assert.equal(score.pointes, 4);
  assert.equal(score.aVerifier, 1);
});

test('scores : un seul créneau, aucun jour planifié, pointages en surnombre plafonnés', () => {
  const pointages = [{ date: '2026-12-01', creneauIndex: 0 }, { date: '2026-12-01', creneauIndex: 0 }];
  const range = { from: '2026-12-01', to: '2026-12-02' };
  const one = summarizePointages({ pointages, planningDates: ['2026-12-01', '2026-12-02'], creneauxCount: 2, ...range, today, creneau: 0 });
  assert.equal(one.attendus, 2);
  assert.equal(one.manquants, 1);
  assert.equal(one.taux, 50);
  const none = summarizePointages({ pointages, planningDates: [], creneauxCount: 2, ...range, today });
  assert.equal(none.taux, null);
  assert.equal(none.manquants, 0);
});

test('contrôle du visage : libellé seulement quand il existe', () => {
  assert.equal(visageControle({ visage_statut: 'a_verifier' }).tone, 'warning');
  assert.equal(visageControle({}), null);
});
