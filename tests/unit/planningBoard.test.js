import test from 'node:test';
import assert from 'node:assert/strict';
import { distinctValues, filterBoardItems, groupBoardItemsByDay, terminalValueOfPoint } from '../../src/lib/planningBoard.js';

const items = [
  { key: 'a', date: '2026-12-02', creneau: 'apres_midi', cible: '20xx', titre: 'Gombe', region: 'Nord', agenceNom: 'Gombe', technicienId: '7', technicienNom: 'Ali Traoré', etat: 'planifiee' },
  { key: 'b', date: '2026-12-02', creneau: 'matin', cible: 'mobi', titre: 'PV-1 · Gombe', region: 'Nord', agenceNom: 'Gombe', technicienId: '7', technicienNom: 'Ali Traoré', etat: 'realisee', recherche: 'MOB-1' },
  { key: 'c', date: '2026-12-05', creneau: 'matin', cible: 'mobi', titre: 'PV-9 · Matadi', region: 'Sud', agenceNom: 'Matadi', technicienId: '8', technicienNom: 'Binta Sow', etat: 'en_retard' },
];
const keys = (list) => list.map((item) => item.key);

test('tableau de planning : filtres combinés et recherche (accents, casse, terminal)', () => {
  assert.deepEqual(keys(filterBoardItems(items, {}, '')), ['a', 'b', 'c']);
  assert.deepEqual(keys(filterBoardItems(items, { cible: ['mobi'] })), ['b', 'c']);
  assert.deepEqual(keys(filterBoardItems(items, { region: ['Nord'], creneau: ['matin'] })), ['b']);
  assert.deepEqual(keys(filterBoardItems(items, { technicien: ['8'], etat: ['en_retard'] })), ['c']);
  assert.deepEqual(keys(filterBoardItems(items, {}, 'traore')), ['a', 'b']);
  assert.deepEqual(keys(filterBoardItems(items, {}, 'mob-1')), ['b']);
});

test('tableau de planning : regroupement par jour (matin d’abord) et options', () => {
  const byDay = groupBoardItemsByDay(items);
  assert.deepEqual(Object.keys(byDay), ['2026-12-02', '2026-12-05']);
  assert.deepEqual(keys(byDay['2026-12-02']), ['b', 'a']);
  assert.deepEqual(distinctValues(['Sud', 'Nord', '', null, 'Nord']), ['Nord', 'Sud']);
});

test('champ « Terminaux » fusionné : 20XX, MOBI ou un point de vente (l’un ou l’autre)', () => {
  const rows = [
    { key: '1', date: '2026-12-02', creneau: 'matin', cible: '20xx', titre: 'Gombe', agenceNom: 'Gombe', etat: 'a_venir' },
    { key: '2', date: '2026-12-02', creneau: 'matin', cible: 'mobi', titre: 'PV-1', agenceNom: 'Gombe', pointVente: 'PV-1', etat: 'a_venir' },
    { key: '3', date: '2026-12-02', creneau: 'matin', cible: 'mobi', titre: 'PV-2', agenceNom: 'Gombe', pointVente: 'PV-2', etat: 'a_venir' },
  ];
  const keys = (terminal) => filterBoardItems(rows, { terminal }).map((item) => item.key);
  assert.deepEqual(keys([]), ['1', '2', '3']);
  assert.deepEqual(keys(['20xx']), ['1']);
  assert.deepEqual(keys(['mobi']), ['2', '3']);
  assert.deepEqual(keys([terminalValueOfPoint('PV-2')]), ['3']);
  assert.deepEqual(keys(['20xx', terminalValueOfPoint('PV-1')]), ['1', '2']);
});

test('couleur d’une campagne : la même quel que soit l’écran (ordre par date de début)', async () => {
  const { campagneSeries } = await import('../../src/lib/planningBoard.js');
  const toutes = [
    { id: 'b', date_debut: '2026-12-01' }, { id: 'a', date_debut: '2026-11-01' }, { id: 'c', date_debut: '2026-12-01' },
  ];
  const series = campagneSeries(toutes);
  assert.deepEqual([...series.entries()], [['a', 'bg-serie-1'], ['b', 'bg-serie-2'], ['c', 'bg-serie-3']]);
  // Ordre de la liste reçue sans effet.
  assert.deepEqual([...campagneSeries([...toutes].reverse()).entries()], [...series.entries()]);
  // Au-delà de 8, les couleurs se répètent.
  const many = campagneSeries(Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, date_debut: `2026-01-${String(i + 10)}` })));
  assert.equal(many.get('x8'), 'bg-serie-1');
});

