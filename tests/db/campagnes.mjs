// Campagnes d'interventions, exécutées sur un vrai PostgreSQL (PGlite) : lancement, planification
// dans les plannings 20XX et MOBI (avec leurs contraintes), clôture et annulation.
//
//   npm install --no-save @electric-sql/pglite && node --test tests/db/campagnes.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const root = path.resolve(import.meta.dirname, '../..');
const mobi = fs.readFileSync(path.join(root, 'supabase/migrations/202612011200_mobi_maintenance.sql'), 'utf8');
const campagnes = fs.readFileSync(path.join(root, 'supabase/migrations/202612021200_campagnes.sql'), 'utf8');
const interventionsSql = fs.readFileSync(path.join(root, 'supabase/migrations/202612031200_campagnes_interventions.sql'), 'utf8');

// Structure de database_setup.md (agences, techniciens, planning_maintenance, Mobi).
const SCHEMA = `
create role authenticated;
create schema auth;
create function auth.role() returns text language sql stable as $$ select 'authenticated' $$;
create table agences (id bigserial primary key, nom text, "codePDV" text, region text, secteur text, is_current boolean default true);
create table techniciens (id bigserial primary key, nom text, prenom text, matricule text);
create table planning_maintenance (id bigserial primary key, date_planification date not null, creneau text not null check (creneau in ('matin', 'apres_midi')),
  region text, agence_id bigint references agences(id), agence_nom text not null, technicien_id bigint references techniciens(id), technicien_label text not null,
  technicien_matricule text, notes text, statut text not null default 'planifiee' check (statut in ('planifiee', 'annulee')), created_at timestamptz default now(), updated_at timestamptz default now());
create unique index uniq_planning_maintenance_agence_creneau on planning_maintenance (date_planification, creneau, agence_id) where statut = 'planifiee';
create unique index uniq_planning_maintenance_technicien_creneau on planning_maintenance (date_planification, creneau, technicien_id) where statut = 'planifiee';
create table terminaux_mobi (id bigserial primary key, reference text unique not null, modele text not null, imei1 text unique not null, "dateMiseEnService" date not null, statut text not null default 'Actif');
create table points_vente_mobi (id bigserial primary key, "pointVenteUid" text not null, "codePointVente" text not null, region text not null, "agenceNom" text not null,
  "agenceCodePDV" text, "terminalReference" text not null, "terminalModele" text, "guichetiereMatricule" text not null, "guichetiereNom" text,
  "dateDebutValidite" date not null, "dateFinValidite" date, statut text not null default 'Actif');
insert into agences (nom, "codePDV", region, secteur) values ('Gombe', '001', 'Nord', 'S1'), ('Limete', '002', 'Nord', 'S1');
insert into techniciens (nom, prenom) values ('Traoré', 'Ali'), ('Sow', 'Binta');
insert into terminaux_mobi (reference, modele, imei1, "dateMiseEnService") values ('MOB-1', 'Sunmi', '1', '2026-01-01');
insert into points_vente_mobi ("pointVenteUid", "codePointVente", region, "agenceNom", "agenceCodePDV", "terminalReference", "guichetiereMatricule", "dateDebutValidite")
  values ('pv-1', 'PV-001', 'Nord', 'Gombe', '001', 'MOB-1', 'G-1', current_date - 30);
`;

const open = async () => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(mobi);
  await db.exec(campagnes);
  await db.exec(interventionsSql);
  const id = (await db.query(`insert into campagnes (nom, date_debut, date_fin, cibles, nb_interventions, periodicite, mode_planification)
    values ('Préventive T1', current_date, current_date + 60, array['20xx', 'mobi'], 1, 'mois', 'exploitation') returning id`)).rows[0].id;
  const call = (sql, params) => db.query(sql, params).then((res) => res.rows[0]?.r);
  const rpc = (fn, payload) => call(`select public.${fn}($1::jsonb) r`, [JSON.stringify(payload)]);
  const one = async (sql) => (await db.query(sql)).rows[0];
  return { db, id, rpc, call, one };
};
const echeances = (extra = {}) => [
  { cible: '20xx', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', region: 'Nord', periode_debut: 'X', periode_fin: 'Y', rang: 1, technicien_id: '1', technicien_nom: 'Ali Traoré', ...extra },
  { cible: '20xx', agence_code: '002', agence_id: '2', agence_nom: 'Limete', region: 'Nord', periode_debut: 'X', periode_fin: 'Y', rang: 1, technicien_id: '1', ...extra },
  { cible: 'mobi', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', region: 'Nord', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', periode_debut: 'X', periode_fin: 'Y', rang: 1, technicien_id: '2', ...extra },
];
const days = (one) => one('select (current_date)::text d0, (current_date + 1)::text d1, (current_date + 2)::text d2, (current_date + 29)::text d29, (current_date + 45)::text d45, (current_date + 61)::text d61');

test('lancer : échéances créées, une seule fois, dans la période', async () => {
  const { db, id, rpc, one } = await open();
  await db.exec(campagnes); // idempotente
  const d = await days(one);
  await assert.rejects(rpc('campagne_lancer', { campagne_id: id, echeances: [] }), /Aucune intervention/);
  await assert.rejects(rpc('campagne_lancer', { campagne_id: id, echeances: echeances({ periode_debut: d.d0, periode_fin: '2099-01-01' }) }), /hors de la période/);
  assert.equal((await rpc('campagne_lancer', { campagne_id: id, echeances: echeances({ periode_debut: d.d0, periode_fin: d.d29 }), auteur: 'Awa' })).echeances, 3);
  assert.deepEqual(await one(`select statut, lancee_le is not null as lancee, maj_par_nom from campagnes where id = '${id}'`), { statut: 'lancee', lancee: true, maj_par_nom: 'Awa' });
  await assert.rejects(rpc('campagne_lancer', { campagne_id: id, echeances: echeances({ periode_debut: d.d0, periode_fin: d.d29 }) }), /déjà lancée/);
});

test('planifier : lignes des plannings 20XX et MOBI, contraintes et contrôles', async () => {
  const { db, id, rpc, one } = await open();
  const d = await days(one);
  await rpc('campagne_lancer', { campagne_id: id, echeances: echeances({ periode_debut: d.d0, periode_fin: d.d29 }) });
  const [a, b, m] = (await db.query('select id from campagne_echeances order by id')).rows.map((row) => Number(row.id));
  // Hors période, date passée, sans technicien : refusés, rien n'est créé.
  await assert.rejects(rpc('campagne_planifier', { campagne_id: id, lignes: [{ echeance_id: a, date: '2099-01-01', creneau: 'matin', technicien_id: '1' }] }), /hors de la période/);
  await assert.rejects(rpc('campagne_planifier', { campagne_id: id, lignes: [{ echeance_id: a, date: d.d1, creneau: 'matin' }] }), /technicien/);
  // Conflit 20XX : même technicien, même créneau → tout est annulé (y compris la ligne valide).
  await assert.rejects(rpc('campagne_planifier', { campagne_id: id, lignes: [
    { echeance_id: a, date: d.d1, creneau: 'matin', technicien_id: '1', technicien_nom: 'Ali Traoré' },
    { echeance_id: b, date: d.d1, creneau: 'matin', technicien_id: '1', technicien_nom: 'Ali Traoré' },
  ] }), /duplicate key|unique/);
  assert.equal(Number((await one('select count(*) n from planning_maintenance')).n), 0);

  const result = await rpc('campagne_planifier', { campagne_id: id, auteur: 'Awa', lignes: [
    { echeance_id: a, date: d.d1, creneau: 'matin', technicien_id: '1', technicien_nom: 'Ali Traoré' },
    { echeance_id: b, date: d.d1, creneau: 'apres_midi', technicien_id: '1', technicien_nom: 'Ali Traoré' },
    { echeance_id: m, date: d.d2, creneau: 'matin', technicien_id: '2', technicien_nom: 'Binta Sow' },
  ] });
  assert.equal(result.planifiees, 3);
  assert.deepEqual(await one(`select count(*)::int n, min(notes) notes from planning_maintenance where campagne_id = '${id}'`), { n: 2, notes: 'Campagne : Préventive T1' });
  assert.deepEqual(await one(`select terminal_reference, technicien_id, type from mobi_planning where campagne_id = '${id}'`), { terminal_reference: 'MOB-1', technicien_id: '2', type: 'preventive' });
  assert.equal(Number((await one("select count(*) n from campagne_echeances where statut = 'planifiee' and planning_ref is not null")).n), 3);
  await assert.rejects(rpc('campagne_planifier', { campagne_id: id, lignes: [{ echeance_id: a, date: d.d2, creneau: 'matin', technicien_id: '1' }] }), /déjà planifiée/);
});

test('planifier après la période : permis jusqu’à la fin de la campagne (période trop courte)', async () => {
  const { db, id, rpc, one } = await open();
  await db.exec(interventionsSql); // idempotente
  const d = await days(one);
  // Période d'un jour (ancien découpage) ; la campagne court 60 jours.
  await rpc('campagne_lancer', { campagne_id: id, echeances: echeances({ periode_debut: d.d0, periode_fin: d.d0 }) });
  const [a, b] = (await db.query('select id from campagne_echeances order by id')).rows.map((row) => Number(row.id));
  await assert.rejects(rpc('campagne_planifier', { campagne_id: id, lignes: [{ echeance_id: a, date: d.d61, creneau: 'matin', technicien_id: '1' }] }), /hors de la période/);
  const result = await rpc('campagne_planifier', { campagne_id: id, lignes: [
    { echeance_id: a, date: d.d29, creneau: 'matin', technicien_id: '1', technicien_nom: 'Ali Traoré' },
    { echeance_id: b, date: d.d45, creneau: 'matin', technicien_id: '1', technicien_nom: 'Ali Traoré' },
  ] });
  assert.equal(result.planifiees, 2);
  assert.deepEqual((await db.query(`select date_planification::text d from planning_maintenance where campagne_id = '${id}' order by 1`)).rows.map((row) => row.d), [d.d29, d.d45]);
});

test('agir sur une intervention : modifier, déplanifier, annuler, rétablir', async () => {
  const { db, id, rpc, one } = await open();
  const d = await days(one);
  await rpc('campagne_lancer', { campagne_id: id, echeances: echeances({ periode_debut: d.d0, periode_fin: d.d29 }) });
  const [a, b, m] = (await db.query('select id from campagne_echeances order by id')).rows.map((row) => Number(row.id));
  await rpc('campagne_planifier', { campagne_id: id, lignes: [
    { echeance_id: a, date: d.d1, creneau: 'matin', technicien_id: '1', technicien_nom: 'Ali Traoré' },
    { echeance_id: m, date: d.d2, creneau: 'matin', technicien_id: '2', technicien_nom: 'Binta Sow' },
  ] });
  const act = (payload) => rpc('campagne_intervention', payload);
  const statutOf = async (e) => (await one(`select statut from campagne_echeances where id = ${e}`)).statut;

  // Modifier (20XX) : le planning lié suit ; contrôles de date et de technicien.
  await assert.rejects(act({ echeance_id: b, action: 'modifier', date: d.d2, technicien_id: '1' }), /non planifiée/);
  await assert.rejects(act({ echeance_id: a, action: 'modifier', date: d.d61, technicien_id: '1' }), /hors de la période/);
  await assert.rejects(act({ echeance_id: a, action: 'modifier', date: d.d2, creneau: 'matin' }), /technicien/);
  await act({ echeance_id: a, action: 'modifier', date: d.d45, creneau: 'apres_midi', technicien_id: '2', technicien_nom: 'Binta Sow' });
  assert.deepEqual(await one(`select date_planification::text d, creneau, technicien_id::text t, technicien_label l from planning_maintenance where campagne_id = '${id}'`),
    { d: d.d45, creneau: 'apres_midi', t: '2', l: 'Binta Sow' });
  assert.deepEqual(await one(`select technicien_id, technicien_nom from campagne_echeances where id = ${a}`), { technicien_id: '2', technicien_nom: 'Binta Sow' });

  // Modifier (MOBI), puis réalisée : plus modifiable ni annulable.
  await act({ echeance_id: m, action: 'modifier', date: d.d29, creneau: 'matin', technicien_id: '2', technicien_nom: 'Binta Sow', auteur: 'Awa' });
  assert.equal((await one(`select date_prevue::text d from mobi_planning where campagne_id = '${id}'`)).d, d.d29);
  await db.exec(`update mobi_planning set statut = 'realisee' where campagne_id = '${id}'`);
  await assert.rejects(act({ echeance_id: m, action: 'annuler' }), /déjà réalisée/);

  // Déplanifier : planning annulé, intervention de nouveau à planifier.
  await act({ echeance_id: a, action: 'deplanifier' });
  assert.equal(await statutOf(a), 'a_planifier');
  assert.equal((await one(`select statut from planning_maintenance where campagne_id = '${id}'`)).statut, 'annulee');
  // Annuler (à planifier), puis rétablir.
  await act({ echeance_id: a, action: 'annuler' });
  assert.equal(await statutOf(a), 'annulee');
  await assert.rejects(act({ echeance_id: a, action: 'annuler' }), /déjà annulée/);
  await act({ echeance_id: a, action: 'retablir' });
  assert.equal(await statutOf(a), 'a_planifier');
  // Annuler une intervention planifiée : son planning est annulé.
  await rpc('campagne_planifier', { campagne_id: id, lignes: [{ echeance_id: b, date: d.d1, creneau: 'matin', technicien_id: '1', technicien_nom: 'Ali Traoré' }] });
  await act({ echeance_id: b, action: 'annuler' });
  assert.equal(await statutOf(b), 'annulee');
  assert.equal(Number((await one(`select count(*) n from planning_maintenance where campagne_id = '${id}' and statut = 'planifiee'`)).n), 0);
  // Campagne clôturée : plus d'action.
  await db.query(`select public.campagne_terminer('${id}', 'cloturer', 'Awa')`);
  await assert.rejects(act({ echeance_id: b, action: 'retablir' }), /campagne en cours/);
});

test('réparer les périodes trop courtes de l’ancien découpage', async () => {
  const { db, id, rpc, one } = await open();
  const d = await days(one);
  // Ancien découpage : un jour (d0), puis le mois (d1 → d29) ; campagne « par mois ».
  const old = [...echeances({ periode_debut: d.d0, periode_fin: d.d0 }), ...echeances({ periode_debut: d.d1, periode_fin: d.d29 })];
  await rpc('campagne_lancer', { campagne_id: id, echeances: old });
  await db.exec(interventionsSql);
  const periodes = (await db.query('select periode_debut::text a, periode_fin::text b, count(*)::int n from campagne_echeances group by 1, 2 order by 1')).rows;
  assert.deepEqual(periodes, [{ a: d.d0, b: d.d29, n: 3 }, { a: d.d1, b: d.d29, n: 3 }]);
  await db.exec(interventionsSql); // rejouable : rien ne change
  assert.equal(Number((await one(`select count(*) n from campagne_echeances where periode_fin = '${d.d29}'`)).n), 6);
});

test('clôturer et annuler', async () => {
  const { id, rpc, call, one, db } = await open();
  const d = await days(one);
  await rpc('campagne_lancer', { campagne_id: id, echeances: echeances({ periode_debut: d.d0, periode_fin: d.d29 }) });
  await rpc('campagne_planifier', { campagne_id: id, lignes: [
    { echeance_id: 1, date: d.d1, creneau: 'matin', technicien_id: '1' },
    { echeance_id: 3, date: d.d2, creneau: 'matin', technicien_id: '2' },
  ] });
  await call(`select public.campagne_terminer('${id}', 'annuler', 'Awa') r`);
  assert.equal((await one(`select statut from campagnes where id = '${id}'`)).statut, 'annulee');
  assert.equal((await one('select statut from planning_maintenance')).statut, 'annulee');
  assert.equal((await one('select statut from mobi_planning')).statut, 'annulee');
  assert.equal((await one('select statut from campagne_echeances where id = 2')).statut, 'annulee');
  await assert.rejects(call(`select public.campagne_terminer('${id}', 'cloturer') r`), /déjà clôturée ou annulée/);

  // Clôturer une autre campagne : le planning reste, l'échéance non planifiée est abandonnée.
  const other = (await db.query(`insert into campagnes (nom, date_debut, date_fin, cibles, periodicite, mode_planification) values ('B', current_date, current_date + 10, array['mobi'], 'mois', 'technicien') returning id`)).rows[0].id;
  await assert.rejects(rpc('campagne_lancer', { campagne_id: other, echeances: echeances({ periode_debut: d.d0, periode_fin: d.d0 }) }), /hors des cibles/);
  await call(`select public.campagne_terminer('${other}', 'cloturer') r`);
  assert.equal((await one(`select statut from campagnes where id = '${other}'`)).statut, 'cloturee');
});
