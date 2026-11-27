import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CLOTURE_ETATS, DEFAULT_CLOTURE_SETTINGS, addDays, assessCloture, buildClotureRows, buildDueIndex, declarationError,
  findRecidives, historyByGuichetiere, parseAmount, readClotureSettings, snapshotOf, storedFactOf, summarizeClotures,
} from '../../src/features/caisse/clotureCaisseModel.js';

const operations = [
  // P1, le 2 : 1000 enregistrés − 50 annulés − 200 gains payés + 100 avance − 30 retrait = 820
  { operateur: ' P1 ', date_op: '2026-11-02T08:00:00', mt_enr: 600, mt_anc: 50, mt_pay: 200, m_avance: 100 },
  { operateur: 'P1', date_op: '2026-11-02T15:00:00', mt_enr: 400, m_retrait: 30 },
  { operateur: 'P2', date_op: '2026-11-02', mt_enr: 300 },
  { operateur: 'P9', date_op: '2026-11-02', mt_enr: 999 }, // hors périmètre
];
const index = buildDueIndex(operations, '2026-11-02');
const people = [
  { codePrepose: 'P1', prenom: 'Awa', nom: 'Diallo', agenceAssigne: 'Gombe' },
  { codePrepose: 'P2', prenom: 'Mariam', nom: 'Koné', agenceAssigne: 'Gombe' },
];
const cloture = (extra = {}) => ({ id: 'c1', code_prepose: 'P1', date_caisse: '2026-11-02', agence: 'Gombe', statut: 'recue', montant_declare: 820, montant_recu: 820, ...extra });

test('montant dû : enregistré − annulé − gains payés + avances − retraits, par jour', () => {
  assert.equal(index.get('P1', '2026-11-02').du, 820);
  assert.equal(index.get('P1', '2026-11-02').operations, 2);
  assert.equal(index.get('P1', '2026-11-01').du, 0, 'jour importé sans opération : rien de dû');
  assert.equal(index.get('P1', '2026-11-03'), null, 'jour pas encore importé');
});

test('états : à recevoir, en attente, conforme, à justifier, à valider, décidé', () => {
  const due = index.get('P1', '2026-11-02');
  assert.equal(assessCloture(cloture({ statut: 'declaree', montant_recu: null }), due).etat, CLOTURE_ETATS.A_RECEVOIR);
  assert.equal(assessCloture(cloture(), null).etat, CLOTURE_ETATS.ATTENTE_ETAT);
  assert.equal(assessCloture(cloture(), due).etat, CLOTURE_ETATS.CONFORME);
  const short = assessCloture(cloture({ montant_recu: 800 }), due);
  assert.deepEqual([short.ecart, short.horsTolerance, short.etat], [-20, true, CLOTURE_ETATS.A_JUSTIFIER]);
  assert.equal(assessCloture(cloture({ montant_recu: 800 }), due, { ...DEFAULT_CLOTURE_SETTINGS, tolerance: 20 }).etat, CLOTURE_ETATS.CONFORME, 'tolérance incluse');
  assert.equal(assessCloture(cloture({ montant_recu: 800, justification: 'Erreur de rendu' }), due).etat, CLOTURE_ETATS.A_VALIDER);
  assert.equal(assessCloture(cloture({ montant_recu: 800, justification: 'x', decision: 'refusee' }), due).etat, CLOTURE_ETATS.REFUSEE);
});

test('l’écart reçu prime sur le déclaré ; une décision fige l’écart enregistré', () => {
  const due = index.get('P1', '2026-11-02');
  assert.equal(assessCloture(cloture({ montant_declare: 900, montant_recu: 820 }), due).ecart, 0);
  assert.equal(assessCloture(cloture({ statut: 'declaree', montant_declare: 900, montant_recu: null }), due).ecart, 80, 'aperçu avant réception');
  const frozen = assessCloture(cloture({ montant_recu: 800, montant_du: 850, decision: 'validee', justification: 'x' }), due);
  assert.equal(frozen.du, 850);
  assert.equal(frozen.ecart, -50);
  assert.equal(assessCloture(cloture({ montant_du: 700 }), null).du, 700, 'sans état du système : dernier rapprochement');
});

test('rapprochement : seulement si la clôture est reçue, non décidée, et si quelque chose change', () => {
  const due = index.get('P1', '2026-11-02');
  const row = cloture({ montant_recu: 800 });
  const now = new Date('2026-11-03T07:00:00Z');
  assert.deepEqual(snapshotOf(row, assessCloture(row, due), now), { montant_du: 820, ecart: -20, hors_tolerance: true, rapproche_le: now.toISOString() });
  const done = { ...row, montant_du: 820, ecart: -20, hors_tolerance: true };
  assert.equal(snapshotOf(done, assessCloture(done, due), now), null);
  assert.equal(snapshotOf(cloture({ statut: 'declaree' }), assessCloture(cloture({ statut: 'declaree' }), due), now), null);
  assert.equal(snapshotOf(cloture({ decision: 'validee', justification: 'x' }), assessCloture(cloture({ decision: 'validee', justification: 'x' }), due), now), null);
  assert.equal(snapshotOf(row, assessCloture(row, null), now), null, "état pas encore importé");
});

test('les guichetières du périmètre qui ont vendu sans clôture apparaissent « non déclarée »', () => {
  const rows = buildClotureRows({ clotures: [cloture()], dueIndex: index, people });
  assert.deepEqual(rows.map((row) => [row.code, row.etat]), [['P2', CLOTURE_ETATS.NON_DECLAREE], ['P1', CLOTURE_ETATS.CONFORME]]);
  assert.equal(rows[0].nom, 'Mariam Koné');
  assert.equal(rows[0].du, 300);
  assert.equal(buildClotureRows({ clotures: [], dueIndex: index, people, from: '2026-11-03' }).length, 0, 'hors période');
  assert.ok(!rows.some((row) => row.code === 'P9'), 'hors périmètre ignoré');
});

test('compteurs : manque et excédent ne se compensent pas', () => {
  const rows = buildClotureRows({
    clotures: [cloture({ montant_recu: 800 }), cloture({ id: 'c2', code_prepose: 'P2', montant_recu: 310 })], dueIndex: index, people,
  });
  const summary = summarizeClotures(rows);
  assert.equal(summary.manquant, 20);
  assert.equal(summary.excedent, 10);
  assert.equal(summary[CLOTURE_ETATS.A_JUSTIFIER], 2);
});

test('récidive : écarts négatifs hors tolérance sur la période, à partir du seuil', () => {
  const today = '2026-11-30';
  const facts = [
    ...[1, 5, 9].map((n) => ({ code: 'P1', nom: 'Awa', agence: 'Gombe', day: addDays(today, -n), ecart: -100, horsTolerance: true })),
    { code: 'P1', nom: 'Awa', agence: 'Gombe', day: addDays(today, -40), ecart: -100, horsTolerance: true }, // trop ancien
    ...[1, 2].map((n) => ({ code: 'P2', nom: 'Mariam', agence: 'Gombe', day: addDays(today, -n), ecart: -50, horsTolerance: true })),
    { code: 'P2', nom: 'Mariam', agence: 'Gombe', day: today, ecart: 50, horsTolerance: true }, // excédent
    { code: 'P2', nom: 'Mariam', agence: 'Gombe', day: today, ecart: -5, horsTolerance: false }, // dans la tolérance
  ];
  assert.deepEqual(findRecidives(facts, DEFAULT_CLOTURE_SETTINGS, today).map(({ code, count, manquant }) => [code, count, manquant]), [['P1', 3, 300]]);
  assert.equal(findRecidives(facts, { ...DEFAULT_CLOTURE_SETTINGS, recidiveSeuil: 2 }, today).length, 2);
  assert.equal(findRecidives(facts, { ...DEFAULT_CLOTURE_SETTINGS, recidiveJours: 7 }, today).length, 0);
  assert.deepEqual(storedFactOf(cloture({ ecart: '-20', hors_tolerance: true })), { code: 'P1', nom: 'P1', agence: 'Gombe', day: '2026-11-02', ecart: -20, horsTolerance: true });
});

test('historique par guichetière', () => {
  const rows = buildClotureRows({ clotures: [cloture({ montant_recu: 800, justification: 'x', decision: 'refusee', montant_du: 820 })], dueIndex: index, people });
  const [p1] = historyByGuichetiere(rows);
  assert.deepEqual([p1.code, p1.clotures, p1.ecartsNegatifs, p1.refusees, p1.manquant], ['P1', 1, 1, 1, 20]);
  assert.equal(historyByGuichetiere(rows).find((entry) => entry.code === 'P2').nonDeclarees, 1);
});

test('saisie : montants lisibles et déclaration contrôlée', () => {
  assert.equal(parseAmount('125 000'), 125000);
  assert.equal(parseAmount('1250,5'), 1250.5);
  assert.equal(parseAmount('0'), 0);
  for (const bad of ['', 'abc', '-5', '12.345', '1e3']) assert.equal(parseAmount(bad), null, bad);
  assert.equal(declarationError({ day: '2026-11-02', amount: 100 }, '2026-11-02'), null);
  assert.match(declarationError({ day: '2026-11-03', amount: 100 }, '2026-11-02'), /futur/);
  assert.match(declarationError({ day: '', amount: 100 }, '2026-11-02'), /date/);
  assert.match(declarationError({ day: '2026-11-02', amount: null }, '2026-11-02'), /montant/);
});

test('réglages bornés, valeurs par défaut sinon', () => {
  assert.deepEqual(readClotureSettings(null), DEFAULT_CLOTURE_SETTINGS);
  assert.deepEqual(readClotureSettings({ tolerance: '500', recidiveSeuil: 0, recidiveJours: 400 }), { tolerance: 500, recidiveSeuil: 1, recidiveJours: 90 });
  assert.deepEqual(readClotureSettings({ tolerance: -3, recidiveSeuil: 2.6, recidiveJours: 'x' }), { tolerance: 0, recidiveSeuil: 3, recidiveJours: 30 });
});
