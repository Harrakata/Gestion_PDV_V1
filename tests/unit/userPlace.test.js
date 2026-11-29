import test from 'node:test';
import assert from 'node:assert/strict';
import { hasLevelPrefix, userPlace } from '../../src/lib/userPlace.js';

test('lieu affiché sous le nom du client : agence, sinon secteur, sinon région', () => {
  assert.deepEqual(userPlace({ agence: ' Gombe ', secteur: 'S1', region: 'Nord' }), { agence: 'Gombe' });
  assert.deepEqual(userPlace({ agence: 'Agence non renseignée', secteur: 'Matete' }), { secteur: 'Matete' });
  assert.deepEqual(userPlace({ region: 'Kinshasa' }), { region: 'Kinshasa' });
  assert.equal(userPlace({ agence: '', region: null }), null);
  assert.equal(userPlace(), null);
});

test('pas de préfixe en double (« Secteur Secteur 1 »)', () => {
  assert.equal(hasLevelPrefix('Secteur 1', 'Secteur'), true);
  assert.equal(hasLevelPrefix('secteur nord', 'Secteur'), true);
  assert.equal(hasLevelPrefix('Région Nord', 'Région'), true);
  assert.equal(hasLevelPrefix('Region Nord', 'Région'), true);
  assert.equal(hasLevelPrefix('Matete', 'Secteur'), false);
  assert.equal(hasLevelPrefix('Secteurs Est', 'Secteur'), false);
});
