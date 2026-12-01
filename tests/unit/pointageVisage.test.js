import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VISAGE_SETTINGS, VISAGE_EXIGENCES, VISAGE_MODES, VISAGE_RESULTATS, VISAGE_STATUTS,
  faceDistance, isPointageAVerifier, isPointageRefused, isSameFace, normalizeVisageSettings,
  pointageVisageFields, visageDecisionFields, visageNextAction, visageStatutMeta,
} from '../../src/features/pointageVisage/visageModel.js';
import { chefAgenceAccountEmail, createPointageVisageRepository } from '../../src/features/pointageVisage/visageRepository.js';

const NOW = new Date('2026-12-01T09:30:00Z');
const vector = (value, length = 128) => Array.from({ length }, () => value);

test('réglages : valeurs inconnues → défaut (à vérifier, exigence normale)', () => {
  assert.deepEqual(normalizeVisageSettings(null), DEFAULT_VISAGE_SETTINGS);
  assert.deepEqual(normalizeVisageSettings({ mode: 'n_importe', exigence: 'extrême' }), DEFAULT_VISAGE_SETTINGS);
  assert.deepEqual(normalizeVisageSettings({ mode: 'bloquer', exigence: 'stricte' }), { mode: 'bloquer', exigence: 'stricte' });
  assert.deepEqual(normalizeVisageSettings({ mode: 'validation_chef' }), { mode: 'validation_chef', exigence: 'normale' });
});

test('comparaison : distance entre visages et exigence', () => {
  assert.equal(faceDistance(vector(0), vector(0)), 0);
  assert.equal(faceDistance([0, 0], [3, 4]), 5);
  assert.equal(faceDistance(vector(0), vector(0, 64)), Number.POSITIVE_INFINITY, 'tailles différentes : jamais identiques');
  assert.equal(faceDistance(null, vector(0)), Number.POSITIVE_INFINITY);
  // Distance 0,45 : acceptée en souple et normale, refusée en stricte.
  const reference = [0, 0];
  const candidate = [0.27, 0.36];
  assert.ok(Math.abs(faceDistance(reference, candidate) - 0.45) < 1e-9);
  assert.equal(isSameFace(reference, candidate, 'souple'), true);
  assert.equal(isSameFace(reference, candidate, 'normale'), true);
  assert.equal(isSameFace(reference, candidate, 'stricte'), false);
  assert.equal(isSameFace(reference, candidate, 'inconnue'), true, 'exigence inconnue → normale');
  assert.ok(VISAGE_EXIGENCES.stricte < VISAGE_EXIGENCES.normale && VISAGE_EXIGENCES.normale < VISAGE_EXIGENCES.souple);
});

test('suite donnée au résultat selon le réglage', () => {
  for (const mode of Object.values(VISAGE_MODES)) assert.equal(visageNextAction(VISAGE_RESULTATS.RECONNU, mode), 'continuer');
  for (const resultat of [VISAGE_RESULTATS.NON_RECONNU, VISAGE_RESULTATS.INDISPONIBLE]) {
    assert.equal(visageNextAction(resultat, VISAGE_MODES.BLOQUER), 'bloquer');
    assert.equal(visageNextAction(resultat, VISAGE_MODES.A_VERIFIER), 'a_verifier');
    assert.equal(visageNextAction(resultat, VISAGE_MODES.VALIDATION_CHEF), 'chef');
  }
});

test('enregistrement : seul le résultat, jamais de photo ni de score', () => {
  assert.deepEqual(pointageVisageFields('reconnu'), { visage_resultat: 'reconnu', visage_statut: 'conforme' });
  assert.deepEqual(pointageVisageFields('non_reconnu'), { visage_resultat: 'non_reconnu', visage_statut: 'a_verifier' });
  assert.deepEqual(pointageVisageFields('indisponible', { nom: 'Issa Traoré · C1' }, NOW), {
    visage_resultat: 'indisponible', visage_statut: 'valide_chef', visage_decision_par: 'Issa Traoré · C1', visage_decision_at: NOW.toISOString(),
  });
  for (const fields of [pointageVisageFields('reconnu'), pointageVisageFields('non_reconnu', { nom: 'X' }, NOW)]) {
    assert.deepEqual(Object.keys(fields).filter((key) => /photo|image|score|distance|descript/i.test(key)), []);
  }
});

test('décision du chef : accepter garde le pointage, refuser l’annule partout', () => {
  assert.deepEqual(visageDecisionFields('accepte', 'Issa', NOW), { visage_statut: 'accepte', visage_decision_par: 'Issa', visage_decision_at: NOW.toISOString() });
  const refused = visageDecisionFields('refuse', 'Issa', NOW);
  assert.equal(refused.geo_refused, true, 'marqueur commun des pointages annulés');
  assert.equal(refused.visage_statut, 'refuse');
  assert.throws(() => visageDecisionFields('peut-être', 'Issa'));
  assert.throws(() => visageDecisionFields('accepte', ''));

  assert.equal(isPointageRefused({ visage_statut: 'refuse' }), true);
  assert.equal(isPointageRefused({ geo_refused: true }), true);
  assert.equal(isPointageRefused({ visage_statut: 'a_verifier' }), false);
  assert.equal(isPointageRefused({}), false);
  assert.equal(isPointageAVerifier({ visage_statut: 'a_verifier' }), true);
  assert.equal(isPointageAVerifier({ visage_statut: 'accepte' }), false);
  assert.equal(visageStatutMeta(VISAGE_STATUTS.A_VERIFIER).tone, 'warning');
  assert.equal(visageStatutMeta(null), null, 'pointage sans vérification : pas de badge');
});

test('dépôt : décision limitée aux pointages encore à vérifier ; mot de passe vérifié sur le compte connecté', async () => {
  const calls = [];
  const query = {
    update(fields) { calls.push(['update', fields]); return this; },
    eq(column, value) { calls.push(['eq', column, value]); return this; },
    then(resolve) { resolve({ error: null }); },
  };
  let signIn = null;
  const client = { from(table) { calls.push(['from', table]); return query; } };
  // Vérification par un client sans session : aucune session de l'appareil n'est remplacée.
  const verifyClient = {
    auth: { signInWithPassword: async (credentials) => { signIn = credentials; return credentials.password === 'bon' ? { data: { user: { id: 'u' } }, error: null } : { data: null, error: { message: 'Invalid login credentials' } }; } },
  };
  const repository = createPointageVisageRepository(client, verifyClient);
  await repository.decide(5, 'refuse', 'Issa');
  assert.deepEqual(calls.filter(([kind]) => kind === 'eq'), [['eq', 'id', 5], ['eq', 'visage_statut', 'a_verifier']]);
  assert.equal(calls.find(([kind]) => kind === 'from')[1], 'pointages');

  assert.equal(await repository.verifyChefPassword('chef@exemple.test', 'bon'), true);
  assert.deepEqual(signIn, { email: 'chef@exemple.test', password: 'bon' });
  await assert.rejects(() => repository.verifyChefPassword('chef@exemple.test', 'mauvais'), (error) => error.code === 'invalid_credentials');
  await assert.rejects(() => repository.verifyChefPassword(null, 'x'), (error) => error.code === 'no_session');

  const storage = { getItem: (key) => (key === 'session-chef' ? JSON.stringify({ access_token: 't', user: { email: 'chef@exemple.test' } }) : null) };
  assert.equal(chefAgenceAccountEmail(storage, 'session-chef'), 'chef@exemple.test');
  assert.equal(chefAgenceAccountEmail(storage, 'autre'), null);
  assert.equal(chefAgenceAccountEmail({ getItem: () => '{abîmé' }, 'x'), null);
});
