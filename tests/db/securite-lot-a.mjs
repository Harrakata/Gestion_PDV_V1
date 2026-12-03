// Règles de sécurité du lot A, exécutées sur un vrai PostgreSQL (PGlite), rôle par rôle : ce qui
// doit passer, ce qui doit être refusé. Structure reprise du dépôt ; aucune base réelle.
//
//   npm install --no-save @electric-sql/pglite && node --test tests/db/securite-lot-a.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { normalizeExploitationPermissions, EXPLOITATION_MENU_PERMISSIONS } from '../../src/lib/exploitationProfiles.js';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const root = path.resolve(import.meta.dirname, '../..');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/202611261200_securite_lot_a.sql'), 'utf8');
const rollback = fs.readFileSync(path.join(root, 'scripts/securite/lot-a-retour-arriere.sql'), 'utf8');

const SCHEMA = `
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
create table agences (id bigserial primary key, nom text, "codePDV" text, region text, secteur text, is_current boolean default true);
create table profils_exploitation (id bigserial primary key, nom text, prenom text, email text, telephone text, statut text default 'Actif', permissions jsonb default '{}', photo_url text, auth_user_id uuid, updated_at timestamptz default now());
create table profil_utilisateur_templates (id bigserial primary key, nom text);
create table chefs_agence (id bigserial primary key, matricule text, nom text, prenom text, email text, telephone text, mdp text, "agenceEnCharge" text, "codePDV" text, photo_url text, auth_user_id uuid, is_current boolean not null default true, valid_from timestamptz, valid_to timestamptz, updated_at timestamptz);
create table guichetieres (id uuid primary key default gen_random_uuid(), matricule text, "codePrepose" text, nom text, prenom text, email text, telephone text, "agenceAssigne" text, photo_url text, auth_user_id uuid, is_current boolean not null default true);
create table guichetiere_agence_history (id bigserial primary key, code_prepose text, agence_assignee text, valid_from date, valid_to date);
create table techniciens (id bigserial primary key, matricule text, nom text, prenom text, email text, telephone text, photo_url text, auth_user_id uuid);
create table chefs_secteur (id uuid primary key default gen_random_uuid(), matricule text, nom text, prenom text, email text, telephone text, "secteurEnCharge" text, photo_url text, auth_user_id uuid, is_current boolean not null default true);
create table validateurs_paiement_gain (id bigserial primary key, fonction text, nom text, prenom text, email text, telephone text, "regionAssignee" text, statut text default 'Actif', auth_user_id uuid, photo_url text);
create table paiement_gain_workflow_config (id bigserial primary key, ordre int default 1, "codeWorkflow" text, libelle text, "montantMin" numeric default 0, "montantMax" numeric, "requiresChefApproval" boolean default false, "requiresRegionalApproval" boolean default false, "requiresGeneralApproval" boolean default false, statut text default 'Actif');
create table demandes_paiement_gain (id bigserial primary key, "codeDemande" text, "montantGain" numeric(18,2) not null, "circuitValidation" text, "statutGlobal" text not null, "niveauValidationCourant" text not null, "chefAgenceId" bigint, "chefAgenceMatricule" text, "agenceOrigineNom" text, "directeurRegionalId" bigint, "directeurRegionalRegion" text, "directeurGeneralId" bigint, "photoPieceUrl" text, "agencePaiementNom" text, "agencePaiementCodePDV" text, "nomGagnant" text, "dateValidationChef" timestamptz, "dateValidationDirecteurRegional" timestamptz, "dateValidationDirecteurGeneral" timestamptz, "dateAutorisationExploitation" timestamptz, "datePaiementFinal" timestamptz, "commentaireDerniereAction" text, updated_at timestamptz default now());
create table paiement_gain_workflow_events (id bigserial primary key, "demandeId" bigint, "codeDemande" text, "actionType" text);
create table app_settings (id bigserial primary key, key text, value jsonb);
create table salaire_config_historique (id bigserial primary key, type text, is_current boolean, date_debut date, date_fin date);
create table objectifs_salaire (id bigserial primary key, level text, target_key text, target_value numeric, group_id uuid, target_distribution jsonb);
create table versements_guichetieres (id bigserial primary key, guichetiere_code text, date_versement date, montant numeric);
create function handle_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
create trigger handle_demandes before update on demandes_paiement_gain for each row execute function handle_updated_at();
create function change_guichetiere_agence(p_code text, p_agence text) returns void language plpgsql security definer as $$
begin update guichetieres set "agenceAssigne" = p_agence where "codePrepose" = p_code; insert into guichetiere_agence_history (code_prepose, agence_assignee) values (p_code, p_agence); end $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
-- Règles actuelles, très ouvertes.
alter table profils_exploitation enable row level security;
create policy ouvert on profils_exploitation for all using (true) with check (true);
alter table app_settings enable row level security;
create policy "Enable all for anon" on app_settings for all to anon using (true) with check (true);
create policy connectes on app_settings for all to authenticated using (true) with check (true);
`;

const uid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const ACCOUNTS = {
  admin: [1, 'admin@x.test'], lecteur: [2, 'lecteur@x.test'], autorise: [3, 'autorise@x.test'], chef: [11, 'chef@x.test'], chefPayeur: [12, 'payeur@x.test'], chefNonLie: [13, 'nonlie@x.test'],
  chefInactif: [14, 'inactif@x.test'], dr: [21, 'dr@x.test'], drSud: [22, 'drsud@x.test'], dg: [23, 'dg@x.test'], dgAutre: [24, 'dg2@x.test'], guichetiere: [31, 'gui@x.test'], nouvelle: [32, 'nouvelle@x.test'],
  technicien: [41, 'tech@x.test'], chefSecteur: [51, 'secteur@x.test'], inconnu: [99, 'inconnu@x.test'],
};
const WRITE = Object.fromEntries(EXPLOITATION_MENU_PERMISSIONS.map(({ path: menu }) => [menu, 'write']));
const READ = Object.fromEntries(EXPLOITATION_MENU_PERMISSIONS.map(({ path: menu }) => [menu, 'read']));
const SEED = `
insert into agences (nom, "codePDV", region, secteur) values ('Gombe', '001', 'Nord', 'S1'), ('Limete', '002', 'Nord', 'S1'), ('Matadi', '003', 'Sud', 'S2');
insert into profils_exploitation (nom, email, permissions, auth_user_id) values
  ('Admin', 'admin@x.test', '${JSON.stringify(WRITE)}', '${uid(1)}'), ('Lecteur', 'lecteur@x.test', '${JSON.stringify(READ)}', '${uid(2)}'),
  ('Autorise', 'autorise@x.test', '${JSON.stringify({ ...READ, 'autorisation-paiement-gain': 'write' })}', '${uid(3)}');
insert into chefs_agence (id, matricule, nom, email, "agenceEnCharge", "codePDV", auth_user_id, is_current) values
  (101, 'C1', 'Chef', 'chef@x.test', 'Gombe', '001', '${uid(11)}', true), (100, 'C1', 'Chef ancien', 'chef@x.test', 'Limete', '002', null, false),
  (102, 'C2', 'Payeur', 'payeur@x.test', 'Limete', '002', '${uid(12)}', true), (103, 'C3', 'NonLie', 'NonLie@x.test', 'Matadi', '003', null, true),
  (104, 'C4', 'Inactif', 'inactif@x.test', 'Gombe', '001', '${uid(14)}', true);
insert into guichetieres (matricule, "codePrepose", nom, email, "agenceAssigne", auth_user_id) values ('G1', 'P1', 'Gui', 'gui@x.test', 'Gombe', '${uid(31)}'), ('G2', 'P2', 'Nouvelle', 'Nouvelle@x.test', 'Limete', null), ('G3', 'P3', 'Loin', 'loin@x.test', 'Matadi', null);
insert into guichetiere_agence_history (code_prepose, agence_assignee) values ('P2', 'Gombe');
insert into techniciens (nom, email, auth_user_id) values ('Tech', 'tech@x.test', '${uid(41)}');
insert into chefs_secteur (nom, email, "secteurEnCharge", auth_user_id) values ('CS', 'secteur@x.test', 'S1', '${uid(51)}');
insert into validateurs_paiement_gain (id, fonction, nom, email, "regionAssignee", auth_user_id) values
  (21, 'Directeur régional', 'DR', 'dr@x.test', 'Nord', '${uid(21)}'), (22, 'Directeur régional', 'DRSud', 'drsud@x.test', 'Sud', '${uid(22)}'),
  (23, 'Directeur général', 'DG', 'dg@x.test', null, '${uid(23)}'), (24, 'Directeur général', 'DG2', 'dg2@x.test', null, '${uid(24)}');
insert into app_settings (key, value) values ('general', '{"a":1}'), ('profils_espaces_utilisateurs', '{"espace-chef-agence": {"104": {"statut": "Inactif"}, "101": {"statut": "Actif"}}}'), ('notification_settings', '{}');
insert into salaire_config_historique (type) values ('salaire');
insert into objectifs_salaire (level, target_key, target_value) values ('agence', 'Gombe', 10), ('agence', 'Limete', 10), ('region', 'Nord', 10), ('national', 'national', 10);
insert into versements_guichetieres (guichetiere_code, date_versement, montant) values ('P1', '2026-11-01', 100), ('P3', '2026-11-01', 100);
select setval('chefs_agence_id_seq', 500); select setval('validateurs_paiement_gain_id_seq', 500);
`;

const open = async (mode = 'enforce') => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(SEED);
  await db.exec(migration);
  if (mode === 'enforce') await db.exec("select app_security.set_mode('enforce')");

  /** Exécute comme le ferait l'API pour cet appelant. */
  const as = async (who, sql) => {
    const account = ACCOUNTS[who];
    const claims = account ? { sub: uid(account[0]), email: account[1], role: 'authenticated' } : { role: who };
    await db.exec(`begin; set local role ${account ? 'authenticated' : who}; select set_config('request.jwt.claims', '${JSON.stringify(claims)}', true)`);
    try {
      const result = await db.query(sql);
      await db.exec('commit');
      return result;
    } catch (error) {
      await db.exec('rollback');
      throw error;
    }
  };
  const ok = async (who, sql, label = sql) => {
    const result = await as(who, sql).catch((error) => assert.fail(`${who} devrait pouvoir : ${label}\n  → ${error.message}`));
    assert.ok(result.affectedRows >= 1 || result.rows.length, `${who} : aucune ligne touchée par ${label}`);
    return result;
  };
  const no = (who, sql, pattern = /Action non autorisée/) => assert.rejects(as(who, sql), (error) => {
    assert.match(error.message, pattern, `${who} ${sql}`);
    assert.equal(error.code, '42501');
    return true;
  }, `${who} ne devrait pas pouvoir : ${sql}`);
  const one = async (sql) => (await db.query(sql)).rows[0];
  return { db, as, ok, no, one };
};
const quote = (value) => (value === null ? 'null' : `'${String(value).replace(/'/g, "''")}'`);
const insert = (table, row) => `insert into ${table} (${Object.keys(row).map((key) => `"${key}"`).join(', ')}) values (${Object.values(row).map(quote).join(', ')}) returning id`;
const update = (table, row, where) => `update ${table} set ${Object.entries(row).map(([key, value]) => `"${key}" = ${quote(value)}`).join(', ')} where ${where}`;

const REGIONAL = { statutGlobal: 'En attente directeur régional', niveauValidationCourant: 'directeur_regional' };
const GENERAL = { statutGlobal: 'En attente directeur général', niveauValidationCourant: 'directeur_general' };
const EXPLOITATION = { statutGlobal: 'En attente exploitation', niveauValidationCourant: 'exploitation' };
const PAID = { statutGlobal: 'Payée', niveauValidationCourant: 'terminee', datePaiementFinal: '2026-11-26' };
const REJECTED = { statutGlobal: 'Refusée', niveauValidationCourant: 'terminee', commentaireDerniereAction: 'non' };
const AUTHORIZED = { statutGlobal: 'Autorisée pour paiement', niveauValidationCourant: 'agence_paiement', agencePaiementNom: 'Limete', agencePaiementCodePDV: '002', dateAutorisationExploitation: '2026-11-26', commentaireDerniereAction: 'ok' };
const demande = (extra = {}) => ({ codeDemande: 'PGG', montantGain: 60000000, circuitValidation: 'Chef d’agence > Directeur régional > Directeur général > Exploitation > Paiement en agence', ...REGIONAL, chefAgenceId: 101, chefAgenceMatricule: 'C1', agenceOrigineNom: 'Gombe', directeurRegionalId: 21, directeurRegionalRegion: 'Nord', directeurGeneralId: 23, ...extra });

test('installation : idempotente, en observation, et retour arrière complet', async () => {
  const { db, as, one } = await open('observe');
  await db.exec(migration);
  assert.equal((await one('select mode from app_security.config')).mode, 'observe');
  await db.exec("select app_security.set_mode('enforce')");
  await db.exec(migration);
  assert.equal((await one('select mode from app_security.config')).mode, 'enforce', 'le mode en place est conservé');
  assert.equal(Number((await one("select count(*) n from pg_trigger where tgname = 'aa_app_security'")).n), 15);
  await db.exec(rollback);
  assert.equal(Number((await one("select count(*) n from pg_trigger where tgname = 'aa_app_security'")).n), 0);
  assert.equal((await one("select to_regnamespace('app_security') s")).s, null);
  await as('anon', update('profils_exploitation', { nom: 'X' }, 'id = 1')); // état d'origine
});

test('structure inattendue : rien n’est installé', async () => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec('alter table chefs_agence drop column "codePDV"');
  await assert.rejects(db.exec(migration), /chefs_agence\.codePDV/);
  assert.equal((await db.query("select to_regnamespace('app_security') s")).rows[0].s, null);
});

test('table facultative absente : ignorée', async () => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec('drop table guichetiere_agence_history, objectifs_salaire, profil_utilisateur_templates');
  await db.exec(migration);
  await db.exec("select app_security.set_mode('enforce')");
  assert.equal(Number((await db.query("select count(*) n from pg_trigger where tgname = 'aa_app_security'")).rows[0].n), 12);
});

test('droits Exploitation : mêmes réponses que l’application', async () => {
  const { db } = await open();
  const menus = [...EXPLOITATION_MENU_PERMISSIONS.map(({ path: menu }) => menu), 'ccope', 'ccopeglob', 'statistiques', 'autre'];
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let round = 0; round < 150; round += 1) {
    const permissions = {};
    menus.forEach((menu) => { if (random(3) === 0) permissions[menu] = ['read', 'write', 'none', 'bizarre', null][random(5)]; });
    const expected = normalizeExploitationPermissions(permissions);
    const { rows } = await db.query('select m, app_security.exploitation_level($1::jsonb, m) l from unnest($2::text[]) m', [JSON.stringify(permissions), Object.keys(expected)]);
    for (const { m, l } of rows) assert.equal(l, expected[m], `${m} avec ${JSON.stringify(permissions)}`);
  }
  assert.equal((await db.query("select app_security.exploitation_level(null, 'parametres') l")).rows[0].l, 'none');
});

test('sans connexion : aucune écriture sensible', async () => {
  const { no, db } = await open();
  await db.exec(insert('demandes_paiement_gain', demande()));
  for (const sql of [
    update('profils_exploitation', { auth_user_id: uid(99) }, 'id = 1'), update('profils_exploitation', { permissions: '{}' }, 'id = 1'), insert('profils_exploitation', { nom: 'X', auth_user_id: uid(99) }), 'delete from profils_exploitation',
    update('chefs_agence', { email: 'pirate@x.test' }, 'id = 101'), insert('validateurs_paiement_gain', { fonction: 'Directeur général', auth_user_id: uid(99) }), update('guichetieres', { auth_user_id: uid(99) }, 'true'),
    insert('demandes_paiement_gain', demande()), update('demandes_paiement_gain', AUTHORIZED, 'true'), 'delete from demandes_paiement_gain',
    update('app_settings', { value: '{}' }, 'true'), insert('app_settings', { key: 'x', value: '{}' }), 'delete from app_settings',
    insert('paiement_gain_workflow_config', { libelle: 'x' }), insert('paiement_gain_workflow_events', { codeDemande: 'x' }),
    update('salaire_config_historique', { type: 'x' }, 'true'), update('objectifs_salaire', { target_value: 1 }, 'true'), update('versements_guichetieres', { montant: 1 }, 'true'), insert('guichetiere_agence_history', { code_prepose: 'P1' }), insert('profil_utilisateur_templates', { nom: 'x' }),
  ]) await no('anon', sql, /sans connexion/);
});

test('jamais contrôlés : éditeur SQL et Edge Functions', async () => {
  const { db, ok } = await open();
  await db.exec(update('profils_exploitation', { statut: 'Actif', permissions: JSON.stringify(WRITE) }, 'id = 1'));
  await ok('service_role', update('app_settings', { value: '{"b":2}' }, "key = 'general'"));
  await ok('service_role', insert('validateurs_paiement_gain', { fonction: 'Directeur général', nom: 'x' }));
  // Autre compte de la base (ETL, reporting), connecté sans passer par l'API.
  await db.exec('create role etl; grant usage on schema public to etl; grant all on techniciens to etl; grant all on all sequences in schema public to etl');
  await db.exec(`set role etl; ${insert('techniciens', { nom: 'import' })}; reset role`);
  await assert.rejects(db.exec("set role etl; select app_security.set_mode('observe')"), /permission denied/);
});

test('profils Exploitation', async () => {
  const { ok, no } = await open();
  await ok('admin', insert('profils_exploitation', { nom: 'N', email: 'n@x.test', permissions: '{}' }));
  await ok('admin', update('profils_exploitation', { statut: 'Inactif' }, "email = 'n@x.test'"));
  await ok('admin', "delete from profils_exploitation where email = 'n@x.test'");
  await ok('admin', insert('profil_utilisateur_templates', { nom: 'Modèle' }));
  for (const who of ['lecteur', 'chef', 'guichetiere']) await no(who, insert('profil_utilisateur_templates', { nom: 'x' }));
  await ok('lecteur', update('profils_exploitation', { nom: 'Moi', prenom: 'M', telephone: '1', photo_url: 'u' }, 'id = 2'));
  await no('lecteur', update('profils_exploitation', { permissions: JSON.stringify(WRITE) }, 'id = 2'));
  await no('lecteur', update('profils_exploitation', { statut: 'Actif', email: 'z@x.test' }, 'id = 2'));
  await no('lecteur', update('profils_exploitation', { nom: 'Autre' }, 'id = 1'));
  for (const who of ['guichetiere', 'chef', 'inconnu', 'dr']) {
    await no(who, update('profils_exploitation', { auth_user_id: uid(ACCOUNTS[who][0]) }, 'id = 1'), /rattachement/);
    await no(who, insert('profils_exploitation', { nom: 'X', permissions: JSON.stringify(WRITE), auth_user_id: uid(ACCOUNTS[who][0]) }));
  }
});

test('profil désactivé ou mise en service', async () => {
  const { db, ok, no } = await open();
  await db.exec(update('profils_exploitation', { statut: 'Inactif' }, 'id = 1'));
  await no('admin', update('app_settings', { value: '{}' }, "key = 'general'"));
  // Base neuve : aucun profil lié → le premier compte connecté configure tout.
  await db.exec('update profils_exploitation set auth_user_id = null');
  await ok('inconnu', insert('profils_exploitation', { nom: 'Premier', permissions: JSON.stringify(WRITE), auth_user_id: uid(99) }));
  await no('chef', insert('profils_exploitation', { nom: 'Second' }));
  await no('anon', insert('profils_exploitation', { nom: 'Second' }));
});

test('fiches : gestion, propre fiche, première connexion, renommages', async () => {
  const { ok, no, one } = await open();
  // Gestion par l'Exploitation.
  await ok('admin', insert('chefs_agence', { nom: 'N', email: 'n@x.test', auth_user_id: uid(77) }));
  await ok('admin', update('chefs_agence', { is_current: false, auth_user_id: null }, "email = 'n@x.test'"));
  await ok('admin', insert('guichetieres', { nom: 'N' }));
  await ok('admin', "delete from guichetieres where nom = 'N'");
  await ok('admin', insert('techniciens', { nom: 'N' }));
  await ok('admin', insert('chefs_secteur', { nom: 'N' }));
  await ok('admin', insert('validateurs_paiement_gain', { nom: 'N', fonction: 'Directeur régional' }));
  for (const table of ['chefs_agence', 'guichetieres', 'techniciens', 'chefs_secteur', 'validateurs_paiement_gain']) {
    await no('lecteur', insert(table, { nom: 'X' }));
    await no('guichetiere', `delete from ${table}`);
  }
  // Sa propre fiche.
  for (const [who, table] of [['chef', 'chefs_agence'], ['guichetiere', 'guichetieres'], ['technicien', 'techniciens'], ['chefSecteur', 'chefs_secteur'], ['dr', 'validateurs_paiement_gain']]) {
    const mine = `auth_user_id = '${uid(ACCOUNTS[who][0])}'`;
    await ok(who, update(table, { nom: 'Moi', prenom: 'P', telephone: '2', ...(table === 'validateurs_paiement_gain' ? {} : { photo_url: 'u' }) }, mine));
    await no(who, update(table, { email: 'autre@x.test' }, mine));
    await no(who, update(table, { nom: 'Pirate' }, `auth_user_id is distinct from '${uid(ACCOUNTS[who][0])}'`));
  }
  await no('chef', update('chefs_agence', { agenceEnCharge: 'Limete', codePDV: '002' }, 'id = 101'));
  await no('guichetiere', update('guichetieres', { agenceAssigne: 'Limete' }, "matricule = 'G1'"));
  await no('dr', update('validateurs_paiement_gain', { fonction: 'Directeur général' }, 'id = 21'));
  await no('dr', update('validateurs_paiement_gain', { regionAssignee: 'Sud' }, 'id = 21'));
  // Première connexion : l'e-mail de la fiche est celui du compte.
  await ok('nouvelle', update('guichetieres', { auth_user_id: uid(32) }, "matricule = 'G2'"));
  await ok('nouvelle', update('guichetieres', { telephone: '3' }, "matricule = 'G2'"));
  await no('inconnu', update('guichetieres', { auth_user_id: uid(99) }, "matricule = 'G3'"), /rattachement/);
  await no('guichetiere', update('chefs_agence', { auth_user_id: uid(31) }, 'id = 103'), /rattachement/);
  await no('nouvelle', update('guichetieres', { auth_user_id: uid(99) }, "matricule = 'G2'"), /rattachement/);
  await ok('chefNonLie', update('chefs_agence', { telephone: '4' }, 'id = 103')); // compte pas encore rattaché
  // Renommage d'agence et de secteur (cascades de l'application).
  await ok('admin', update('guichetieres', { agenceAssigne: 'Gombe 2' }, `"agenceAssigne" = 'Gombe'`));
  assert.equal((await one(`select "agenceAssigne" a from guichetieres where matricule = 'G1'`)).a, 'Gombe 2');
});

test('renommages : le menu Agences ou Secteurs suffit, pour la seule colonne concernée', async () => {
  const { db, ok, no } = await open();
  await db.exec(update('profils_exploitation', { permissions: JSON.stringify({ ...READ, agences: 'write', secteurs: 'write' }) }, 'id = 2'));
  await ok('lecteur', update('chefs_agence', { agenceEnCharge: 'Gombe 2' }, `"agenceEnCharge" = 'Gombe'`));
  await ok('lecteur', update('guichetieres', { agenceAssigne: 'Gombe 2' }, `"agenceAssigne" = 'Gombe'`));
  await ok('lecteur', update('guichetiere_agence_history', { agence_assignee: 'Gombe 2' }, "agence_assignee = 'Gombe'"));
  await ok('lecteur', update('chefs_secteur', { secteurEnCharge: 'S1 bis' }, `"secteurEnCharge" = 'S1'`));
  await no('lecteur', update('chefs_agence', { agenceEnCharge: 'X', email: 'x@x.test' }, 'id = 101'));
  await no('lecteur', update('guichetieres', { matricule: 'X' }, "matricule = 'G1'"));
});

test('affectations, y compris par la fonction de la base', async () => {
  const { as, ok, no, one } = await open();
  await ok('admin', "select change_guichetiere_agence('P1', 'Limete')");
  assert.equal((await one(`select "agenceAssigne" a from guichetieres where matricule = 'G1'`)).a, 'Limete');
  for (const who of ['guichetiere', 'chef', 'lecteur', 'anon']) await assert.rejects(as(who, "select change_guichetiere_agence('P1', 'Matadi')"), /Action non autorisée/);
  assert.equal((await one(`select "agenceAssigne" a from guichetieres where matricule = 'G1'`)).a, 'Limete');
  await ok('admin', insert('guichetiere_agence_history', { code_prepose: 'P1', agence_assignee: 'Gombe' }));
  await no('chef', insert('guichetiere_agence_history', { code_prepose: 'P3', agence_assignee: 'Gombe' }));
});

test('réglages : chaque clé suit son menu', async () => {
  const { db, ok, no } = await open();
  await ok('admin', update('app_settings', { value: '{"a":2}' }, "key = 'general'"));
  await ok('admin', insert('app_settings', { key: 'theme_colors', value: '{}' }));
  for (const who of ['lecteur', 'chef', 'guichetiere', 'dr', 'technicien', 'inconnu']) {
    await no(who, update('app_settings', { value: '{"pirate":1}' }, "key = 'general'"));
    await no(who, update('app_settings', { value: '{}' }, "key = 'profils_espaces_utilisateurs'"));
    await no(who, insert('app_settings', { key: 'nouvelle', value: '{}' }));
  }
  const grant = (menu) => db.exec(update('profils_exploitation', { permissions: JSON.stringify({ ...READ, [menu]: 'write' }) }, 'id = 2'));
  for (const [menu, allowed, denied] of [
    ['parametres', ['general', 'salaire_guichetiere_config', 'custom_salary_formulas', 'app_language', 'resource_mode', 'activity_retention', 'theme_colors', 'mobile_customization', 'powerbi_ccope_url', 'prelevements_config'], ['functionalites_espaces', 'notification_settings', 'mobi_rentabilite:global']],
    ['profils-exploitation', ['functionalites_espaces', 'functionalites_espaces_onglets', 'profils_espaces_utilisateurs', 'profils_espaces_templates', 'client_branding', 'org_structure'], ['general', 'custom_salary_formulas']],
    ['notifications-exploitation', ['notification_settings', 'reminder_config'], ['general']],
    ['points-vente-mobi', ['mobi_rentabilite:global', 'mobi_rentabilite:T1'], ['general']],
    ['chiffres-daffaires', ['custom_salary_formulas'], ['salaire_guichetiere_config', 'general']],
  ]) {
    await grant(menu);
    for (const key of allowed) await ok('lecteur', insert('app_settings', { key, value: '{}' }), `${menu} → ${key}`);
    for (const key of denied) await no('lecteur', insert('app_settings', { key, value: '{}' }));
  }
  await no('admin', "delete from app_settings where key = 'general'", /suppression/);
  await no('admin', update('app_settings', { key: 'autre' }, "key = 'general'"), /clé/);
  await no('admin', insert('app_settings', { key: 'activity_purge_status', value: '{}' }), /écrit par la base/);
});

test('salaires : formules, objectifs, versements', async () => {
  const { ok, no } = await open();
  await ok('admin', insert('salaire_config_historique', { type: 'prime' }));
  await ok('admin', update('salaire_config_historique', { date_fin: '2026-11-26' }, 'true'));
  for (const who of ['lecteur', 'chef', 'guichetiere']) await no(who, insert('salaire_config_historique', { type: 'x' }));

  await ok('admin', update('objectifs_salaire', { target_value: 20 }, 'true'));
  await ok('chef', insert('objectifs_salaire', { level: 'agence', target_key: 'Gombe', target_value: 5 }));
  await ok('chef', update('objectifs_salaire', { target_value: 6 }, "target_key = 'Gombe'"));
  await ok('chef', "delete from objectifs_salaire where target_key = 'Gombe'");
  await no('chef', update('objectifs_salaire', { target_value: 6 }, "target_key = 'Limete'"));
  await no('chef', insert('objectifs_salaire', { level: 'region', target_key: 'Nord', target_value: 5 }));
  await no('chef', update('objectifs_salaire', { target_distribution: '{}' }, "level = 'national'"));
  await ok('dr', update('objectifs_salaire', { target_value: 7 }, "target_key = 'Nord'"));
  await no('drSud', update('objectifs_salaire', { target_value: 8 }, "target_key = 'Nord'"));
  await no('dr', update('objectifs_salaire', { target_key: 'Sud' }, "target_key = 'Nord'"));
  await no('guichetiere', update('objectifs_salaire', { target_value: 9 }, 'true'));

  await ok('admin', insert('versements_guichetieres', { guichetiere_code: 'P3', date_versement: '2026-11-02', montant: 5 }));
  await ok('chef', insert('versements_guichetieres', { guichetiere_code: 'P1', date_versement: '2026-11-02', montant: 5 }));
  await ok('chef', insert('versements_guichetieres', { guichetiere_code: 'P2', date_versement: '2026-11-02', montant: 5 }), 'ancienne guichetière de l’agence');
  await ok('chef', "delete from versements_guichetieres where guichetiere_code = 'P1'");
  await no('chef', insert('versements_guichetieres', { guichetiere_code: 'P3', date_versement: '2026-11-02', montant: 5 }));
  await no('chef', update('versements_guichetieres', { guichetiere_code: 'P1' }, "guichetiere_code = 'P3'"));
  await ok('dr', insert('versements_guichetieres', { guichetiere_code: 'P2', date_versement: '2026-11-03', montant: 5 }));
  await no('dr', insert('versements_guichetieres', { guichetiere_code: 'P3', date_versement: '2026-11-03', montant: 5 }));
  for (const who of ['guichetiere', 'technicien', 'lecteur']) await no(who, insert('versements_guichetieres', { guichetiere_code: 'P1', date_versement: '2026-11-04', montant: 5 }));
});

test('circuit de paiement : uniquement les rôles prévus, dans l’ordre', async () => {
  const { ok, no, one } = await open();
  await ok('chef', insert('demandes_paiement_gain', demande()));
  const d = 'id = 1';
  const state = async () => (await one(`select "statutGlobal" s from demandes_paiement_gain where ${d}`)).s;
  const others = (allowed) => Object.keys(ACCOUNTS).filter((who) => !allowed.includes(who));
  const approveChef = { ...REGIONAL, dateValidationChef: '2026-11-26', commentaireDerniereAction: 'ok' };
  const approveDr = { ...GENERAL, dateValidationDirecteurRegional: '2026-11-26', commentaireDerniereAction: 'ok' };
  const approveDg = { ...EXPLOITATION, dateValidationDirecteurGeneral: '2026-11-26', commentaireDerniereAction: 'ok' };
  const pay = { ...PAID, commentaireDerniereAction: 'payé' };

  // Étape chef (la demande attend sa validation, quel que soit le niveau enregistré).
  for (const who of others(['chef'])) await no(who, update('demandes_paiement_gain', approveChef, d));
  await no('dr', update('demandes_paiement_gain', approveDr, d));
  await no('chef', update('demandes_paiement_gain', { ...EXPLOITATION, dateValidationChef: '2026-11-26' }, d), /circuit/);
  await no('chef', update('demandes_paiement_gain', { ...approveChef, montantGain: 99 }, d), /circuit/);
  await ok('chef', update('demandes_paiement_gain', approveChef, d));
  // Étape directeur régional.
  for (const who of others(['dr'])) await no(who, update('demandes_paiement_gain', approveDr, d));
  await no('dr', update('demandes_paiement_gain', { ...EXPLOITATION, dateValidationDirecteurRegional: '2026-11-26' }, d), /circuit/);
  await no('dr', update('demandes_paiement_gain', { ...approveDr, directeurGeneralId: 24 }, d));
  await ok('dr', update('demandes_paiement_gain', approveDr, d));
  // Étape directeur général.
  for (const who of others(['dg'])) await no(who, update('demandes_paiement_gain', approveDg, d));
  for (const change of [AUTHORIZED, pay, { ...approveDg, montantGain: 1 }, { ...EXPLOITATION, dateValidationDirecteurGeneral: null }]) await no('dg', update('demandes_paiement_gain', change, d), /circuit/);
  await ok('dg', update('demandes_paiement_gain', approveDg, d));
  // Étape Exploitation.
  for (const who of others(['admin', 'autorise'])) await no(who, update('demandes_paiement_gain', AUTHORIZED, d));
  await no('autorise', update('demandes_paiement_gain', pay, d));
  await no('autorise', update('demandes_paiement_gain', { ...AUTHORIZED, agencePaiementNom: '' }, d));
  await ok('autorise', update('demandes_paiement_gain', AUTHORIZED, d));
  // Paiement : l'agence désignée (Limete), pas l'agence d'origine.
  for (const who of others(['chefPayeur'])) await no(who, update('demandes_paiement_gain', pay, d));
  await no('chefPayeur', update('demandes_paiement_gain', { ...pay, nomGagnant: 'Complice' }, d));
  await ok('chefPayeur', update('demandes_paiement_gain', pay, d));
  assert.equal(await state(), 'Payée');
  for (const who of Object.keys(ACCOUNTS)) await no(who, update('demandes_paiement_gain', AUTHORIZED, d), /terminée/);
  for (const who of ['admin', 'chef']) await no(who, `delete from demandes_paiement_gain where ${d}`);
});

test('circuit de paiement : refus, petits montants, directeur par région, agence sans code', async () => {
  const { db, ok, no, one } = await open();
  const petit = demande({ montantGain: 200000, circuitValidation: 'Exploitation > Paiement en agence', ...EXPLOITATION, directeurRegionalId: null, directeurGeneralId: null });
  await ok('chef', insert('demandes_paiement_gain', petit));
  await ok('admin', update('demandes_paiement_gain', { ...AUTHORIZED, agencePaiementNom: 'GOMBE ', agencePaiementCodePDV: null }, 'id = 1'));
  await no('chefPayeur', update('demandes_paiement_gain', PAID, 'id = 1'));
  await ok('chef', update('demandes_paiement_gain', PAID, 'id = 1')); // par le nom, sans code enregistré
  await ok('chef', insert('demandes_paiement_gain', demande({ codeDemande: 'B' })));
  await no('dr', update('demandes_paiement_gain', REJECTED, 'id = 2'));
  await ok('chef', update('demandes_paiement_gain', REJECTED, 'id = 2'));
  await ok('chef', insert('demandes_paiement_gain', demande({ codeDemande: 'C', directeurRegionalId: 999, directeurRegionalRegion: 'NORD' })));
  await ok('chef', update('demandes_paiement_gain', { ...REGIONAL, dateValidationChef: '2026-11-26' }, 'id = 3'));
  await no('drSud', update('demandes_paiement_gain', REJECTED, 'id = 3'));
  await ok('dr', update('demandes_paiement_gain', REJECTED, 'id = 3'));
  // Chef dont la fiche a changé de ligne (historique) : ses demandes restent les siennes.
  await db.exec(insert('demandes_paiement_gain', demande({ codeDemande: 'D', chefAgenceId: 100, chefAgenceMatricule: null })));
  await ok('chef', update('demandes_paiement_gain', REJECTED, `"codeDemande" = 'D'`));
  // Directeur désactivé.
  await db.exec(insert('demandes_paiement_gain', demande({ codeDemande: 'E', dateValidationChef: '2026-11-26' })));
  await db.exec(update('validateurs_paiement_gain', { statut: 'Inactif' }, 'id = 21'));
  await no('dr', update('demandes_paiement_gain', REJECTED, `"codeDemande" = 'E'`));
  assert.equal((await one("select count(*)::int n from demandes_paiement_gain")).n, 5);
});

test('création de demande : pas d’usurpation ni d’étape sautée', async () => {
  const { db, ok, no } = await open();
  for (const who of ['guichetiere', 'dr', 'admin', 'technicien', 'inconnu']) await no(who, insert('demandes_paiement_gain', demande()), /réservée à un chef/);
  await no('chefInactif', insert('demandes_paiement_gain', demande({ chefAgenceId: 104, chefAgenceMatricule: 'C4' })), /réservée/);
  await no('chef', insert('demandes_paiement_gain', demande({ chefAgenceId: 102, chefAgenceMatricule: 'C2' })), /autre chef/);
  await no('chef', insert('demandes_paiement_gain', demande({ chefAgenceId: null, chefAgenceMatricule: null })), /autre chef/);
  await no('chef', insert('demandes_paiement_gain', demande(AUTHORIZED)), /déjà validée/);
  await no('chef', insert('demandes_paiement_gain', demande({ dateValidationChef: '2026-11-26' })), /déjà validée/);
  await no('chef', insert('demandes_paiement_gain', demande(EXPLOITATION)), /sautée/);
  await no('chef', insert('demandes_paiement_gain', demande(GENERAL)), /sautée/);
  await no('chef', insert('demandes_paiement_gain', demande({ ...REGIONAL, statutGlobal: 'Payée' })), /incohérente/);
  for (const statutGlobal of ['Payée', 'Autorisée pour paiement', 'En attente exploitation']) await no('chef', insert('demandes_paiement_gain', demande({ niveauValidationCourant: 'chef_agence', statutGlobal })), /incohérente/);
  for (const niveauValidationCourant of ['terminee', 'agence_paiement', 'inconnu']) await no('chef', insert('demandes_paiement_gain', demande({ niveauValidationCourant })), /incohérente/);
  await ok('chef', insert('demandes_paiement_gain', demande({ niveauValidationCourant: 'chef_agence', statutGlobal: 'En attente chef d’agence' })));
  await no('chef', insert('demandes_paiement_gain', demande({ circuitValidation: 'Exploitation' })), /incomplet/);
  await ok('chefNonLie', insert('demandes_paiement_gain', demande({ chefAgenceId: 103, chefAgenceMatricule: 'C3' })));
  await ok('chef', insert('demandes_paiement_gain', demande({ montantGain: 99999, circuitValidation: 'Exploitation > Paiement en agence', ...EXPLOITATION })));
  // Tranches configurées par le client.
  await db.exec(`insert into paiement_gain_workflow_config (ordre, libelle, "montantMin", "montantMax", "requiresRegionalApproval") values (1, 'A', 0, 1000, false), (2, 'B', 1000, 5000, true)`);
  const regional = { circuitValidation: 'Directeur régional > Exploitation', ...REGIONAL };
  await ok('chef', insert('demandes_paiement_gain', demande({ montantGain: 500, circuitValidation: 'Exploitation', ...EXPLOITATION })));
  await no('chef', insert('demandes_paiement_gain', demande({ montantGain: 1000, circuitValidation: 'Exploitation', ...EXPLOITATION })), /incomplet/);
  await ok('chef', insert('demandes_paiement_gain', demande({ montantGain: 1000, ...regional })));
  await ok('chef', insert('demandes_paiement_gain', demande({ montantGain: 5000, ...regional })), 'borne supérieure exacte');
  await no('chef', insert('demandes_paiement_gain', demande({ montantGain: 9000, ...regional })), /aucune procédure/);
  await ok('chef', insert('demandes_paiement_gain', demande({ montantGain: 500, ...regional })), 'circuit plus strict que nécessaire');
});

test('photo de la pièce envoyée après coup (hors-ligne)', async () => {
  const { ok, no } = await open();
  await ok('chef', insert('demandes_paiement_gain', demande()));
  await no('chefPayeur', update('demandes_paiement_gain', { photoPieceUrl: 'u' }, 'id = 1'));
  await ok('chef', update('demandes_paiement_gain', { photoPieceUrl: 'u' }, 'id = 1'));
  await no('chef', update('demandes_paiement_gain', { photoPieceUrl: 'autre' }, 'id = 1'));
});

test('circuit configuré et journal de paiement', async () => {
  const { ok, no } = await open();
  await ok('autorise', insert('paiement_gain_workflow_config', { libelle: 'x' }));
  for (const who of ['lecteur', 'chef', 'dr']) await no(who, insert('paiement_gain_workflow_config', { libelle: 'x' }));
  for (const who of ['chef', 'dr', 'dg', 'autorise', 'admin']) await ok(who, insert('paiement_gain_workflow_events', { codeDemande: 'x', actionType: 'a' }));
  for (const who of ['guichetiere', 'technicien', 'inconnu']) await no(who, insert('paiement_gain_workflow_events', { codeDemande: 'x', actionType: 'a' }));
  for (const who of ['admin', 'chef']) { await no(who, update('paiement_gain_workflow_events', { actionType: 'z' }, 'true')); await no(who, 'delete from paiement_gain_workflow_events'); }
});

test('mode observation : rien n’est bloqué, chaque refus est compté une fois par type', async () => {
  const { db, as, one } = await open('observe');
  await as('anon', update('app_settings', { value: '{"x":1}' }, "key = 'general'"));
  await as('anon', update('app_settings', { value: '{"x":2}' }, "key = 'general'"));
  await as('guichetiere', update('profils_exploitation', { auth_user_id: uid(31) }, 'id = 3'));
  await as('chef', update('objectifs_salaire', { target_value: 1 }, "target_key = 'Gombe'")); // légitime : pas noté
  assert.equal((await one(`select value->>'x' x from app_settings where key = 'general'`)).x, '2');
  const { rows } = await db.query('select table_nom, appelant, raison, colonnes, nombre::int from app_security.refus order by table_nom');
  assert.deepEqual(rows, [
    { table_nom: 'app_settings', appelant: 'anon', raison: 'sans connexion', colonnes: 'value', nombre: 2 },
    { table_nom: 'profils_exploitation', appelant: 'authenticated', raison: 'rattachement de compte non autorisé', colonnes: 'auth_user_id', nombre: 1 },
  ]);
});

test('erreur interne de la garde : notée sans bloquer en observation, refusée en blocage', async () => {
  const { db, as, no } = await open('observe');
  await db.exec('drop table agences cascade');
  await as('dr', insert('versements_guichetieres', { guichetiere_code: 'P1', date_versement: '2026-11-04', montant: 5 }));
  assert.match((await db.query('select raison from app_security.refus')).rows[0].raison, /erreur interne/);
  await db.exec("select app_security.set_mode('enforce')");
  await no('dr', insert('versements_guichetieres', { guichetiere_code: 'P1', date_versement: '2026-11-04', montant: 5 }), /erreur interne/);
});

test('l’application ne peut ni changer le mode ni lire les refus', async () => {
  const { as } = await open();
  for (const who of ['anon', 'admin', 'service_role']) {
    await assert.rejects(as(who, "select app_security.set_mode('observe')"), /permission denied/);
  }
  for (const who of ['anon', 'admin']) {
    await assert.rejects(as(who, 'select * from app_security.refus'), /permission denied/);
    await assert.rejects(as(who, "update app_security.config set mode = 'observe'"), /permission denied/);
  }
});

test('lectures inchangées et imports volumineux', async () => {
  const { as, one } = await open();
  assert.equal((await as('anon', 'select id from profils_exploitation')).rows.length, 3);
  const start = Date.now();
  await as('admin', "insert into guichetieres (nom, matricule) select 'n' || g, 'm' || g from generate_series(1, 2000) g");
  const elapsed = Date.now() - start;
  assert.equal((await one("select count(*)::int n from guichetieres where matricule like 'm%'")).n, 2000);
  assert.ok(elapsed < 5000, `import de 2 000 lignes : ${elapsed} ms`);
  console.log(`import de 2 000 fiches : ${elapsed} ms`);
});

// ── Sections d'onglet : Paramètres, Profil et Fonctionnalité (202611291200_securite_sections.sql) ──
const sectionsMigration = fs.readFileSync(path.join(root, 'supabase/migrations/202611291200_securite_sections.sql'), 'utf8');
const openSections = async (mode) => {
  const context = await open(mode);
  await context.db.exec(sectionsMigration);
  await context.db.exec(`insert into app_settings (key, value) values ('app_language', '{"language":"fr"}'), ('theme_colors', '{}'), ('salaire_guichetiere_config', '{}'), ('custom_salary_formulas', '[]')`);
  // « autorise » : écriture partout, sauf Langue en lecture et Formules sans accès ; État comptable en lecture.
  await context.db.exec(update('profils_exploitation', { permissions: JSON.stringify({ ...WRITE, 'parametres.langue': 'read', 'parametres.formules': 'none', 'chiffres-daffaires': 'read' }) }, 'id = 3'));
  return context;
};

test('sections de Paramètres : installation idempotente, résiste à une relance du lot A', async () => {
  const { db, one, no } = await openSections();
  await db.exec(sectionsMigration);
  assert.equal(Number((await one("select count(*) n from pg_trigger where tgname = 'ab_app_security_sections'")).n), 4);
  await db.exec(migration);
  await no('autorise', update('app_settings', { value: '{"language":"en"}' }, "key = 'app_language'"), /section langue/);
});

test('sections de Paramètres : sans lot A, rien n’est installé', async () => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(sectionsMigration);
  assert.equal((await db.query("select to_regnamespace('app_security')::text s")).rows[0].s, null);
});

test('sections de Paramètres : chaque réglage suit sa section', async () => {
  const { ok, no } = await openSections();
  await no('autorise', update('app_settings', { value: '{"language":"en"}' }, "key = 'app_language'"), /section langue/);
  await no('autorise', update('app_settings', { value: '{"a":2}' }, "key = 'salaire_guichetiere_config'"), /section formules/);
  await no('autorise', insert('app_settings', { key: 'prelevements_config', value: '{}' }), /section formules/);
  await no('autorise', update('salaire_config_historique', { type: 'x' }, 'true'), /section formules/);
  await no('autorise', update('app_settings', { value: '[1]' }, "key = 'custom_salary_formulas'"), /section formules/);
  // Sections en écriture, et réglages hors sections : inchangés.
  await ok('autorise', update('app_settings', { value: '{"b":1}' }, "key = 'general'"));
  await ok('autorise', update('app_settings', { value: '{"c":1}' }, "key = 'theme_colors'"));
  await ok('autorise', update('app_settings', { value: '{}' }, "key = 'notification_settings'"));
  // Profil en écriture partout : tout passe ; Formules personnalisées aussi depuis État comptable.
  for (const key of ['app_language', 'salaire_guichetiere_config', 'custom_salary_formulas']) await ok('admin', update('app_settings', { value: '{"d":1}' }, `key = '${key}'`));
  await ok('admin', update('salaire_config_historique', { type: 'y' }, 'true'));
});

test('sections de Paramètres : Notification SMS (202612081200) suit sa section', async () => {
  const { db, ok, no } = await openSections();
  await db.exec(fs.readFileSync(path.join(root, 'supabase/migrations/202612081200_sms_parieur.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.join(root, 'supabase/migrations/202612081200_sms_parieur.sql'), 'utf8')); // relançable
  const etapes = JSON.stringify({ etapes: { submitted: { actif: true, message: '{prenom}' } } });
  await ok('autorise', insert('app_settings', { key: 'sms_parieur', value: etapes }));
  await db.exec(update('profils_exploitation', { permissions: JSON.stringify({ ...WRITE, 'parametres.sms': 'read' }) }, 'id = 3'));
  await no('autorise', update('app_settings', { value: '{}' }, "key = 'sms_parieur'"), /section sms/);
  await ok('admin', update('app_settings', { value: '{}' }, "key = 'sms_parieur'"));
});

test('sections de Paramètres : formules personnalisées depuis État comptable en écriture', async () => {
  const { db, ok } = await openSections();
  await db.exec(update('profils_exploitation', { permissions: JSON.stringify({ ...WRITE, 'parametres.formules': 'read' }) }, 'id = 3'));
  await ok('autorise', update('app_settings', { value: '[2]' }, "key = 'custom_salary_formulas'"));
});

test('sections de Profil et Fonctionnalité : réglages, profils et profils types suivent leur section', async () => {
  const { db, ok, no } = await openSections();
  await db.exec(`insert into app_settings (key, value) values ('client_branding', '{}'), ('org_structure', '{}'), ('functionalites_espaces', '{}'), ('profils_espaces_templates', '{}')`);
  await db.exec(update('profils_exploitation', { permissions: JSON.stringify({ ...WRITE, 'profils-exploitation.identite': 'read', 'profils-exploitation.profils': 'read' }) }, 'id = 3'));
  await no('autorise', update('app_settings', { value: '{"name":"X"}' }, "key = 'client_branding'"), /section identite/);
  await no('autorise', update('app_settings', { value: '{}' , }, "key = 'profils_espaces_utilisateurs'"), /section profils/);
  await no('autorise', update('profils_exploitation', { nom: 'Autre' }, 'id = 1'), /section profils/);
  await no('autorise', insert('profils_exploitation', { nom: 'Nouveau' }), /section profils/);
  // Sa propre fiche reste modifiable (coordonnées), comme le prévoit le lot A.
  await ok('autorise', update('profils_exploitation', { telephone: '0700000000' }, 'id = 3'));
  // Sections en écriture.
  await ok('autorise', update('app_settings', { value: '{"secteur":{"enabled":true}}' }, "key = 'org_structure'"));
  await ok('autorise', update('app_settings', { value: '{"x":true}' }, "key = 'functionalites_espaces'"));
  await ok('autorise', insert('profil_utilisateur_templates', { nom: 'Type' }));
  await ok('autorise', update('app_settings', { value: '{"a":1}' }, "key = 'profils_espaces_templates'"));
  // Profil en écriture partout : tout passe.
  await ok('admin', update('app_settings', { value: '{"name":"Y"}' }, "key = 'client_branding'"));
  await ok('admin', update('profils_exploitation', { nom: 'Lecteur' }, 'id = 2'));
});

test('sections de Paramètres : observation notée sans bloquer, Edge Functions non contrôlées', async () => {
  const { db, as, ok, one } = await openSections('observe');
  await as('autorise', update('app_settings', { value: '{"language":"en"}' }, "key = 'app_language'"));
  assert.equal((await one("select value->>'language' l from app_settings where key = 'app_language'")).l, 'en');
  assert.match((await one("select raison from app_security.refus where table_nom = 'app_settings'")).raison, /section langue/);
  await db.exec("select app_security.set_mode('enforce')");
  await ok('service_role', update('app_settings', { value: '{"language":"fr"}' }, "key = 'app_language'"));
});

// ── Clôture de caisse (202611281200_clotures_caisse.sql, installée après le lot A) ──────────
const caisseMigration = fs.readFileSync(path.join(root, 'supabase/migrations/202611281200_clotures_caisse.sql'), 'utf8');
const AUTH_ROLE = "create or replace function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', 'anon') $$";
const installCaisse = async (db) => {
  await db.exec(AUTH_ROLE);
  await db.exec(caisseMigration);
  await db.exec('grant all on clotures_caisse to anon, authenticated, service_role');
};
const openCaisse = async (mode) => {
  const context = await open(mode);
  await installCaisse(context.db);
  return context;
};
const cloture = (extra = {}) => ({ code_prepose: 'P1', agence: 'Gombe', date_caisse: '2026-11-02', montant_declare: 500, declare_par_role: 'guichetiere', ...extra });
const DAY = "code_prepose = 'P1' and date_caisse = '2026-11-02'";
const versementsOf = async (db, code, day) => (await db.query(`select montant::float8 m from versements_guichetieres where guichetiere_code = '${code}' and date_versement = '${day}'`)).rows.map((row) => row.m);

test('clôture de caisse : installation idempotente, garde conservée après le lot A', async () => {
  const { db, one } = await openCaisse();
  await db.exec(caisseMigration);
  assert.equal(Number((await one("select count(*) n from pg_trigger where tgname = 'aa_app_security'")).n), 16);
  await db.exec(migration);
  await db.exec(caisseMigration);
  assert.match((await one("select prosrc from pg_proc where proname = 'guard'")).prosrc, /clotures_caisse/);
  assert.equal((await one('select mode from app_security.config')).mode, 'enforce');
});

test('clôture de caisse sans lot A : table créée, sans contrôle', async () => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await installCaisse(db);
  assert.equal((await db.query("select to_regclass('public.clotures_caisse')::text t")).rows[0].t, 'clotures_caisse');
  assert.equal(Number((await db.query("select count(*) n from pg_trigger where tgname = 'aa_app_security'")).rows[0].n), 0);
});

test('clôture de caisse : la guichetière déclare pour elle-même, dans son agence', async () => {
  const { ok, no } = await openCaisse();
  await ok('guichetiere', insert('clotures_caisse', cloture()));
  await ok('guichetiere', update('clotures_caisse', { montant_declare: 450, commentaire: 'recompté' }, DAY));
  await no('guichetiere', insert('clotures_caisse', cloture({ code_prepose: 'P3', agence: 'Matadi', date_caisse: '2026-11-03' })), /périmètre/);
  await no('guichetiere', insert('clotures_caisse', cloture({ agence: 'Limete', date_caisse: '2026-11-04' })), /autre agence/);
  await no('guichetiere', insert('clotures_caisse', cloture({ date_caisse: '2026-11-05', statut: 'recue', montant_recu: 500 })), /seulement le montant remis/);
  await no('guichetiere', insert('clotures_caisse', cloture({ date_caisse: '2026-11-06', ecart: 0, hors_tolerance: false })), /seulement le montant remis/);
  for (const who of ['technicien', 'chefSecteur', 'dr', 'lecteur', 'chefPayeur', 'inconnu']) await no(who, insert('clotures_caisse', cloture({ date_caisse: '2026-11-07' })));
  await no('anon', insert('clotures_caisse', cloture({ date_caisse: '2026-11-07' })), /sans connexion/);
});

test('clôture de caisse : réception, versement du jour, rapprochement, justification, décision', async () => {
  const { db, as, ok, no } = await openCaisse();
  await db.exec("insert into versements_guichetieres (guichetiere_code, date_versement, montant) values ('P1', '2026-11-02', 999), ('P1', '2026-11-03', 7)");
  await ok('guichetiere', insert('clotures_caisse', cloture()));
  const receive = { statut: 'recue', montant_recu: 480, recu_le: '2026-11-02T19:00:00Z', recu_par_nom: 'Chef' };
  await no('guichetiere', update('clotures_caisse', receive, DAY), /réservés au chef/);
  await no('chefPayeur', update('clotures_caisse', receive, DAY), /périmètre/);
  await no('chef', update('clotures_caisse', { statut: 'recue', recu_le: '2026-11-02T19:00:00Z' }, DAY), /incomplète|clotures_caisse_recue/);
  await ok('chef', update('clotures_caisse', receive, DAY));
  assert.deepEqual(await versementsOf(db, 'P1', '2026-11-02'), [480], 'le versement saisi pour ce jour est remplacé');
  assert.deepEqual(await versementsOf(db, 'P1', '2026-11-03'), [7], 'les autres jours sont intacts');
  await ok('chef', update('clotures_caisse', { montant_recu: 0 }, DAY));
  assert.deepEqual(await versementsOf(db, 'P1', '2026-11-02'), [], 'rien de reçu : pas de versement');
  await ok('chef', update('clotures_caisse', { montant_recu: 480 }, DAY));

  await no('guichetiere', update('clotures_caisse', { montant_declare: 1 }, DAY), /réservés au chef/);
  await no('chef', update('clotures_caisse', { montant_declare: 1 }, DAY), /appartiennent à la guichetière/);
  await no('chef', update('clotures_caisse', { agence: 'Limete' }, DAY), /non modifiables/);
  await ok('chef', update('clotures_caisse', { montant_du: 500, ecart: -20, hors_tolerance: true, rapproche_le: '2026-11-03T07:00:00Z' }, DAY));
  await no('guichetiere', update('clotures_caisse', { ecart: 0 }, DAY), /réservés au chef/);

  const decide = { decision: 'refusee', decision_commentaire: 'non justifié', decide_le: '2026-11-03T08:00:00Z', decide_par_nom: 'Chef' };
  await assert.rejects(as('chef', update('clotures_caisse', decide, DAY)), /clotures_caisse_decision/, 'pas de décision sans justification');
  await no('chef', update('clotures_caisse', { justification: 'à sa place' }, DAY), /appartiennent à la guichetière/);
  await ok('guichetiere', update('clotures_caisse', { motif_ecart: 'erreur_rendu', justification: 'Erreur de rendu', justifie_le: '2026-11-03T07:30:00Z' }, DAY));
  await no('guichetiere', update('clotures_caisse', decide, DAY), /réservés au chef/);
  await no('chef', update('clotures_caisse', { ...decide, decide_le: null }, DAY), /incomplète/);
  await ok('chef', update('clotures_caisse', decide, DAY));
  for (const who of ['chef', 'guichetiere']) await no(who, update('clotures_caisse', { justification: 'autre' }, DAY), /déjà tranchée/);
  await ok('admin', update('clotures_caisse', { decision_commentaire: 'revu par l’Exploitation' }, DAY));
  await no('chef', 'delete from clotures_caisse', /suppression/);
  await ok('admin', 'delete from clotures_caisse');
});

test('clôture de caisse : le chef déclare pour une guichetière de son agence', async () => {
  const { db, ok, no } = await openCaisse();
  const forChef = (extra) => cloture({ declare_par_role: 'chef_agence', statut: 'recue', montant_recu: 300, ...extra });
  await ok('chef', insert('clotures_caisse', forChef({ code_prepose: 'P2' })), 'ancienne guichetière de l’agence');
  assert.deepEqual(await versementsOf(db, 'P2', '2026-11-02'), [300]);
  await ok('chef', insert('clotures_caisse', forChef({ code_prepose: 'P1', montant_du: 300, ecart: 0, hors_tolerance: false })));
  await no('chef', insert('clotures_caisse', forChef({ code_prepose: 'P3' })), /périmètre/);
  await no('chef', insert('clotures_caisse', forChef({ code_prepose: 'P1', date_caisse: '2026-11-08', declare_par_role: 'guichetiere' })), /déclarant/);
  await no('chef', insert('clotures_caisse', forChef({ code_prepose: 'P1', date_caisse: '2026-11-09', decision: 'validee', justification: 'x', decide_le: '2026-11-09' })), /décidée/);
  await no('chefPayeur', insert('clotures_caisse', forChef({ code_prepose: 'P2', agence: 'Gombe', date_caisse: '2026-11-10' })), /périmètre/);
  await ok('chefPayeur', insert('clotures_caisse', forChef({ code_prepose: 'P2', agence: 'Limete', date_caisse: '2026-11-10' })));
});

// ── Zones techniciens (202611301200_zones_techniciens.sql, installée après le lot A) ─────────
const zonesMigration = fs.readFileSync(path.join(root, 'supabase/migrations/202611301200_zones_techniciens.sql'), 'utf8');
const ZONE_TABLE_NAMES = ['zones_techniciens', 'zones_techniciens_perimetre', 'zones_techniciens_affectations', 'zones_techniciens_rappels', 'zones_techniciens_evenements'];
const TICKETS_SCHEMA = `
create table tickets_incidents (id bigserial primary key, titre text, statut text default 'ouvert', agence_nom text, terminal_reference text, terminal_kind text, assigne_a_id text, assigne_a_nom text);
create table points_vente_mobi (id bigserial primary key, "codePointVente" text, "agenceNom" text, "terminalReference" text, statut text default 'Actif');
grant all on tickets_incidents, points_vente_mobi to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
`;
const installZones = async (db) => {
  await db.exec(AUTH_ROLE);
  await db.exec(zonesMigration);
  await db.exec(`grant all on ${ZONE_TABLE_NAMES.join(', ')} to anon, authenticated, service_role; grant all on all sequences in schema public to anon, authenticated, service_role`);
};
const openZones = async (mode, { tickets = false } = {}) => {
  const context = await open(mode);
  if (tickets) await context.db.exec(TICKETS_SCHEMA);
  await installZones(context.db);
  await context.db.exec(`insert into zones_techniciens (id, nom) values ('00000000-0000-0000-0000-0000000000a1', 'Nord'), ('00000000-0000-0000-0000-0000000000a2', 'Sud')`);
  return context;
};
const Z1 = '00000000-0000-0000-0000-0000000000a1';
const Z2 = '00000000-0000-0000-0000-0000000000a2';
const period = (extra = {}) => ({ zone_id: Z1, technicien_id: '1', technicien_nom: 'Tech', role: 'titulaire', debut: '2026-11-01T00:00:00Z', ...extra });
const eventsOf = async (db) => (await db.query('select type from zones_techniciens_evenements order by id')).rows.map((row) => row.type);

test('zones techniciens : installation idempotente, garde propre conservée après le lot A', async () => {
  const { db, one } = await openZones();
  await db.exec(zonesMigration);
  assert.equal(Number((await one("select count(*) n from pg_trigger where tgname = 'aa_app_security_zones'")).n), 4);
  await db.exec(migration);
  assert.equal(Number((await one("select count(*) n from pg_trigger where tgname = 'aa_app_security_zones'")).n), 4, 'le lot A ne touche pas la garde des zones');
  assert.equal((await one('select mode from app_security.config')).mode, 'enforce');
});

test('zones techniciens sans lot A : tables créées, sans contrôle', async () => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await installZones(db);
  assert.equal((await db.query("select to_regclass('public.zones_techniciens_affectations')::text t")).rows[0].t, 'zones_techniciens_affectations');
  assert.equal(Number((await db.query("select count(*) n from pg_trigger where tgname = 'aa_app_security_zones'")).rows[0].n), 0);
});

test('zones techniciens : écritures réservées à l’Exploitation en écriture sur Zones techniciens', async () => {
  const { db, ok, no, as } = await openZones();
  await ok('admin', insert('zones_techniciens', { nom: 'Centre' }));
  await ok('admin', insert('zones_techniciens_perimetre', { zone_id: Z1, element_type: 'agence', element_cle: '001', element_nom: 'Gombe' }));
  await ok('admin', insert('zones_techniciens_affectations', period()));
  await ok('admin', insert('zones_techniciens_rappels', { zone_id: Z1, technicien_id: '1', message: 'Passez à Gombe' }));
  for (const who of ['lecteur', 'technicien', 'chef', 'guichetiere', 'chefSecteur', 'dr', 'inconnu']) {
    await no(who, insert('zones_techniciens', { nom: `Zone ${who}` }), /zones-techniciens/);
    await no(who, update('zones_techniciens_affectations', { fin: '2026-12-01T00:00:00Z' }, 'true'), /zones-techniciens/);
  }
  // Droit propre au menu : l'écriture sur Maintenance Terminaux ne suffit pas s'il est réglé à part ;
  // non réglé, il reprend le plus haut droit de son groupe (comme l'application).
  const setAdmin = (permissions) => db.exec(update('profils_exploitation', { permissions: JSON.stringify(permissions) }, 'id = 1'));
  await setAdmin({ ...WRITE, 'zones-techniciens': 'read' });
  await no('admin', insert('zones_techniciens', { nom: 'Lecture seule' }), /zones-techniciens/);
  await setAdmin({ 'zones-techniciens': 'write' });
  await ok('admin', insert('zones_techniciens', { nom: 'Droit propre' }));
  await setAdmin({ 'maintenance-terminaux': 'write' });
  await ok('admin', insert('zones_techniciens', { nom: 'Droit du groupe' }));
  await setAdmin(WRITE);
  await no('anon', insert('zones_techniciens', { nom: 'Anonyme' }), /sans connexion/);
  await no('admin', update('zones_techniciens_rappels', { message: 'autre' }, 'true'), /ne se modifie pas/);
  // Le journal n'est écrit que par la base.
  await assert.rejects(as('admin', insert('zones_techniciens_evenements', { zone_id: Z1, type: 'faux' })), /row-level security/);
  // Sans règle de modification ni de suppression : aucune ligne touchée.
  assert.equal((await as('admin', "update zones_techniciens_evenements set type = 'faux'")).affectedRows, 0);
  assert.equal((await as('admin', 'delete from zones_techniciens_evenements')).affectedRows, 0);
  const { rows } = await as('admin', 'select count(*)::int n from zones_techniciens_evenements');
  assert.ok(rows[0].n > 0, 'le journal reste lisible et intact');
});

test('zones techniciens : chaque changement est journalisé par la base', async () => {
  const { db, ok } = await openZones();
  await ok('admin', update('zones_techniciens', { nom: 'Nord-Est', maj_par_nom: 'Admin' }, `id = '${Z1}'`));
  await ok('admin', insert('zones_techniciens_perimetre', { zone_id: Z1, element_type: 'agence', element_cle: '001', element_nom: 'Gombe' }));
  await ok('admin', update('zones_techniciens_perimetre', { fin: '2099-01-01T00:00:00Z' }, "element_cle = '001'"));
  await ok('admin', insert('zones_techniciens_affectations', period()));
  await ok('admin', update('zones_techniciens_affectations', { fin: '2026-12-01T00:00:00Z' }, 'true'));
  await ok('admin', update('zones_techniciens_affectations', { annulee: true }, 'true'));
  await ok('admin', insert('zones_techniciens_rappels', { zone_id: Z1, technicien_id: '1', technicien_nom: 'Tech', message: 'Rappel', message_id: 9, maj_par_nom: 'Admin' }));
  await ok('admin', update('zones_techniciens', { statut: 'archivee' }, `id = '${Z1}'`));
  assert.deepEqual(await eventsOf(db), ['zone_creee', 'zone_creee', 'zone_modifiee', 'element_ajoute', 'element_retire', 'technicien_affecte', 'affectation_modifiee', 'affectation_annulee', 'rappel_envoye', 'zone_archivee']);
  const renamed = (await db.query("select details, acteur_nom from zones_techniciens_evenements where type = 'zone_modifiee'")).rows[0];
  assert.equal(renamed.details.avant.nom, 'Nord');
  assert.equal(renamed.details.apres.nom, 'Nord-Est');
  assert.equal(renamed.acteur_nom, 'Admin');
  assert.equal((await db.query("select details->>'message_id' m from zones_techniciens_evenements where type = 'rappel_envoye'")).rows[0].m, '9');
});

test('zones techniciens : périodes sans chevauchement par rôle, élément dans une seule zone', async () => {
  const { as, ok } = await openZones();
  await ok('admin', insert('zones_techniciens_affectations', period({ fin: '2026-12-01T00:00:00Z' })));
  await assert.rejects(as('admin', insert('zones_techniciens_affectations', period({ technicien_id: '2', debut: '2026-11-15T00:00:00Z' }))), /chevauchement/);
  await ok('admin', insert('zones_techniciens_affectations', period({ technicien_id: '2', role: 'remplacant', debut: '2026-11-10T00:00:00Z', fin: '2026-11-12T00:00:00Z' })), 'remplaçant pendant la période du titulaire');
  await ok('admin', insert('zones_techniciens_affectations', period({ technicien_id: '3', debut: '2026-12-01T00:00:00Z' })), 'périodes qui se touchent');
  await ok('admin', insert('zones_techniciens_affectations', period({ zone_id: Z2, debut: '2026-11-15T00:00:00Z' })), 'même technicien sur une autre zone');
  await assert.rejects(as('admin', insert('zones_techniciens_affectations', period({ debut: '2026-12-02T00:00:00Z', fin: '2026-12-01T00:00:00Z' }))), /zones_techniciens_affectations_periode/);
  await ok('admin', update('zones_techniciens_affectations', { annulee: true }, "technicien_id = '3'"));
  await ok('admin', insert('zones_techniciens_affectations', period({ technicien_id: '4', debut: '2026-12-05T00:00:00Z' })), 'une période annulée libère la place');

  await ok('admin', insert('zones_techniciens_perimetre', { zone_id: Z1, element_type: 'agence', element_cle: '001' }));
  await assert.rejects(as('admin', insert('zones_techniciens_perimetre', { zone_id: Z2, element_type: 'agence', element_cle: '001' })), /zones_techniciens_perimetre_ouvert_uniq/);
  await ok('admin', update('zones_techniciens_perimetre', { fin: '2099-01-01T00:00:00Z' }, "zone_id = '" + Z1 + "'"));
  await ok('admin', insert('zones_techniciens_perimetre', { zone_id: Z2, element_type: 'agence', element_cle: '001' }), 'déplacé après fermeture');
});

test('zones techniciens : un ticket prend la zone et son technicien en charge (fonctionnalité active)', async () => {
  const { db, ok, one } = await openZones('enforce', { tickets: true });
  await db.exec(`
    insert into zones_techniciens_perimetre (zone_id, element_type, element_cle) values ('${Z1}', 'agence', '001'), ('${Z2}', 'point_vente_mobi', 'PV-9');
    insert into points_vente_mobi ("codePointVente", "agenceNom", "terminalReference") values ('PV-9', 'Gombe', 'M-9');
    insert into zones_techniciens_affectations (zone_id, technicien_id, technicien_nom, role, debut) values
      ('${Z1}', '1', 'Tech', 'titulaire', now() - interval '10 days'),
      ('${Z2}', '5', 'Sud Tech', 'titulaire', now() - interval '10 days');
  `);
  const ticketOf = async (id) => one(`select zone_id::text z, zone_nom, assigne_a_id, assigne_a_nom from tickets_incidents where id = ${id}`);

  // Fonctionnalité désactivée (par défaut) : rien n'est touché.
  await ok('guichetiere', insert('tickets_incidents', { titre: 'Écran', agence_nom: 'Gombe' }));
  assert.deepEqual(await ticketOf(1), { z: null, zone_nom: null, assigne_a_id: null, assigne_a_nom: null });

  await db.exec(`insert into app_settings (key, value) values ('functionalites_espaces', '{"zones-techniciens": true}')`);
  await ok('guichetiere', insert('tickets_incidents', { titre: 'Imprimante', agence_nom: ' gombe ' }));
  assert.deepEqual(await ticketOf(2), { z: Z1, zone_nom: 'Nord', assigne_a_id: '1', assigne_a_nom: 'Tech' });

  // Remplaçant en période : c'est lui qui reçoit.
  await db.exec(`insert into zones_techniciens_affectations (zone_id, technicien_id, technicien_nom, role, debut, fin) values ('${Z1}', '2', 'Remplaçant', 'remplacant', now() - interval '1 day', now() + interval '1 day')`);
  await ok('chef', insert('tickets_incidents', { titre: 'Lecteur', agence_nom: 'Gombe' }));
  assert.equal((await ticketOf(3)).assigne_a_id, '2');

  // Déjà assigné : l'assignation est gardée, la zone est renseignée.
  await ok('chef', insert('tickets_incidents', { titre: 'Réseau', agence_nom: 'Gombe', assigne_a_id: '9', assigne_a_nom: 'Autre' }));
  assert.deepEqual(await ticketOf(4), { z: Z1, zone_nom: 'Nord', assigne_a_id: '9', assigne_a_nom: 'Autre' });

  // Terminal Mobi listé dans une autre zone : celle du point de vente l'emporte.
  await ok('guichetiere', insert('tickets_incidents', { titre: 'Mobi', agence_nom: 'Gombe', terminal_kind: 'mobi', terminal_reference: 'M-9' }));
  assert.deepEqual(await ticketOf(5), { z: Z2, zone_nom: 'Sud', assigne_a_id: '5', assigne_a_nom: 'Sud Tech' });

  // Agence hors zone, ou zone archivée : rien.
  await ok('guichetiere', insert('tickets_incidents', { titre: 'Ailleurs', agence_nom: 'Matadi' }));
  assert.equal((await ticketOf(6)).z, null);
  await db.exec(`update zones_techniciens set statut = 'archivee' where id = '${Z1}'`);
  await ok('guichetiere', insert('tickets_incidents', { titre: 'Archivée', agence_nom: 'Gombe' }));
  assert.equal((await ticketOf(7)).z, null);
});

// ── Super utilisateurs (202612091200_super_utilisateurs.sql) ──
const superMigration = fs.readFileSync(path.join(root, 'supabase/migrations/202612091200_super_utilisateurs.sql'), 'utf8');
const openSuper = async () => {
  const context = await open();
  await context.db.exec(superMigration);
  await context.db.exec(superMigration); // relançable
  // « lecteur » (droits en lecture) devient super utilisateur dans l'éditeur SQL : droits complets imposés.
  await context.db.exec("update profils_exploitation set super_utilisateur = true where id = 2");
  return context;
};

test('super utilisateurs : accès total imposé, invisibles et protégés', async () => {
  const { as, ok, no, one } = await openSuper();
  assert.equal((await one("select permissions->>'parametres' p from profils_exploitation where id = 2")).p, 'write');
  // Invisibles pour les autres (même l'Exploitation en écriture partout).
  assert.equal((await as('admin', 'select id from profils_exploitation where id = 2')).rows.length, 0);
  assert.equal((await as('lecteur', 'select id from profils_exploitation')).rows.length, 3);
  // Ni modifiables ni supprimables par un autre (ligne invisible : rien n'est touché)…
  assert.equal((await as('admin', update('profils_exploitation', { nom: 'X' }, 'id = 2'))).affectedRows, 0);
  assert.equal((await as('admin', 'delete from profils_exploitation where id = 2')).affectedRows, 0);
  // … et personne d'autre ne nomme un super utilisateur.
  await no('admin', 'update profils_exploitation set super_utilisateur = true where id = 3', /réservée aux super utilisateurs/);
  await no('admin', `insert into profils_exploitation (nom, email, super_utilisateur) values ('Y', 'y@x.test', true)`, /réservée aux super utilisateurs|row-level security/i).catch(async () => {
    await assert.rejects(as('admin', `insert into profils_exploitation (nom, email, super_utilisateur) values ('Y', 'y@x.test', true)`));
  });
  // Un super utilisateur nomme et retire.
  await ok('lecteur', 'update profils_exploitation set super_utilisateur = true where id = 3');
  assert.equal((await one("select permissions->>'tickets' p from profils_exploitation where id = 3")).p, 'write');
  await ok('lecteur', 'update profils_exploitation set super_utilisateur = false where id = 3');
  // Mise en service : la base voit tous les profils liés.
  assert.equal((await as('admin', 'select public.exploitation_mise_en_service() m')).rows[0].m, false);
});

test('super utilisateurs : plafond des droits accordables', async () => {
  const { ok, no } = await openSuper();
  const plafond = JSON.stringify({ plafond: { parametres: 'read', 'chiffres-daffaires': 'none' } });
  await no('admin', insert('app_settings', { key: 'droits_accordables', value: plafond }), /réservé aux super utilisateurs/);
  await ok('lecteur', insert('app_settings', { key: 'droits_accordables', value: plafond }));
  // Le client (admin, non super) ne peut pas accorder au-delà du plafond…
  await no('admin', update('profils_exploitation', { permissions: JSON.stringify({ ...READ, parametres: 'write' }) }, 'id = 3'), /au-delà du plafond/);
  await no('admin', update('profils_exploitation', { permissions: JSON.stringify({ ...READ, 'chiffres-daffaires': 'read' }) }, 'id = 3'), /chiffres-daffaires/);
  await no('admin', insert('profils_exploitation', { nom: 'Z', email: 'z@x.test', permissions: JSON.stringify(WRITE) }), /au-delà du plafond/);
  // … mais peut accorder dans le plafond ; un super utilisateur n'est pas limité.
  await ok('admin', update('profils_exploitation', { permissions: JSON.stringify({ ...READ, 'chiffres-daffaires': 'none' }) }, 'id = 3'));
  await ok('lecteur', update('profils_exploitation', { permissions: JSON.stringify(WRITE) }, 'id = 3'));
  await no('admin', update('app_settings', { value: '{}' }, "key = 'droits_accordables'"), /réservé aux super utilisateurs/);
});

test('super utilisateurs : première connexion, rattachement de sa propre fiche seulement', async () => {
  const { db, as, ok } = await openSuper();
  await db.exec("insert into profils_exploitation (nom, email, super_utilisateur) values ('Nouveau', 'inconnu@x.test', true)");
  assert.equal((await as('inconnu', 'select id from profils_exploitation where super_utilisateur')).rows.length, 1);
  await assert.rejects(as('inconnu', "update profils_exploitation set nom = 'Autre' where email = 'inconnu@x.test'"));
  await ok('inconnu', `update profils_exploitation set auth_user_id = '${uid(99)}' where email = 'inconnu@x.test'`);
  assert.equal((await as('inconnu', 'select public.est_super_utilisateur() s')).rows[0].s, true);
});

test('super utilisateurs : le premier se nomme depuis l’application, tant qu’il n’en existe aucun', async () => {
  const context = await open();
  const { db, as, ok, no } = context;
  await db.exec(superMigration);
  assert.equal((await as('admin', 'select public.super_utilisateurs_existent() e')).rows[0].e, false);
  // Sans écriture sur les profils : refusé.
  await no('lecteur', 'update profils_exploitation set super_utilisateur = true where id = 2', /réservée aux super utilisateurs|Action non autorisée/);
  // L'Exploitation en écriture se nomme elle-même (seul ce champ change).
  await assert.rejects(as('admin', "update profils_exploitation set super_utilisateur = true, nom = 'X' where id = 1"));
  await ok('admin', 'update profils_exploitation set super_utilisateur = true where id = 1');
  assert.equal((await as('admin', 'select public.est_super_utilisateur() s')).rows[0].s, true);
  // Il en existe un : les autres ne peuvent plus en nommer.
  await no('autorise', 'update profils_exploitation set super_utilisateur = true where id = 3');
  assert.equal((await as('autorise', 'select public.super_utilisateurs_existent() e')).rows[0].e, true);
});
