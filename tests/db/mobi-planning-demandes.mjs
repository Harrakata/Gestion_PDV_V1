// Demandes de modification du planning MOBI, exécutées sur un vrai PostgreSQL (PGlite) :
// circuit chef d'agence puis Exploitation, application au planning, refus et contrôles.
//
//   npm install --no-save @electric-sql/pglite && node --test tests/db/mobi-planning-demandes.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const root = path.resolve(import.meta.dirname, '../..');
const read = (name) => fs.readFileSync(path.join(root, 'supabase/migrations', name), 'utf8');
const maintenance = read('202612011200_mobi_maintenance.sql');
const demandes = read('202612071200_mobi_planning_demandes.sql');

// Structure minimale de database_setup.md (terminaux_mobi, points_vente_mobi).
const SCHEMA = `
create role authenticated;
create schema auth;
create function auth.role() returns text language sql stable as $$ select 'authenticated' $$;
create table terminaux_mobi (id bigserial primary key, reference text unique not null, modele text not null, imei1 text unique not null, imei2 text,
  "dateMiseEnService" date not null, statut text not null default 'Actif', created_at timestamptz default now(), updated_at timestamptz default now());
create table points_vente_mobi (id bigserial primary key, "pointVenteUid" text not null, "codePointVente" text not null, region text not null, "agenceNom" text not null,
  "agenceCodePDV" text, "terminalReference" text not null, "terminalModele" text, "guichetiereMatricule" text not null, "guichetiereNom" text,
  "dateDebutValidite" date not null, "dateFinValidite" date, statut text not null default 'Actif', created_at timestamptz default now(), updated_at timestamptz default now());
`;

const open = async () => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(maintenance);
  await db.exec(demandes);
  await db.exec(`insert into mobi_planning (id, date_prevue, creneau, point_vente_uid, code_point_vente, agence_nom, technicien_id) values
    (1, current_date + 2, 'matin', 'pv-1', 'PV-001', 'Gombe', '7'),
    (2, current_date + 5, 'matin', 'pv-1', 'PV-001', 'Gombe', '7')`);
  const call = (payload) => db.query('select public.mobi_demande_traiter($1::jsonb) r', [JSON.stringify(payload)]).then((res) => res.rows[0].r);
  const one = async (sql) => (await db.query(sql)).rows[0];
  const demande = (planningId, type, souhaitee = null) => db.query(
    `insert into mobi_planning_demandes (mobi_planning_id, technicien_id, date_prevue, creneau, type_demande, date_souhaitee, motif, agence_nom)
     select id, technicien_id, date_prevue, creneau, $2, $3::date, 'Motif', agence_nom from mobi_planning where id = $1 returning id`,
    [planningId, type, souhaitee],
  ).then((res) => Number(res.rows[0].id));
  return { db, call, one, demande };
};

test('installation idempotente', async () => {
  const { db, one } = await open();
  await db.exec(demandes);
  assert.equal(Number((await one('select count(*) n from mobi_planning_demandes')).n), 0);
});

test('changement de date : chef puis Exploitation, intervention déplacée', async () => {
  const { call, one, demande } = await open();
  const id = await demande(1, 'changement_date', '2099-01-10');
  const chef = await call({ id, niveau: 'chef', approuver: true, auteur: 'Issa Koné' });
  assert.equal(chef.statut, 'En attente exploitation');
  assert.equal(chef.traitee_par_chef, 'Issa Koné');
  await assert.rejects(call({ id, niveau: 'chef', approuver: true }), /déjà été traitée/);
  const exploitation = await call({ id, niveau: 'exploitation', approuver: true, auteur: 'Awa Diallo' });
  assert.equal(exploitation.statut, 'Approuvée');
  assert.match(exploitation.commentaire_exploitation, /10\/01\/2099/);
  assert.deepEqual(await one("select to_char(date_prevue, 'YYYY-MM-DD') d, statut, maj_par_nom from mobi_planning where id = 1"), { d: '2099-01-10', statut: 'planifiee', maj_par_nom: 'Awa Diallo' });
});

test('indisponibilité validée : intervention annulée ; refus : planning inchangé', async () => {
  const { call, one, demande } = await open();
  const id = await demande(1, 'indisponibilite');
  await assert.rejects(call({ id, niveau: 'exploitation', approuver: true }), /n'attend pas l'Exploitation/);
  await call({ id, niveau: 'chef', approuver: true });
  await call({ id, niveau: 'exploitation', approuver: true });
  assert.equal((await one('select statut from mobi_planning where id = 1')).statut, 'annulee');

  const refusee = await demande(2, 'indisponibilite');
  assert.equal((await call({ id: refusee, niveau: 'chef', approuver: false })).statut, "Refusée par le chef d'agence");
  assert.equal((await one('select statut from mobi_planning where id = 2')).statut, 'planifiee');
});

test('contrôles : une demande en cours par intervention, date déjà prise, intervention réalisée', async () => {
  const { db, call, demande } = await open();
  const id = await demande(1, 'changement_date', null).catch((error) => error);
  assert.match(String(id.message), /date_check/, 'changement de date sans date souhaitée');
  const premiere = await demande(1, 'indisponibilite');
  await assert.rejects(demande(1, 'indisponibilite'), /duplicate key|unique/);

  // Date souhaitée déjà prise par une autre intervention du même point de vente.
  const prise = await demande(2, 'changement_date', null).catch(() => null);
  assert.equal(prise, null);
  await call({ id: premiere, niveau: 'chef', approuver: true });
  await db.exec("update mobi_planning_demandes set type_demande = 'changement_date', date_souhaitee = (select date_prevue from mobi_planning where id = 2) where id = " + premiere);
  await assert.rejects(call({ id: premiere, niveau: 'exploitation', approuver: true }), /déjà une intervention planifiée/);

  await db.exec("update mobi_planning set statut = 'realisee' where id = 1");
  await assert.rejects(call({ id: premiere, niveau: 'exploitation', approuver: true }), /n'est plus planifiée/);
  await assert.rejects(call({ id: 999, niveau: 'chef', approuver: true }), /introuvable/);
  await assert.rejects(call({ id: premiere, niveau: 'directeur', approuver: true }), /Niveau/);
});
