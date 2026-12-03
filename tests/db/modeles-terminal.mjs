// Modèles de terminaux : fiche détaillée et rattachement des pièces et des modèles de sous-ensembles,
// exécuté sur un vrai PostgreSQL (PGlite) : reprise, cohérence, type de terminal suivi.
//
//   npm install --no-save @electric-sql/pglite && node --test tests/db/modeles-terminal.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const root = path.resolve(import.meta.dirname, '../..');
const read = (name) => fs.readFileSync(path.join(root, 'supabase/migrations', name), 'utf8');
const historique = read('202611201200_terminal_sous_ensembles_historique.sql');
const catalogue = read('202612101200_sous_ensembles_catalogue.sql');
const rattachements = read('202612121200_modeles_terminal_rattachements.sql');

const COLUMNS = ['imprimante', 'lecteur', 'ecran', 'afficheur', 'buc', 'carrosserie', 'alimentation', 'bouton_marche_arret', 'afficheur_terminal', 'circuit_afficheur_client', 'circuit_bac_uc', 'carte_mere_bac_uc', 'ssd']
  .map((type) => `${type}_reference text`).join(', ');
const SCHEMA = `
create role authenticated; create schema auth;
create function auth.role() returns text language sql stable as $$ select 'authenticated' $$;
create table agences (id bigserial primary key, nom text);
create table terminaux (id uuid primary key default gen_random_uuid(), reference text unique not null, type_terminal text default '2020', agence_id bigint, ${COLUMNS}, statut text default 'Actif', updated_at timestamptz default now());
create table terminaux_assembles (id bigserial primary key, reference text unique not null, terminal_id text, ${COLUMNS});
create table interventions_maintenance (id bigserial primary key, terminal_id uuid, sous_ensemble text, reference_remplacement text, equipement_remplace boolean, commentaire text, date_fin timestamptz, date_intervention timestamptz, created_at timestamptz default now());
-- Pièces en UUID (comme certaines bases clientes), modèles de sous-ensembles en entier.
create table pieces_sous_ensembles (id uuid primary key default gen_random_uuid(), nom text not null, reference text not null, sous_ensemble text, type_terminal text default 'tous');
create table modeles_sous_ensembles (id bigserial primary key, nom text not null, sous_ensemble text, type_terminal text default 'tous');
insert into pieces_sous_ensembles (nom, reference, sous_ensemble, type_terminal) values
  ('Tête', 'P-1', 'imprimante', 'tous'), ('Dalle', 'P-2', 'ecran', '2020'), ('Ancienne', 'P-3', 'ecran', '2010');
insert into modeles_sous_ensembles (nom, sous_ensemble, type_terminal) values ('HP', 'imprimante', 'tous'), ('Vieux', 'lecteur', '2031');
`;

const open = async () => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(historique);
  await db.exec(catalogue);
  // Deuxième modèle : 2031, sans écran.
  await db.exec(`insert into terminal_modeles (nom, type_terminal) values ('Compact 2031', '2031');
    insert into terminal_modele_sous_ensembles (modele_id, type_code) select m.id, t from terminal_modeles m, unnest(array['imprimante','lecteur']) t where m.nom = 'Compact 2031';`);
  await db.exec(rattachements);
  const all = async (sql) => (await db.query(sql)).rows;
  const one = async (sql) => (await db.query(sql)).rows[0];
  const id = async (nom) => (await one(`select id from terminal_modeles where nom = '${nom}'`)).id;
  return { db, all, one, id };
};
const linksOf = (all) => all(`select p.reference, m.nom from terminal_modele_pieces l join pieces_sous_ensembles p on p.id = l.piece_id join terminal_modeles m on m.id = l.modele_id order by 1, 2`);

test('installation idempotente, fiche du modèle, reprise sans changer le type', async () => {
  const { db, all, one } = await open();
  await db.exec(rattachements);
  await db.exec("update terminal_modeles set fabricant = 'Ingenico', reference_fabricant = 'X-20', photo_url = 'https://x/p.jpg' where nom = 'Standard 20XX'");
  assert.equal((await one("select fabricant from terminal_modeles where nom = 'Standard 20XX'")).fabricant, 'Ingenico');
  // « tous » : modèles qui portent le sous-ensemble ; « 2020 » : modèle 2020 ; « 2010 » : aucun.
  assert.deepEqual(await linksOf(all), [
    { reference: 'P-1', nom: 'Compact 2031' },
    { reference: 'P-1', nom: 'Standard 20XX' },
    { reference: 'P-2', nom: 'Standard 20XX' },
  ]);
  assert.deepEqual(await all("select m.nom from terminal_modele_modeles_se l join terminal_modeles m on m.id = l.modele_id join modeles_sous_ensembles s on s.id = l.modele_se_id where s.nom = 'Vieux'"), [{ nom: 'Compact 2031' }]);
  assert.deepEqual(await all('select reference, type_terminal from pieces_sous_ensembles order by 1'), [
    { reference: 'P-1', type_terminal: 'tous' }, { reference: 'P-2', type_terminal: '2020' }, { reference: 'P-3', type_terminal: '2010' },
  ]);
});

test('cohérence : modèle qui porte le sous-ensemble, sous-ensemble retiré, sous-ensemble changé', async () => {
  const { db, one, id } = await open();
  const compact = await id('Compact 2031');
  const standard = await id('Standard 20XX');
  // Compact 2031 ne porte pas d'écran.
  await assert.rejects(db.exec(`insert into terminal_modele_pieces (modele_id, piece_id) select ${compact}, id from pieces_sous_ensembles where reference = 'P-3'`), /ne porte pas le sous-ensemble « Écran »/);
  await db.exec(`insert into terminal_modele_pieces (modele_id, piece_id) select ${standard}, id from pieces_sous_ensembles where reference = 'P-3'`);
  // Retirer l'écran du modèle Standard : encore utilisé.
  await assert.rejects(db.exec(`delete from terminal_modele_sous_ensembles where modele_id = ${standard} and type_code = 'ecran'`), /encore utilisé par 2/);
  await db.exec(`delete from terminal_modele_sous_ensembles where modele_id = ${standard} and type_code = 'ssd'`);
  // La pièce P-1 (imprimante) est sur les deux modèles : écran refusé (Compact n'en porte pas).
  await assert.rejects(db.exec("update pieces_sous_ensembles set sous_ensemble = 'ecran' where reference = 'P-1'"), /ne porte pas le sous-ensemble « Écran »/);
  await db.exec("update pieces_sous_ensembles set sous_ensemble = 'lecteur', nom = 'Tête lecteur' where reference = 'P-1'");
  assert.equal((await one("select sous_ensemble from pieces_sous_ensembles where reference = 'P-1'")).sous_ensemble, 'lecteur');
  await assert.rejects(db.exec("update modeles_sous_ensembles set sous_ensemble = 'ecran' where nom = 'Vieux'"), /ne porte pas/);
});

test('type de terminal suivi, suppression du modèle et de la pièce', async () => {
  const { db, all, one, id } = await open();
  const compact = await id('Compact 2031');
  const standard = await id('Standard 20XX');
  const typeOf = async (ref) => (await one(`select type_terminal from pieces_sous_ensembles where reference = '${ref}'`)).type_terminal;
  // P-1 sur deux types → « tous » ; retiré de Compact → « 2020 ».
  await db.exec(`delete from terminal_modele_pieces where modele_id = ${compact} and piece_id = (select id from pieces_sous_ensembles where reference = 'P-1')`);
  assert.equal(await typeOf('P-1'), '2020');
  await db.exec(`insert into terminal_modele_pieces (modele_id, piece_id) select ${compact}, id from pieces_sous_ensembles where reference = 'P-1'`);
  assert.equal(await typeOf('P-1'), 'tous');
  // Type du modèle changé : ses pièces suivent.
  await db.exec(`update terminal_modeles set type_terminal = '2031' where id = ${standard}`);
  assert.equal(await typeOf('P-1'), '2031');
  assert.equal(await typeOf('P-2'), '2031');
  // Suppression du modèle (sans terminal) : ses rattachements partent avec lui.
  await db.exec(`delete from terminal_modeles where id = ${compact}`);
  assert.equal(Number((await one(`select count(*) n from terminal_modele_pieces where modele_id = ${compact}`)).n), 0);
  // Suppression d'une pièce : ses rattachements aussi.
  await db.exec("delete from pieces_sous_ensembles where reference = 'P-2'");
  assert.deepEqual(await linksOf(all), [{ reference: 'P-1', nom: 'Standard 20XX' }]);
});
