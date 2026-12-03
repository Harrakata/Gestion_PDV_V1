import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPLOITATION_SPACE_KEY,
  countAccessLevels,
  countSpaceAccessLevels,
  createDefaultFormData,
  getTabAndDescendantKeys,
} from '../src/features/profils/profileModel.js';
import { fetchManagedSpaceUsers, fetchProfilesAndTemplates } from '../src/features/profils/profileRepository.js';

test('initialise un formulaire indépendant et des droits désactivés', () => {
  const first = createDefaultFormData();
  const second = createDefaultFormData();
  first.permissions[Object.keys(first.permissions)[0]] = 'write';
  assert.equal(countAccessLevels(second.permissions).allowedCount, 0);
});

test('compte les droits normalisés et cible les descendants exacts', () => {
  const keys = [{ key: 'etat' }, { key: 'etat.detail' }, { key: 'etat2' }];
  assert.deepEqual(getTabAndDescendantKeys(keys, 'etat'), ['etat', 'etat.detail']);
  const permissions = { [Object.keys(createDefaultFormData().permissions)[0]]: 'read' };
  const total = Object.keys(createDefaultFormData().permissions).length;
  assert.deepEqual(countSpaceAccessLevels(EXPLOITATION_SPACE_KEY, permissions), {
    writeCount: 0, readCount: 1, allowedCount: 1, totalCount: total,
  });
});

const createClient = (responses) => {
  const calls = [];
  const client = {
    from(table) {
      const call = { table };
      calls.push(call);
      const query = {
        select(columns) { call.columns = columns; return query; },
        order(column, options) { call.order = [column, options]; return query; },
        eq(column, value) { call.filter = [column, value]; return query; },
        then(resolve, reject) { return Promise.resolve(responses[table]).then(resolve, reject); },
      };
      return query;
    },
  };
  return { client, calls };
};

test('charge profils et modèles dans l’ordre attendu', async () => {
  const { client, calls } = createClient({
    profils_exploitation: { data: [{ id: 1 }], error: null },
    profil_utilisateur_templates: { data: [{ id: 2 }], error: null },
  });
  const result = await fetchProfilesAndTemplates(client);
  assert.equal(result[0].data[0].id, 1);
  assert.equal(result[1].data[0].id, 2);
  assert.deepEqual(calls.map(({ table, order }) => [table, order[0]]), [
    ['profils_exploitation', 'created_at'],
    ['profil_utilisateur_templates', 'nom'],
  ]);
});

test('applique le filtre actif et conserve les erreurs par espace', async () => {
  const failure = new Error('query failed');
  const { client, calls } = createClient({
    guichetieres: { data: [{ id: 1 }], error: null },
    techniciens: { data: null, error: failure },
  });
  const result = await fetchManagedSpaceUsers([
    { spaceKey: 'espace-guichetiere' },
    { spaceKey: 'espace-technicien' },
    { spaceKey: 'espace-inconnu' },
  ], client);
  assert.deepEqual(result.users, {
    'espace-guichetiere': [{ id: 1 }],
    'espace-technicien': [],
    'espace-inconnu': [],
  });
  assert.deepEqual(calls.find(({ table }) => table === 'guichetieres').filter, ['is_current', true]);
  assert.equal(result.errors[0].error, failure);
  assert.equal(result.errors[0].spaceKey, 'espace-technicien');
});

test('rapports Power BI : même total pour tous les profils, rapport supprimé ignoré', () => {
  const reportKeys = ['chiffres-daffaires.rapport-bi.fin', 'chiffres-daffaires.rapport-bi.com'];
  const withReports = countSpaceAccessLevels(EXPLOITATION_SPACE_KEY, {
    'chiffres-daffaires.rapport-bi.fin': 'write',
    'chiffres-daffaires.rapport-bi.supprime': 'write',
  }, reportKeys);
  const without = countSpaceAccessLevels(EXPLOITATION_SPACE_KEY, {}, reportKeys);
  assert.equal(withReports.totalCount, without.totalCount, 'même total, réglé ou non');
  assert.equal(withReports.writeCount, 1, 'le rapport supprimé ne compte pas');
  assert.equal(without.totalCount, Object.keys(createDefaultFormData().permissions).length + 2);
});

test('total : seulement les onglets que le client peut accorder (plafond)', () => {
  const all = countSpaceAccessLevels(EXPLOITATION_SPACE_KEY, {}, ['chiffres-daffaires.rapport-bi.fin']);
  const closed = new Set(['chiffres-daffaires', 'parametres']);
  const isGrantable = (key) => !closed.has(key.split('.')[0]);
  const limited = countSpaceAccessLevels(EXPLOITATION_SPACE_KEY, { parametres: 'write' }, ['chiffres-daffaires.rapport-bi.fin'], isGrantable);
  const keys = Object.keys(createDefaultFormData().permissions);
  const hidden = keys.filter((key) => closed.has(key.split('.')[0])).length + 1;
  assert.ok(hidden > 1);
  assert.equal(limited.totalCount, all.totalCount - hidden);
  assert.equal(limited.writeCount, 1, 'les droits du profil restent comptés');
});
