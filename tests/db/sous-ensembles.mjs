// Catalogue des sous-ensembles et modèles de terminaux (étape 1 : extension), exécuté sur un vrai
// PostgreSQL (PGlite) : reprise des données, synchronisation dans les deux sens, historique.
//
//   npm install --no-save @electric-sql/pglite && node --test tests/db/sous-ensembles.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const root = path.resolve(import.meta.dirname, '../..');
const read = (name) => fs.readFileSync(path.join(root, 'supabase/migrations', name), 'utf8');
const historique = read('202611201200_terminal_sous_ensembles_historique.sql');
const catalogue = read('202612101200_sous_ensembles_catalogue.sql');

const COLUMNS = ['imprimante', 'lecteur', 'ecran', 'afficheur', 'buc', 'carrosserie', 'alimentation', 'bouton_marche_arret', 'afficheur_terminal', 'circuit_afficheur_client', 'circuit_bac_uc', 'carte_mere_bac_uc', 'ssd']
  .map((type) => `${type}_reference text`).join(', ');
const SCHEMA = `
create role authenticated; create schema auth;
create function auth.role() returns text language sql stable as $$ select 'authenticated' $$;
create table agences (id bigserial primary key, nom text);
-- Identifiant UUID côté parc (comme certaines bases clientes), entier côté stock.
create table terminaux (id uuid primary key default gen_random_uuid(), reference text unique not null, type_terminal text default '2020', agence_id bigint, ${COLUMNS}, statut text default 'Actif', updated_at timestamptz default now());
create table terminaux_assembles (id bigserial primary key, reference text unique not null, terminal_id text, ${COLUMNS});
create table interventions_maintenance (id bigserial primary key, terminal_id uuid, sous_ensemble text, reference_remplacement text, equipement_remplace boolean, commentaire text, date_fin timestamptz, date_intervention timestamptz, created_at timestamptz default now());
create table equipments_imprimantes (id bigserial primary key, reference text unique not null, modele text not null, marque text not null, statut text not null default 'Disponible', description text);
create table equipments_ssd (id bigserial primary key, reference text unique not null, modele text not null, marque text not null, statut text not null default 'Disponible', description text);
insert into terminaux (reference, imprimante_reference, ssd_reference) values ('T-1', 'IMP-1', 'SSD-1'), ('T-2', '', null);
insert into terminaux_assembles (reference, lecteur_reference) values ('S-1', 'LEC-9');
insert into equipments_imprimantes (reference, modele, marque, statut) values ('IMP-1', 'M', 'X', 'Installé'), ('IMP-2', 'M', 'X', 'Disponible');
`;

const open = async () => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(historique);
  await db.exec(catalogue);
  const all = async (sql) => (await db.query(sql)).rows;
  const one = async (sql) => (await db.query(sql)).rows[0];
  return { db, all, one };
};
const generic = (all, where = 'true') => all(`select origine, terminal_reference t, type_code, reference from terminal_sous_ensembles where ${where} order by origine, terminal_reference, type_code`);

test('installation idempotente, reprise des données actuelles', async () => {
  const { db, all, one } = await open();
  await db.exec(catalogue);
  assert.equal(Number((await one('select count(*) n from sous_ensemble_types')).n), 13);
  assert.equal(Number((await one("select count(*) n from terminal_modele_sous_ensembles s join terminal_modeles m on m.id = s.modele_id where m.nom = 'Standard 20XX'")).n), 13);
  assert.deepEqual(await generic(all), [
    { origine: 'parc', t: 'T-1', type_code: 'imprimante', reference: 'IMP-1' },
    { origine: 'parc', t: 'T-1', type_code: 'ssd', reference: 'SSD-1' },
    { origine: 'stock', t: 'S-1', type_code: 'lecteur', reference: 'LEC-9' },
  ]);
  assert.equal(Number((await one('select count(*) n from terminaux where modele_id is null')).n), 0);
  assert.deepEqual(await all("select type_code, reference, statut from equipements_sous_ensembles order by reference"), [
    { type_code: 'imprimante', reference: 'IMP-1', statut: 'Installé' },
    { type_code: 'imprimante', reference: 'IMP-2', statut: 'Disponible' },
  ]);
});

test('anciennes colonnes → structure générique (écrans actuels)', async () => {
  const { db, all, one } = await open();
  await db.exec("update terminaux set ecran_reference = 'ECR-1' where reference = 'T-1'");
  await db.exec("update terminaux set ssd_reference = null where reference = 'T-1'");
  assert.deepEqual((await generic(all, "terminal_reference = 'T-1' and origine = 'parc'")).map((row) => `${row.type_code}=${row.reference}`), ['ecran=ECR-1', 'imprimante=IMP-1']);
  await db.exec("insert into terminaux (reference, buc_reference) values ('T-3', 'BUC-3')");
  assert.equal((await one("select reference from terminal_sous_ensembles where terminal_reference = 'T-3'")).reference, 'BUC-3');
  assert.ok((await one("select modele_id from terminaux where reference = 'T-3'")).modele_id, 'modèle par défaut');
  await db.exec("delete from terminaux where reference = 'T-3'");
  assert.equal(Number((await one("select count(*) n from terminal_sous_ensembles where terminal_reference = 'T-3'")).n), 0);
});

test('structure générique → anciennes colonnes, historique journalisé une fois', async () => {
  const { db, one, all } = await open();
  await db.exec("insert into terminal_sous_ensembles (origine, terminal_id, terminal_reference, type_code, reference) select 'parc', id::text, 'T-2', 'lecteur', 'LEC-2' from terminaux where reference = 'T-2'");
  assert.equal((await one("select lecteur_reference r from terminaux where reference = 'T-2'")).r, 'LEC-2');
  await db.exec("update terminal_sous_ensembles set reference = 'LEC-3' where terminal_reference = 'T-2' and type_code = 'lecteur'");
  assert.equal((await one("select lecteur_reference r from terminaux where reference = 'T-2'")).r, 'LEC-3');
  // Stock (identifiant entier) : même synchronisation.
  await db.exec("update terminal_sous_ensembles set reference = 'LEC-10' where terminal_reference = 'S-1' and type_code = 'lecteur'");
  assert.equal((await one("select lecteur_reference r from terminaux_assembles where reference = 'S-1'")).r, 'LEC-10');
  const history = await all("select sous_ensemble, ancienne_reference a, nouvelle_reference n from terminal_sous_ensembles_historique where terminal_reference = 'T-2' order by id");
  assert.deepEqual(history, [{ sous_ensemble: 'lecteur_reference', a: null, n: 'LEC-2' }, { sous_ensemble: 'lecteur_reference', a: 'LEC-2', n: 'LEC-3' }]);
  await db.exec("delete from terminal_sous_ensembles where terminal_reference = 'T-2' and type_code = 'lecteur'");
  assert.equal((await one("select lecteur_reference r from terminaux where reference = 'T-2'")).r, null);
});

test('type ajouté au catalogue : sur un modèle, sur un terminal, avec historique', async () => {
  const { db, one, all } = await open();
  await db.exec("insert into sous_ensemble_types (code, libelle) values ('clavier', 'Clavier')");
  await db.exec("insert into terminal_modeles (nom) values ('20XX Clavier')");
  await db.exec("insert into terminal_modele_sous_ensembles (modele_id, type_code) select id, 'clavier' from terminal_modeles where nom = '20XX Clavier'");
  await db.exec("insert into terminal_sous_ensembles (origine, terminal_id, terminal_reference, type_code, reference) select 'parc', id::text, 'T-1', 'clavier', 'CLA-1' from terminaux where reference = 'T-1'");
  assert.deepEqual(await all("select sous_ensemble, nouvelle_reference n, type_changement from terminal_sous_ensembles_historique where sous_ensemble = 'clavier'"),
    [{ sous_ensemble: 'clavier', n: 'CLA-1', type_changement: 'configuration' }]);
  // Utilisé : non supprimable ; type d'origine : jamais supprimable.
  await assert.rejects(db.exec("delete from sous_ensemble_types where code = 'clavier'"), /foreign key|violates/i);
  await assert.rejects(db.exec("delete from sous_ensemble_types where code = 'ecran'"), /Type d'origine/);
  assert.equal((await one("select count(*) n from terminal_sous_ensembles where type_code = 'clavier'")).n, 1);
});

test('stock : anciennes tables ↔ stock générique', async () => {
  const { db, one } = await open();
  await db.exec("insert into equipments_imprimantes (reference, modele, marque) values ('IMP-3', 'M', 'X')");
  assert.equal((await one("select statut from equipements_sous_ensembles where reference = 'IMP-3'")).statut, 'Disponible');
  await db.exec("update equipements_sous_ensembles set statut = 'Installé' where reference = 'IMP-3'");
  assert.equal((await one("select statut from equipments_imprimantes where reference = 'IMP-3'")).statut, 'Installé');
  await db.exec("insert into equipements_sous_ensembles (type_code, reference, modele, marque) values ('ssd', 'SSD-9', 'S', 'Y')");
  assert.equal((await one("select modele from equipments_ssd where reference = 'SSD-9'")).modele, 'S');
  await db.exec("delete from equipments_ssd where reference = 'SSD-9'");
  assert.equal(Number((await one("select count(*) n from equipements_sous_ensembles where reference = 'SSD-9'")).n), 0);
  // Table d'origine absente (ici : lecteurs) : le stock générique fonctionne seul.
  await db.exec("insert into equipements_sous_ensembles (type_code, reference) values ('lecteur', 'LEC-50')");
  assert.equal(Number((await one("select count(*) n from equipements_sous_ensembles where reference = 'LEC-50'")).n), 1);
});
