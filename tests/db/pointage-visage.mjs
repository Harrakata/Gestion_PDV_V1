// Vérification du visage au pointage, sur un vrai PostgreSQL (PGlite) : colonnes, valeurs
// autorisées, idempotence de la migration.
//
//   npm install --no-save @electric-sql/pglite && node --test tests/db/pointage-visage.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const root = path.resolve(import.meta.dirname, '../..');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/202612041200_pointage_visage.sql'), 'utf8');

const setup = async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE public.pointages (
      id BIGSERIAL PRIMARY KEY, "guichetiereMatricule" TEXT, agence TEXT, date DATE, time TIMESTAMPTZ,
      "creneauIndex" INT, geo_refused BOOLEAN, geo_refused_at TIMESTAMPTZ
    );`);
  await db.exec(migration);
  return db;
};
const insert = (db, fields) => {
  const columns = Object.keys(fields);
  return db.query(
    `INSERT INTO public.pointages (${columns.map((column) => `"${column}"`).join(', ')}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING id`,
    Object.values(fields),
  );
};

test('migration idempotente ; les anciens pointages restent valides', async () => {
  const db = await setup();
  await db.exec(migration); // deuxième passage sans erreur
  await insert(db, { guichetiereMatricule: 'G1', agence: 'Gombe', date: '2026-12-01' });
  const { rows } = await db.query('SELECT visage_resultat, visage_statut FROM public.pointages');
  assert.deepEqual(rows, [{ visage_resultat: null, visage_statut: null }]);
});

test('résultats et statuts : seules les valeurs prévues sont acceptées', async () => {
  const db = await setup();
  for (const [visage_resultat, visage_statut] of [['reconnu', 'conforme'], ['non_reconnu', 'a_verifier'], ['indisponible', 'valide_chef'], ['non_reconnu', 'accepte'], ['non_reconnu', 'refuse']]) {
    await insert(db, { guichetiereMatricule: 'G1', date: '2026-12-01', visage_resultat, visage_statut });
  }
  await assert.rejects(() => insert(db, { guichetiereMatricule: 'G1', visage_resultat: 'peut-etre' }), /pointages_visage_resultat_check/);
  await assert.rejects(() => insert(db, { guichetiereMatricule: 'G1', visage_statut: 'ok' }), /pointages_visage_statut_check/);
});

test('décision du chef : seul un pointage encore « à vérifier » change', async () => {
  const db = await setup();
  const { rows: [{ id }] } = await insert(db, { guichetiereMatricule: 'G1', date: '2026-12-01', visage_resultat: 'non_reconnu', visage_statut: 'a_verifier' });
  const decide = () => db.query(
    `UPDATE public.pointages SET visage_statut = 'refuse', geo_refused = true, visage_decision_par = 'Issa', visage_decision_at = now()
     WHERE id = $1 AND visage_statut = 'a_verifier'`, [id]);
  assert.equal((await decide()).affectedRows, 1);
  assert.equal((await decide()).affectedRows, 0, 'déjà décidé : rien ne change');
  const { rows: [row] } = await db.query('SELECT visage_statut, geo_refused FROM public.pointages WHERE id = $1', [id]);
  assert.deepEqual(row, { visage_statut: 'refuse', geo_refused: true });
});
