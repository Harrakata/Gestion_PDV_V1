import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';

register('./_aliasLoader.mjs', import.meta.url);
const { EXPLOITATION_MENU_PERMISSIONS } = await import('../../src/lib/exploitationProfiles.js');
const {
  clampToPlafond, isAllowedLevel, isSuperUserProfile, keyAbovePlafond, maxLevelOf, normalizePlafond, plafondValue,
} = await import('../../src/features/superUtilisateurs/superUtilisateursModel.js');

const plafond = normalizePlafond({ plafond: { parametres: 'read', 'chiffres-daffaires.rapport-bi': 'none', tickets: 'write', bidon: 'tout' } });

test('plafond : clés limitées seulement, un sous-onglet ne dépasse pas son onglet', () => {
  assert.deepEqual(plafond, { parametres: 'read', 'chiffres-daffaires.rapport-bi': 'none' });
  assert.equal(maxLevelOf('parametres.sms', plafond), 'read');
  assert.equal(maxLevelOf('chiffres-daffaires', plafond), 'write');
  assert.equal(maxLevelOf('chiffres-daffaires.rapport-bi.r1', plafond), 'none');
  assert.equal(isAllowedLevel('write', 'parametres', plafond), false);
  assert.equal(isAllowedLevel('read', 'parametres.langue', plafond), true);
  assert.deepEqual(plafondValue({ parametres: 'read', tickets: 'write' }), { plafond: { parametres: 'read' } });
});

test('plafond : droits ramenés au plafond, dépassement signalé', () => {
  const rights = { parametres: 'write', 'parametres.sms': 'write', tickets: 'write', 'chiffres-daffaires.rapport-bi': 'read' };
  assert.deepEqual(clampToPlafond(rights, plafond), { parametres: 'read', 'parametres.sms': 'read', tickets: 'write', 'chiffres-daffaires.rapport-bi': 'none' });
  assert.equal(keyAbovePlafond(rights, plafond), 'parametres');
  assert.equal(keyAbovePlafond(clampToPlafond(rights, plafond), plafond), null);
  assert.equal(clampToPlafond(rights, {}), rights, 'sans plafond : inchangé');
  assert.equal(isSuperUserProfile({ super_utilisateur: true }), true);
  assert.equal(isSuperUserProfile({}), false);
});

test('accès total imposé par la base : mêmes menus que l’application', () => {
  const sql = fs.readFileSync(path.resolve(import.meta.dirname, '../../supabase/migrations/202612091200_super_utilisateurs.sql'), 'utf8');
  const literal = sql.match(/SELECT '(\{"tableau-de-bord"[^']+\})'::jsonb/)[1];
  assert.deepEqual(Object.keys(JSON.parse(literal)).sort(), EXPLOITATION_MENU_PERMISSIONS.map(({ path: menu }) => menu).sort(),
    'menu ajouté à EXPLOITATION_MENU_PERMISSIONS : l’ajouter à public.droits_super_utilisateur()');
});
