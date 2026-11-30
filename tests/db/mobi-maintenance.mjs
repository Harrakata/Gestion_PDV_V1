// Maintenance des terminaux MOBI, exécutée sur un vrai PostgreSQL (PGlite) : remplacement de
// terminal (versions du point de vente, stock défectueux), refus, réparation à l'atelier.
//
//   npm install --no-save @electric-sql/pglite && node --test tests/db/mobi-maintenance.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const root = path.resolve(import.meta.dirname, '../..');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/202612011200_mobi_maintenance.sql'), 'utf8');

// Structure de database_setup.md (terminaux_mobi, points_vente_mobi).
const SCHEMA = `
create role authenticated;
create schema auth;
create function auth.role() returns text language sql stable as $$ select 'authenticated' $$;
create table terminaux_mobi (id bigserial primary key, reference text unique not null, modele text not null, imei1 text unique not null, imei2 text,
  "dateMiseEnService" date not null, statut text not null default 'Actif' check (statut in ('Actif', 'Inactif')), created_at timestamptz default now(), updated_at timestamptz default now());
create table points_vente_mobi (id bigserial primary key, "pointVenteUid" text not null, "codePointVente" text not null, region text not null, "agenceNom" text not null,
  "agenceCodePDV" text, "terminalReference" text not null, "terminalModele" text, "guichetiereMatricule" text not null, "guichetiereNom" text,
  "dateDebutValidite" date not null, "dateFinValidite" date, statut text not null default 'Actif' check (statut in ('Actif', 'Inactif')),
  created_at timestamptz default now(), updated_at timestamptz default now());
create unique index uniq_points_vente_mobi_actif_terminal on points_vente_mobi ("terminalReference") where statut = 'Actif';
insert into terminaux_mobi (reference, modele, imei1, "dateMiseEnService", statut) values
  ('MOB-1', 'Sunmi V2', '111', '2026-01-01', 'Actif'), ('MOB-2', 'Sunmi V2', '222', '2026-01-01', 'Actif'),
  ('MOB-3', 'Sunmi V2', '333', '2026-01-01', 'Inactif'), ('MOB-4', 'Sunmi V2', '444', '2026-01-01', 'Actif');
insert into points_vente_mobi ("pointVenteUid", "codePointVente", region, "agenceNom", "agenceCodePDV", "terminalReference", "terminalModele", "guichetiereMatricule", "guichetiereNom", "dateDebutValidite", statut) values
  ('pv-1', 'PV-001', 'Nord', 'Gombe', '001', 'MOB-1', 'Sunmi V2', 'G-1', 'Fanta Keita', current_date - 30, 'Actif'),
  ('pv-2', 'PV-002', 'Nord', 'Gombe', '001', 'MOB-4', 'Sunmi V2', 'G-2', 'Awa Diallo', current_date, 'Actif');
`;

const SIGNATURE = 'data:image/png;base64,iVBORw0KGgo=';
const open = async () => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(migration);
  const call = (fn, payload) => db.query(`select public.${fn}($1::jsonb) r`, [JSON.stringify(payload)]).then((res) => res.rows[0].r);
  const one = async (sql) => (await db.query(sql)).rows[0];
  const all = async (sql) => (await db.query(sql)).rows;
  return { db, call, one, all };
};
const intervention = (extra = {}) => ({ type: 'curative', point_vente_uid: 'pv-1', code_panne: 'MP-02', signataire_role: 'guichetiere', signataire_nom: 'Fanta Keita', signature: SIGNATURE, signature_technicien: SIGNATURE, technicien_id: '7', technicien_nom: 'Ali Traoré', ...extra });

test('installation idempotente, codes de départ, état technique par défaut', async () => {
  const { db, one } = await open();
  await db.exec(migration);
  assert.equal(Number((await one("select count(*) n from mobi_codes where type = 'reparation'")).n), 2);
  assert.equal((await one("select etat_technique e from terminaux_mobi where reference = 'MOB-1'")).e, 'operationnel');
});

test('remplacement : nouvelle version du point de vente, ancien terminal au stock défectueux', async () => {
  const { call, all, one } = await open();
  const result = await call('mobi_enregistrer_intervention', intervention({ remplacer: true, nouveau_terminal_reference: 'mob-2' }));
  assert.equal(result.ancien_terminal, 'MOB-1');
  assert.equal(result.nouveau_terminal, 'MOB-2');
  const versions = await all(`select "terminalReference" t, statut, "dateFinValidite" = current_date - 1 as fin_veille, "dateDebutValidite" = current_date as debut_jour from points_vente_mobi where "pointVenteUid" = 'pv-1' order by id`);
  assert.deepEqual(versions, [
    { t: 'MOB-1', statut: 'Inactif', fin_veille: true, debut_jour: false },
    { t: 'MOB-2', statut: 'Actif', fin_veille: null, debut_jour: true },
  ]);
  assert.equal((await one("select etat_technique e from terminaux_mobi where reference = 'MOB-1'")).e, 'defectueux');
  const saved = await one('select terminal_reference, nouveau_terminal_reference, panne_libelle, remplacement from mobi_interventions');
  assert.deepEqual(saved, { terminal_reference: 'MOB-1', nouveau_terminal_reference: 'MOB-2', panne_libelle: 'Batterie défectueuse', remplacement: true });
});

test('remplacement le jour même du début de version : correction sur place', async () => {
  const { call, all } = await open();
  await call('mobi_enregistrer_intervention', intervention({ point_vente_uid: 'pv-2', remplacer: true, nouveau_terminal_reference: 'MOB-2' }));
  assert.deepEqual(await all(`select "terminalReference" t, statut from points_vente_mobi where "pointVenteUid" = 'pv-2'`), [{ t: 'MOB-2', statut: 'Actif' }]);
});

test('refus : terminal indisponible, curative sans panne, point de vente clôturé, signature absente', async () => {
  const { call, one } = await open();
  for (const [payload, message] of [
    [intervention({ remplacer: true, nouveau_terminal_reference: 'MOB-4' }), /pas disponible/], // déjà affecté
    [intervention({ remplacer: true, nouveau_terminal_reference: 'MOB-3' }), /pas disponible/], // inactif
    [intervention({ remplacer: true, nouveau_terminal_reference: 'MOB-1' }), /autre terminal/],
    [intervention({ remplacer: true, nouveau_terminal_reference: 'MOB-9' }), /introuvable/],
    [intervention({ code_panne: null }), /code de panne/],
    [intervention({ code_panne: 'XX' }), /inconnu/],
    [intervention({ point_vente_uid: 'pv-9' }), /introuvable ou clôturé/],
    [intervention({ signature: '' }), /check constraint|violates/],
    [intervention({ signature_technicien: null }), /technicien doit signer/],
  ]) {
    await assert.rejects(call('mobi_enregistrer_intervention', payload), message);
  }
  // Rien n'a changé.
  assert.equal(Number((await one('select count(*) n from mobi_interventions')).n), 0);
  assert.equal(Number((await one("select count(*) n from points_vente_mobi where statut = 'Actif'")).n), 2);
});

test('préventive sans remplacement : le terminal reste en place', async () => {
  const { call, one } = await open();
  await call('mobi_enregistrer_intervention', intervention({ type: 'preventive', code_panne: null, signataire_role: 'chef_agence', signataire_nom: 'Moussa Koné' }));
  assert.equal((await one("select etat_technique e from terminaux_mobi where reference = 'MOB-1'")).e, 'operationnel');
  assert.equal((await one("select \"terminalReference\" t from points_vente_mobi where \"pointVenteUid\" = 'pv-1' and statut = 'Actif'")).t, 'MOB-1');
});

test('atelier : réparé → stock disponible ; hors service → désactivé ; refus', async () => {
  const { call, one } = await open();
  await call('mobi_enregistrer_intervention', intervention({ remplacer: true, nouveau_terminal_reference: 'MOB-2' }));
  await assert.rejects(call('mobi_enregistrer_reparation', { terminal_reference: 'MOB-2', actions: ['MR-01'], resultat: 'repare' }), /pas au stock défectueux/);
  await assert.rejects(call('mobi_enregistrer_reparation', { terminal_reference: 'MOB-1', actions: [], resultat: 'repare' }), /au moins une action/);
  await assert.rejects(call('mobi_enregistrer_reparation', { terminal_reference: 'MOB-1', actions: ['ZZ'], resultat: 'repare' }), /inconnue/);
  await call('mobi_enregistrer_reparation', { terminal_reference: 'mob-1', diagnostic_code: 'MP-02', actions: ['MR-02', 'MR-01'], resultat: 'repare', acteur_nom: 'Atelier' });
  assert.deepEqual(await one("select etat_technique, statut from terminaux_mobi where reference = 'MOB-1'"), { etat_technique: 'operationnel', statut: 'Actif' });
  const repair = await one('select diagnostic_libelle, actions from mobi_reparations');
  assert.equal(repair.diagnostic_libelle, 'Batterie défectueuse');
  assert.deepEqual(repair.actions.map((action) => action.code), ['MR-01', 'MR-02']);

  // Le terminal réparé sert à un nouveau remplacement, puis part hors service.
  await call('mobi_enregistrer_intervention', intervention({ remplacer: true, nouveau_terminal_reference: 'MOB-1' }));
  await call('mobi_enregistrer_reparation', { terminal_reference: 'MOB-2', resultat: 'hors_service' });
  assert.deepEqual(await one("select etat_technique, statut from terminaux_mobi where reference = 'MOB-2'"), { etat_technique: 'hors_service', statut: 'Inactif' });
});

test('planification : réaliser depuis le planning, une seule fois, sur le bon point de vente', async () => {
  const { db, call, one } = await open();
  await db.exec(`insert into mobi_planning (date_prevue, creneau, point_vente_uid, technicien_id, technicien_nom) values
    (current_date, 'matin', 'pv-1', '7', 'Ali Traoré'), (current_date, 'matin', 'pv-2', '7', 'Ali Traoré')`);
  // Un point de vente n'a qu'une intervention planifiée par jour.
  await assert.rejects(db.exec("insert into mobi_planning (date_prevue, point_vente_uid, technicien_id) values (current_date, 'pv-1', '8')"), /duplicate key|unique/);
  await assert.rejects(call('mobi_enregistrer_intervention', intervention({ planning_id: 2 })), /autre point de vente/);
  await assert.rejects(call('mobi_enregistrer_intervention', intervention({ planning_id: 99 })), /planifiée introuvable/);
  const result = await call('mobi_enregistrer_intervention', intervention({ planning_id: 1 }));
  assert.deepEqual(await one('select statut, intervention_id, realisee_le is not null as datee from mobi_planning where id = 1'), { statut: 'realisee', intervention_id: Number(result.id), datee: true });
  assert.equal(Number((await one('select planning_id from mobi_interventions')).planning_id), 1);
  await assert.rejects(call('mobi_enregistrer_intervention', intervention({ planning_id: 1 })), /déjà réalisée ou annulée/);
  // Planning réalisé : le jour se libère pour une nouvelle planification.
  await db.exec("insert into mobi_planning (date_prevue, point_vente_uid, technicien_id) values (current_date, 'pv-1', '8')");
});
