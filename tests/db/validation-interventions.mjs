// Validation des interventions à distance, exécutée sur un vrai PostgreSQL (PGlite) : demande,
// réservation du remplacement, relance, refus, validation 20XX (intervention, pièce remplacée, stock
// défectueux) et MOBI (terminal remplacé, planning réalisé), fiche.
//
//   npm install --no-save @electric-sql/pglite && node --test tests/db/validation-interventions.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const root = path.resolve(import.meta.dirname, '../..');
const read = (name) => fs.readFileSync(path.join(root, 'supabase/migrations', name), 'utf8');
const mobiMigration = read('202612011200_mobi_maintenance.sql');
const migration = read('202612051200_validation_interventions.sql');

// Structures de database_setup.md (extraits utiles) : MOBI et 20XX.
const schema = ({ interventionIdDefault = true } = {}) => `
create role authenticated;
create schema auth;
create function auth.role() returns text language sql stable as $$ select 'authenticated' $$;
create table terminaux_mobi (id bigserial primary key, reference text unique not null, modele text not null, imei1 text unique not null, imei2 text,
  "dateMiseEnService" date not null, statut text not null default 'Actif', created_at timestamptz default now(), updated_at timestamptz default now());
create table points_vente_mobi (id bigserial primary key, "pointVenteUid" text not null, "codePointVente" text not null, region text not null, "agenceNom" text not null,
  "agenceCodePDV" text, "terminalReference" text not null, "terminalModele" text, "guichetiereMatricule" text not null, "guichetiereNom" text,
  "dateDebutValidite" date not null, "dateFinValidite" date, statut text not null default 'Actif', created_at timestamptz default now(), updated_at timestamptz default now());
insert into terminaux_mobi (reference, modele, imei1, "dateMiseEnService") values ('MOB-1', 'Sunmi V2', '111', '2026-01-01'), ('MOB-2', 'Sunmi V2', '222', '2026-01-01');
insert into points_vente_mobi ("pointVenteUid", "codePointVente", region, "agenceNom", "agenceCodePDV", "terminalReference", "terminalModele", "guichetiereMatricule", "guichetiereNom", "dateDebutValidite") values
  ('pv-1', 'PV-001', 'Nord', 'Gombe', '001', 'MOB-1', 'Sunmi V2', 'G-1', 'Fanta Keita', current_date - 30);

create table terminaux (id bigserial primary key, reference text, agence_id bigint, type_terminal text, imprimante_reference text, lecteur_reference text);
create table equipments_imprimantes (id bigserial primary key, reference text, statut text);
create table stock_defectueux (id bigserial primary key, reference_sous_ensemble text, type_sous_ensemble text, type_terminal text, statut text,
  agence_provenance_id bigint, date_entree timestamptz, commentaire text, intervention_id text);
create table interventions_maintenance (id ${interventionIdDefault ? 'uuid primary key default gen_random_uuid()' : 'bigint primary key'},
  terminal_id bigint, technicien_id text, type_intervention text, sous_ensemble text, commentaire text, description_panne text,
  equipement_remplace boolean, reference_remplacement text, statut text, date_intervention timestamptz default now(), date_fin timestamptz,
  code_panne_id bigint, code_intervention_id bigint, piece_remplacee_id bigint, fiche_url text, photos text[]);
insert into terminaux (reference, agence_id, type_terminal, imprimante_reference, lecteur_reference) values ('T-1', 10, '20XX', 'IMP-1', 'LEC-1'), ('T-2', 10, '20XX', 'IMP-3', null);
insert into equipments_imprimantes (reference, statut) values ('IMP-1', 'En service'), ('IMP-2', 'En stock'), ('IMP-3', 'En service'), ('IMP-4', 'En panne');
`;

const SIGNATURE = 'data:image/png;base64,iVBORw0KGgo=';
const open = async (options) => {
  const db = new PGlite();
  await db.exec(schema(options));
  await db.exec(mobiMigration);
  await db.exec(migration);
  const call = (fn, payload) => db.query(`select public.${fn}($1::jsonb) r`, [JSON.stringify(payload)]).then((res) => res.rows[0].r);
  const one = async (sql) => (await db.query(sql)).rows[0];
  const all = async (sql) => (await db.query(sql)).rows;
  return { db, call, one, all };
};

const demande20xx = (extra = {}) => ({
  cible: '20xx', agence_id: '10', agence_nom: 'Gombe', terminal_id: '1', terminal_reference: 'T-1', type_intervention: 'curative',
  technicien_id: '7', technicien_nom: 'Ali Traoré', signature_technicien: SIGNATURE,
  destinataire_role: 'chef_agence', destinataire_id: '3', destinataire_nom: 'Moussa Diop',
  remplacements: ['IMP-2'],
  payload: {
    agence_id: '10', type_terminal: '20XX',
    intervention: { terminal_id: '999', technicien_id: '7', type_intervention: 'curative', sous_ensemble: 'IMP-1', commentaire: 'Bourrage',
      description_panne: 'Bourrage', equipement_remplace: true, reference_remplacement: 'IMP-2', code_panne_id: 4, photos: ['https://x/p.jpg'],
      fiche_url: 'pirate', statut: 'pirate' },
    remplacements: [{ type: 'imprimante', sous_ensemble: 'IMP-1', remplacement: 'IMP-2' }],
  },
  fiche: { agenceNom: 'Gombe' },
  ...extra,
});
const demandeMobi = (extra = {}) => ({
  cible: 'mobi', agence_nom: 'Gombe', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', terminal_reference: 'MOB-1', type_intervention: 'curative',
  technicien_id: '7', technicien_nom: 'Ali Traoré', signature_technicien: SIGNATURE,
  destinataire_role: 'guichetiere', destinataire_matricule: 'G-1', destinataire_nom: 'Fanta Keita',
  remplacements: ['MOB-2'],
  payload: { type: 'curative', point_vente_uid: 'pv-1', code_panne: 'MP-02', commentaire: 'Batterie', remplacer: true, nouveau_terminal_reference: 'MOB-2', technicien_id: '7', technicien_nom: 'Ali Traoré' },
  ...extra,
});

test('installation idempotente', async () => {
  const { db, one } = await open();
  await db.exec(migration);
  assert.equal(Number((await one('select count(*) n from interventions_validations')).n), 0);
});

test('demande 20XX : rien n’est écrit avant la validation, le remplacement est réservé', async () => {
  const { call, one } = await open();
  const { id } = await call('validation_intervention_demander', demande20xx());
  const row = await one(`select statut, remplacements, destinataire_nom from interventions_validations where id = ${id}`);
  assert.deepEqual(row, { statut: 'en_attente', remplacements: ['imp-2'], destinataire_nom: 'Moussa Diop' });
  assert.equal(Number((await one('select count(*) n from interventions_maintenance')).n), 0);
  assert.equal((await one("select imprimante_reference r from terminaux where id = 1")).r, 'IMP-1');
  // Même pièce de remplacement pour un autre terminal : refusée tant que la demande attend.
  await assert.rejects(call('validation_intervention_demander', demande20xx({ terminal_id: '2' })), /déjà réservé/);
  // Même terminal : une seule demande en attente.
  await assert.rejects(call('validation_intervention_demander', demande20xx({ remplacements: [] })), /attend déjà/);
});

test('demande : refus des données incomplètes', async () => {
  const { call } = await open();
  await assert.rejects(call('validation_intervention_demander', demande20xx({ signature_technicien: null })), /signer/);
  await assert.rejects(call('validation_intervention_demander', demande20xx({ destinataire_role: 'guichetiere' })), /Destinataire/);
  await assert.rejects(call('validation_intervention_demander', demande20xx({ destinataire_nom: ' ' })), /qui doit valider/);
  await assert.rejects(call('validation_intervention_demander', demandeMobi({ point_vente_uid: 'pv-x' })), /introuvable/);
});

test('validation 20XX : intervention, pièce remplacée, stock défectueux, colonnes protégées', async () => {
  const { call, one } = await open();
  const { id } = await call('validation_intervention_demander', demande20xx());
  await assert.rejects(call('validation_intervention_valider', { id, signature: 'x', signataire_nom: 'Moussa Diop' }), /Signez/);
  const result = await call('validation_intervention_valider', { id, signature: SIGNATURE, signataire_nom: 'Moussa Diop' });
  assert.equal(result.cible, '20xx');
  const saved = await one('select id::text, terminal_id, statut, fiche_url, sous_ensemble, photos, date_intervention = date_fin as meme_date from interventions_maintenance');
  assert.equal(saved.id, result.intervention_id);
  assert.equal(Number(saved.terminal_id), 1, 'le terminal est celui de la demande');
  assert.equal(saved.statut, 'Terminée');
  assert.equal(saved.fiche_url, null, 'colonne hors liste ignorée');
  assert.deepEqual(saved.photos, ['https://x/p.jpg']);
  assert.equal(saved.meme_date, true);
  assert.equal((await one('select imprimante_reference r from terminaux where id = 1')).r, 'IMP-2');
  assert.deepEqual(await one("select statut from equipments_imprimantes where reference = 'IMP-1'"), { statut: 'En maintenance' });
  assert.deepEqual(await one("select statut from equipments_imprimantes where reference = 'IMP-2'"), { statut: 'En service' });
  const stock = await one('select reference_sous_ensemble, type_sous_ensemble, statut, agence_provenance_id, intervention_id from stock_defectueux');
  assert.deepEqual(stock, { reference_sous_ensemble: 'IMP-1', type_sous_ensemble: 'imprimante', statut: 'defectueux', agence_provenance_id: 10, intervention_id: result.intervention_id });
  const req = await one(`select statut, traitee_par_nom, remplacements from interventions_validations where id = ${id}`);
  assert.deepEqual(req, { statut: 'validee', traitee_par_nom: 'Moussa Diop', remplacements: [] });
  await assert.rejects(call('validation_intervention_valider', { id, signature: SIGNATURE, signataire_nom: 'Moussa Diop' }), /déjà été validée/);

  await call('validation_intervention_fiche', { id, fiche_url: 'https://x/fiche.html' });
  assert.equal((await one('select fiche_url from interventions_maintenance')).fiche_url, 'https://x/fiche.html');
});

test('validation 20XX sur une base sans valeur par défaut pour id', async () => {
  const { call, one } = await open({ interventionIdDefault: false });
  const { id } = await call('validation_intervention_demander', demande20xx({ remplacements: [], payload: { intervention: { type_intervention: 'preventive', sous_ensemble: 'IMP-1' } } }));
  const { intervention_id: interventionId } = await call('validation_intervention_valider', { id, signature: SIGNATURE, signataire_nom: 'Moussa Diop' });
  assert.match(interventionId, /^\d+$/);
  assert.equal(Number((await one('select count(*) n from interventions_maintenance')).n), 1);
});

test('validation 20XX refusée par la base : la pièce n’est plus disponible, rien n’est écrit', async () => {
  const { call, one, db } = await open();
  const { id } = await call('validation_intervention_demander', demande20xx());
  await db.exec("update equipments_imprimantes set statut = 'En panne' where reference = 'IMP-2'");
  await assert.rejects(call('validation_intervention_valider', { id, signature: SIGNATURE, signataire_nom: 'Moussa Diop' }), /pas disponible/);
  assert.equal(Number((await one('select count(*) n from interventions_maintenance')).n), 0);
  assert.equal((await one(`select statut from interventions_validations where id = ${id}`)).statut, 'en_attente');
});

test('validation MOBI : terminal remplacé, planning réalisé, date du passage du technicien', async () => {
  const { call, one, db } = await open();
  const planning = await one("insert into mobi_planning (date_prevue, point_vente_uid, code_point_vente, technicien_id) values (current_date, 'pv-1', 'PV-001', '7') returning id");
  const { id } = await call('validation_intervention_demander', demandeMobi({ planning_id: planning.id }));
  await assert.rejects(call('validation_intervention_demander', demandeMobi({ remplacements: [] })), /attend déjà/);
  await db.exec(`update interventions_validations set date_intervention = now() - interval '2 hours' where id = ${id}`);
  const result = await call('validation_intervention_valider', { id, signature: SIGNATURE, signataire_nom: 'Fanta Keita' });
  const saved = await one(`select signataire_role, signataire_nom, remplacement, nouveau_terminal_reference, planning_id, date_intervention < now() - interval '1 hour' as date_passage from mobi_interventions where id = ${result.intervention_id}`);
  assert.deepEqual(saved, { signataire_role: 'guichetiere', signataire_nom: 'Fanta Keita', remplacement: true, nouveau_terminal_reference: 'MOB-2', planning_id: planning.id, date_passage: true });
  assert.equal((await one(`select statut from mobi_planning where id = ${planning.id}`)).statut, 'realisee');
  assert.equal((await one("select etat_technique e from terminaux_mobi where reference = 'MOB-1'")).e, 'defectueux');
  await call('validation_intervention_fiche', { id, fiche_url: 'https://x/mobi.html' });
  assert.equal((await one(`select fiche_url from mobi_interventions where id = ${result.intervention_id}`)).fiche_url, 'https://x/mobi.html');
});

test('relance (30 minutes entre deux) et refus avec motif', async () => {
  const { call, one, db } = await open();
  const { id } = await call('validation_intervention_demander', demandeMobi());
  await assert.rejects(call('validation_intervention_relancer', { id }), /moins de 30 minutes/);
  await db.exec(`update interventions_validations set created_at = now() - interval '31 minutes' where id = ${id}`);
  assert.equal((await call('validation_intervention_relancer', { id })).rappels, 1);
  await assert.rejects(call('validation_intervention_relancer', { id }), /moins de 30 minutes/);

  await assert.rejects(call('validation_intervention_refuser', { id, motif: ' ' }), /motif/);
  await call('validation_intervention_refuser', { id, motif: 'Terminal toujours en panne', par_nom: 'Fanta Keita' });
  const row = await one(`select statut, motif_refus, remplacements from interventions_validations where id = ${id}`);
  assert.deepEqual(row, { statut: 'refusee', motif_refus: 'Terminal toujours en panne', remplacements: [] });
  assert.equal(Number((await one('select count(*) n from mobi_interventions')).n), 0);
  await assert.rejects(call('validation_intervention_relancer', { id }), /n'attend plus/);
  // Le refus libère le point de vente et le terminal de remplacement.
  await call('validation_intervention_demander', demandeMobi());
});
