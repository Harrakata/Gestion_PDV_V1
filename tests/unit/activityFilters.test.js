import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_ACTIVITY_FILTERS, activeFilterCount, countByDimension, deviceOf, durationOf, matchesActivityFilters, roleLabel, rolesOf, sessionMinutes,
} from '../../src/features/activite/activityFiltersModel.js';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
const at = (minutes) => new Date(Date.UTC(2026, 11, 1, 8, minutes)).toISOString();
const sessions = [
  { id: 1, user_name: 'Awa', user_role: 'exploitation', space_key: 'espace-exploitation', _status: 'online', user_agent: WINDOWS, started_at: at(0), last_seen_at: at(3) },
  { id: 2, user_name: 'Issa', user_role: 'chef_agence', space_key: 'espace-chef-agence', _status: 'offline', user_agent: ANDROID, started_at: at(0), last_seen_at: at(10), ended_at: at(45) },
  { id: 3, user_name: 'Ali', user_role: 'technicien', space_key: 'espace-technicien', _status: 'idle', user_agent: ANDROID, started_at: at(0), last_seen_at: at(200) },
  { id: 4, user_name: 'Sans navigateur', user_role: null, space_key: 'espace-technicien', _status: 'offline', started_at: at(0), last_seen_at: at(20) },
];

test('appareil, durée et rôle d’une session', () => {
  assert.equal(deviceOf(sessions[0]), 'ordinateur');
  assert.equal(deviceOf(sessions[1]), 'telephone');
  assert.equal(deviceOf(sessions[3]), null);
  assert.equal(sessionMinutes(sessions[1]), 45, 'jusqu’à la fin de session');
  assert.equal(durationOf(sessions[0]), 'courte');
  assert.equal(durationOf(sessions[3]), 'moyenne');
  assert.equal(durationOf(sessions[1]), 'longue');
  assert.equal(durationOf(sessions[2]), 'tres_longue');
  assert.equal(sessionMinutes({ started_at: 'n/a' }), 0);
  assert.equal(roleLabel('chef_agence'), 'Chef agence');
  assert.equal(roleLabel(null), 'Sans rôle');
  assert.deepEqual(rolesOf(sessions), ['chef_agence', 'exploitation', '', 'technicien']);
});

test('filtres combinés : chaque dimension vide = tout', () => {
  const pick = (filters) => sessions.filter((session) => matchesActivityFilters(session, { ...EMPTY_ACTIVITY_FILTERS, ...filters })).map((session) => session.id);
  assert.deepEqual(pick({}), [1, 2, 3, 4]);
  assert.deepEqual(pick({ spaces: ['espace-technicien'] }), [3, 4]);
  assert.deepEqual(pick({ devices: ['telephone'] }), [2, 3]);
  assert.deepEqual(pick({ devices: ['telephone'], statuses: ['idle'] }), [3]);
  assert.deepEqual(pick({ durations: ['courte', 'moyenne'] }), [1, 4]);
  assert.deepEqual(pick({ roles: [''] }), [4], 'sans rôle');
  assert.deepEqual(pick({ term: 'iss' }), [2]);
});

test('compteurs : selon les autres filtres, jamais le sien', () => {
  const filters = { ...EMPTY_ACTIVITY_FILTERS, spaces: ['espace-technicien'], statuses: ['idle'] };
  // Les espaces sont comptés selon l'état choisi (inactif) : un seul technicien.
  assert.deepEqual(countByDimension(sessions, filters, 'spaces'), { 'espace-technicien': 1 });
  // Les états sont comptés selon l'espace choisi, sans tenir compte de l'état choisi.
  assert.deepEqual(countByDimension(sessions, filters, 'statuses'), { idle: 1, offline: 1 });
  assert.equal(activeFilterCount(filters), 2);
  assert.equal(activeFilterCount({ ...EMPTY_ACTIVITY_FILTERS, term: '  ' }), 0);
  assert.equal(activeFilterCount({ ...EMPTY_ACTIVITY_FILTERS, term: 'a', devices: ['telephone'] }), 2);
});
