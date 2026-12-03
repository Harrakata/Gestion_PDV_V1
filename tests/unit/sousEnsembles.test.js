import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isOriginalType, modeleError, modelesPourType, nextOrdre, rattachementError, sortTypes, typeCodeOf, typeError, typesCommuns,
  typesOfModele, typeTerminalOf, typesTerminalConfigures,
} from '../../src/features/sousEnsembles/sousEnsemblesModel.js';

const types = [
  { code: 'ssd', libelle: 'SSD', ordre: 130, colonne_legacy: 'ssd_reference' },
  { code: 'imprimante', libelle: 'Imprimante', ordre: 10, colonne_legacy: 'imprimante_reference' },
  { code: 'clavier', libelle: 'Clavier', ordre: 140, actif: false },
];

test('catalogue : code d’un type, contrôles, ordre', () => {
  assert.equal(typeCodeOf('Carte réseau (Wi-Fi)'), 'carte_reseau_wi_fi');
  assert.equal(typeError('', types), 'Indiquez le nom du sous-ensemble.');
  assert.equal(typeError('ssd', types), 'Ce sous-ensemble existe déjà.');
  assert.equal(typeError(' Imprimante ', types), 'Ce sous-ensemble existe déjà.');
  assert.equal(typeError('Lecteur NFC', types), null);
  assert.deepEqual(sortTypes(types).map((type) => type.code), ['imprimante', 'ssd', 'clavier']);
  assert.deepEqual(sortTypes(types, { actifsSeulement: true }).map((type) => type.code), ['imprimante', 'ssd']);
  assert.equal(nextOrdre(types), 150);
  assert.equal(isOriginalType(types[0]), true);
  assert.equal(isOriginalType(types[2]), false);
});

test('modèles : contrôles, types dans l’ordre du catalogue', () => {
  const modeles = [{ id: 1, nom: 'Standard 20XX' }];
  assert.equal(modeleError({ nom: '' }, modeles), 'Indiquez le nom du modèle.');
  assert.equal(modeleError({ nom: 'standard 20xx', types: ['ssd'] }, modeles), 'Un modèle porte déjà ce nom.');
  assert.equal(modeleError({ id: 1, nom: 'Standard 20XX', types: ['ssd'] }, modeles), null, 'son propre nom');
  assert.equal(modeleError({ nom: 'Kiosque', types: [] }, modeles), 'Choisissez au moins un sous-ensemble.');
  assert.deepEqual(typesOfModele({ types: ['ssd', 'imprimante'] }, types).map((type) => type.code), ['imprimante', 'ssd']);
});

// Rattachement : modèle(s) de terminal → sous-ensemble → pièce ou modèle de sous-ensemble.
const terminaux = [
  { id: 1, nom: 'Standard 20XX', type_terminal: '2020', types: ['imprimante', 'ecran', 'ssd'] },
  { id: 2, nom: 'Compact 2031', type_terminal: '2031', types: ['imprimante', 'lecteur'] },
  { id: 3, nom: 'Large 2020', type_terminal: '2020', types: [{ type_code: 'imprimante' }, { type_code: 'ecran' }] },
];

test('sous-ensembles proposés : ceux portés par tous les modèles choisis', () => {
  assert.deepEqual(typesCommuns([], terminaux), []);
  assert.deepEqual(typesCommuns([1], terminaux), ['imprimante', 'ecran', 'ssd']);
  assert.deepEqual(typesCommuns([1, '2'], terminaux), ['imprimante']);
  assert.deepEqual(typesCommuns([1, 3], terminaux), ['imprimante', 'ecran']);
});

test('rattachement : modèle, puis sous-ensemble porté par chacun', () => {
  assert.match(rattachementError({ modeleIds: [], sousEnsemble: 'ecran' }, terminaux), /au moins un modèle/);
  assert.match(rattachementError({ modeleIds: [1], sousEnsemble: '' }, terminaux), /Choisissez le sous-ensemble/);
  assert.match(rattachementError({ modeleIds: [1, 2], sousEnsemble: 'ecran' }, terminaux), /pas porté par tous/);
  assert.equal(rattachementError({ modeleIds: [1, 2], sousEnsemble: 'imprimante' }, terminaux), null);
});

test('type de terminal déduit et rattachement des pièces importées', () => {
  assert.equal(typeTerminalOf([1, 3], terminaux), '2020');
  assert.equal(typeTerminalOf([1, 2], terminaux), 'tous');
  assert.equal(typeTerminalOf([], terminaux), 'tous');
  assert.deepEqual(modelesPourType('tous', 'imprimante', terminaux), [1, 2, 3]);
  assert.deepEqual(modelesPourType('2020', 'ecran', terminaux), [1, 3]);
  assert.deepEqual(modelesPourType('2031', 'ecran', terminaux), []);
});

test('types de terminal proposés : ceux des modèles configurés', () => {
  assert.deepEqual(typesTerminalConfigures([{ type_terminal: '2031' }, { type_terminal: '2020' }, { type_terminal: '2020' }, { type_terminal: '2040 ' }]), ['2020', '2031', '2040']);
  assert.deepEqual(typesTerminalConfigures([{ type_terminal: '2040' }], '2020', 'tous'), ['2020', '2040']);
  assert.deepEqual(typesTerminalConfigures([]), ['2020', '2031']);
});
