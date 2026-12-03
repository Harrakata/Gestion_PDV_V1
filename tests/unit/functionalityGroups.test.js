import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./_aliasLoader.mjs', import.meta.url);
const { APP_SPACE_FUNCTIONALITIES, normalizeAppSpaceFunctionalities } = await import('../../src/lib/exploitationProfiles.js');
const { FUNCTIONALITY_GROUPS, functionalityCounts, groupFunctionalities } = await import('../../src/lib/functionalityGroups.js');

const parents = APP_SPACE_FUNCTIONALITIES.filter((f) => f.type === 'fonctionnalite' && !f.parentKey);
const keysOf = (groups) => groups.flatMap((g) => g.items.map((f) => f.key));

test('chaque fonctionnalité du catalogue est rangée dans un domaine, une seule fois', () => {
  const grouped = FUNCTIONALITY_GROUPS.flatMap((g) => g.keys);
  assert.equal(new Set(grouped).size, grouped.length, 'clé présente dans deux domaines');
  assert.deepEqual(parents.map((f) => f.key).filter((key) => !grouped.includes(key)), [], 'fonctionnalité sans domaine (ajoutez-la à FUNCTIONALITY_GROUPS)');
  const groups = groupFunctionalities(APP_SPACE_FUNCTIONALITIES, {});
  assert.equal(keysOf(groups).length, parents.length);
});

test('sous-fonctionnalités rattachées, état effectif lié au parent', () => {
  const values = normalizeAppSpaceFunctionalities({ geolocation_verification: false, geolocation_verification_pointage: true });
  const gps = groupFunctionalities(APP_SPACE_FUNCTIONALITIES, values).flatMap((g) => g.items).find((f) => f.key === 'geolocation_verification');
  assert.deepEqual(gps.children.map((c) => c.key), ['geolocation_verification_pointage', 'geolocation_verification_maintenance', 'geolocation_verification_mobi']);
  assert.equal(gps.children[0].effectiveOn, false, 'parent coupé : écran inactif');
});

test('recherche (accents ignorés, sous-fonctionnalités comprises) et filtre d’état', () => {
  const values = normalizeAppSpaceFunctionalities({});
  assert.deepEqual(keysOf(groupFunctionalities(APP_SPACE_FUNCTIONALITIES, values, { query: 'cloture' })), ['cloture-caisse']);
  assert.ok(keysOf(groupFunctionalities(APP_SPACE_FUNCTIONALITIES, values, { query: 'GPS · Terminaux MOBI' })).includes('geolocation_verification'));
  const off = keysOf(groupFunctionalities(APP_SPACE_FUNCTIONALITIES, values, { status: 'off' }));
  const on = keysOf(groupFunctionalities(APP_SPACE_FUNCTIONALITIES, values, { status: 'on' }));
  assert.ok(off.includes('geolocation_verification'), 'désactivée par défaut');
  assert.equal(on.length + off.length, parents.length);
  assert.deepEqual(functionalityCounts(APP_SPACE_FUNCTIONALITIES, values), { total: parents.length, active: on.length });
});
