import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CIBLES, ECHEANCE_ETATS, buildEcheances, campagneError, campaignCoverage, campaignPeriods, campaignProgress,
  agenceKey, campaignHealth, campaignReminderMessage, echeanceEtat, ligneError, normalizeAgenceKeys, perimeterAgencies, perimeterOptions, proposePlanning, updatePerimeter,
} from '../../src/features/campagnes/campagnesModel.js';

const agences = [
  { id: 1, nom: 'Gombe', codePDV: '001', region: 'Nord', secteur: 'S1' },
  { id: 2, nom: 'Limete', codePDV: '002', region: 'Nord', secteur: 'S2' },
  { id: 3, nom: 'Matadi', codePDV: '003', region: 'Sud', secteur: 'S3' },
];
const points = [
  { pointVenteUid: 'pv-1', codePointVente: 'PV-1', agenceNom: 'Gombe', agenceCodePDV: '001' },
  { pointVenteUid: 'pv-2', codePointVente: 'PV-2', agenceNom: 'gombe' },
  { pointVenteUid: 'pv-3', codePointVente: 'PV-3', agenceNom: 'Matadi', agenceCodePDV: '003' },
];

test('périodes : la campagne découpée en périodes égales', () => {
  // Du 30/11 au 30/12, une par mois : une seule période (pas de bout de novembre d'un jour).
  assert.deepEqual(campaignPeriods('2026-11-30', '2026-12-30', 'mois'), [{ debut: '2026-11-30', fin: '2026-12-30' }]);
  // 90 jours par mois : trois périodes d'un mois environ, sans trou ni chevauchement.
  assert.deepEqual(campaignPeriods('2026-12-01', '2027-02-28', 'mois'), [
    { debut: '2026-12-01', fin: '2026-12-30' }, { debut: '2026-12-31', fin: '2027-01-29' }, { debut: '2027-01-30', fin: '2027-02-28' },
  ]);
  assert.deepEqual(campaignPeriods('2026-12-01', '2026-12-14', 'semaine'), [{ debut: '2026-12-01', fin: '2026-12-07' }, { debut: '2026-12-08', fin: '2026-12-14' }]);
  // Campagne plus courte que la périodicité : une période, toute la campagne.
  assert.deepEqual(campaignPeriods('2026-06-01', '2026-09-30', 'annee'), [{ debut: '2026-06-01', fin: '2026-09-30' }]);
  assert.deepEqual(campaignPeriods('2026-12-01', '2026-12-03', 'semaine'), [{ debut: '2026-12-01', fin: '2026-12-03' }]);
  assert.equal(campaignPeriods('2026-01-01', '2026-12-31', 'trimestre').length, 4);
  assert.deepEqual(campaignPeriods('2026-06-01', '2026-05-01', 'mois'), []);
});

test('périmètre : la liste des agences fait foi ; régions et secteurs la remplissent', () => {
  // Liste d'agences : seule elle compte (une agence de la région peut être retirée).
  assert.deepEqual(perimeterAgencies(agences, { regions: ['Nord'], agences: ['001'] }).map((a) => a.nom), ['Gombe']);
  // Ancien brouillon sans liste : agences des régions et secteurs.
  assert.deepEqual(perimeterAgencies(agences, { regions: ['nord'] }).map((a) => a.nom), ['Gombe', 'Limete']);
  assert.deepEqual(perimeterAgencies(agences, {}), []);

  let p = updatePerimeter(agences, { regions: [], secteurs: [], agences: [] }, { regions: ['Nord'] });
  assert.deepEqual(p.agences, ['001', '002']);
  p = { ...p, agences: ['001'] }; // Limete retirée à la main
  p = updatePerimeter(agences, p, { secteurs: ['S3'] });
  assert.deepEqual(p.agences, ['001', '003']); // Matadi ajoutée, Limete reste retirée
  p = updatePerimeter(agences, { ...p, secteurs: ['S3', 'S1'] }, { regions: [] });
  assert.deepEqual(p.agences, ['001', '003']); // Gombe reste couverte par le secteur S1
  p = updatePerimeter(agences, p, { secteurs: ['S1'] });
  assert.deepEqual(p.agences, ['001']); // Matadi retirée avec son secteur
});

test('périmètre : codes nettoyés, agences sans code, codes partagés', () => {
  const liste = [
    ...agences,
    { id: 4, nom: 'Kati', codePDV: null, region: 'Sud' },
    { id: 5, nom: 'Kita', codePDV: '', region: 'Sud' },
    { id: 6, nom: 'Gombe-Bis', codePDV: ' 001 ', region: 'Nord' },
  ];
  // Code enregistré avec espaces ou en nombre : l'agence est retrouvée.
  assert.deepEqual(perimeterAgencies(liste, { agences: [' 003 '] }).map((a) => a.nom), ['Matadi']);
  assert.deepEqual(perimeterAgencies(liste, { agences: [3] }).map((a) => a.nom), []);
  assert.deepEqual(normalizeAgenceKeys([' 003', '003', '', null, 2]), ['003', '2']);
  // Sans code : identifiée par son nom, sans se confondre avec une autre.
  assert.equal(agenceKey(liste[3]), 'nom:kati');
  assert.deepEqual(perimeterAgencies(liste, { agences: ['nom:kita'] }).map((a) => a.nom), ['Kita']);
  const options = perimeterOptions(liste);
  assert.equal(new Set(options.map((o) => o.value)).size, options.length); // une ligne par identifiant
  assert.deepEqual(options.find((o) => o.value === '001'), { value: '001', label: 'Gombe / Gombe-Bis · 001', nom: 'Gombe / Gombe-Bis', code: '001', region: 'Nord', secteur: 'S1' });
  assert.ok(options.some((o) => o.value === 'nom:kati' && o.label === 'Kati'));
  // Région ajoutée : les agences sans code entrent aussi.
  assert.deepEqual(updatePerimeter(liste, { agences: [] }, { regions: ['Sud'] }).agences.sort(), ['003', 'nom:kati', 'nom:kita']);
});

test('campagne : contrôles avant enregistrement', () => {
  const ok = { nom: 'T1', date_debut: '2026-12-01', date_fin: '2027-03-31', cibles: ['20xx'], periodicite: 'mois', nb_interventions: 1, mode_planification: 'exploitation', perimetre: { regions: ['Nord'], agences: ['001', '002'] } };
  assert.equal(campagneError(ok), null);
  assert.match(campagneError({ ...ok, nom: ' ' }), /nom/);
  assert.match(campagneError({ ...ok, date_fin: '2026-11-01' }), /fin doit suivre/);
  assert.match(campagneError({ ...ok, cibles: [] }), /terminaux/);
  assert.match(campagneError({ ...ok, nb_interventions: 0 }), /entre 1 et 31/);
  assert.match(campagneError({ ...ok, perimetre: {} }), /périmètre/);
  assert.match(campagneError({ ...ok, perimetre: { regions: ['Nord'], agences: [] } }), /périmètre/);
});

test('couverture et échéances : agences 20XX, points de vente MOBI, technicien de la zone', () => {
  const zoneOf = (element, kind) => (kind === CIBLES.MOBI && element.pointVenteUid === 'pv-3') || element.nom === 'Matadi'
    ? null
    : { zone_id: 'z1', zone_nom: 'Nord', technicien_id: 7, technicien_nom: 'Ali Traoré' };
  const coverage = campaignCoverage({ cibles: ['20xx', 'mobi'], agences: perimeterAgencies(agences, { agences: ['001', '003'] }), points, zoneOf });
  assert.deepEqual(coverage.rows.map((row) => [row.cible, row.agence.nom, row.point?.codePointVente ?? null, row.technicien_id]), [
    ['20xx', 'Gombe', null, '7'], ['mobi', 'Gombe', 'PV-1', '7'], ['mobi', 'Gombe', 'PV-2', '7'],
    ['20xx', 'Matadi', null, null], ['mobi', 'Matadi', 'PV-3', null],
  ]);
  assert.equal(coverage.uncovered.length, 2);
  assert.deepEqual(coverage.agencesSansZone, ['Matadi']);

  const campagne = { date_debut: '2026-11-01', date_fin: '2027-01-31', periodicite: 'mois', nb_interventions: 2 };
  const echeances = buildEcheances({ campagne, coverage, today: '2026-11-30' });
  // 3 périodes (la 1re encore en cours) × 2 interventions × 5 éléments.
  assert.equal(echeances.length, 3 * 2 * 5);
  assert.deepEqual(echeances[1], {
    cible: 'mobi', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', region: 'Nord', secteur: 'S1', point_vente_uid: 'pv-1', code_point_vente: 'PV-1',
    periode_debut: '2026-11-01', periode_fin: '2026-12-01', rang: 1, zone_id: 'z1', zone_nom: 'Nord', technicien_id: '7', technicien_nom: 'Ali Traoré',
  });
  // Période terminée avant le lancement : rien n'est dû.
  assert.equal(buildEcheances({ campagne, coverage, today: '2026-12-15' }).length, 2 * 2 * 5);
});

const e = (id, extra) => ({ id, cible: '20xx', agence_id: '1', agence_nom: 'Gombe', periode_debut: '2026-12-01', periode_fin: '2026-12-31', rang: 1, technicien_id: '7', technicien_nom: 'Ali', ...extra });
const isWeekend = (day) => [0, 6].includes(new Date(`${day}T12:00:00`).getDay());

test('proposition : une intervention par jour et par technicien, étalées sur toute la période', () => {
  const { lignes, nonPlacees } = proposePlanning([
    e(1), e(2, { agence_id: '2', agence_nom: 'Limete' }), e(3, { cible: 'mobi', point_vente_uid: 'pv-1' }), e(4, { technicien_id: null }),
  ], {
    today: '2026-11-30',
    // Ali a déjà une intervention le 01/12 : ce jour est exclu.
    existing20xx: [{ date_planification: '2026-12-01', creneau: 'matin', technicien_id: '7', agence_id: '9', statut: 'planifiee' }],
  });
  // 22 jours ouvrés libres en décembre : Gombe (20XX), Gombe (MOBI), Limete, au 1er, 2e et 3e tiers.
  assert.deepEqual(lignes.map((ligne) => [ligne.echeance_id, ligne.date, ligne.creneau]), [[1, '2026-12-07', 'matin'], [3, '2026-12-17', 'matin'], [2, '2026-12-28', 'matin']]);
  assert.equal(new Set(lignes.map((ligne) => ligne.date)).size, lignes.length);
  assert.ok(lignes.every((ligne) => !isWeekend(ligne.date)));
  assert.deepEqual(nonPlacees.map((item) => item.echeance.id), [4]);
});

test('proposition : plus d’interventions que de jours, conflit d’agence, technicien de repli, jour même', () => {
  // Du mardi 01/12 au vendredi 04/12 : quatre jours libres pour cinq interventions. La 5e est
  // placée quand même (sans suite de campagne), l'après-midi d'un jour du milieu, et signalée.
  const week = (id) => e(id, { agence_id: String(id), periode_fin: '2026-12-04' });
  const full = proposePlanning([week(1), week(2), week(3), week(4), week(5)], { today: '2026-11-30' });
  assert.deepEqual(full.lignes.map((ligne) => [ligne.echeance_id, ligne.date, ligne.creneau, Boolean(ligne.surcharge)]), [
    [1, '2026-12-01', 'matin', false], [2, '2026-12-02', 'matin', false], [3, '2026-12-03', 'matin', false],
    [5, '2026-12-03', 'apres_midi', true], [4, '2026-12-04', 'matin', false],
  ]);
  assert.deepEqual(full.nonPlacees, []);

  // Période d'un seul jour (aujourd'hui) où le technicien est déjà pris : tout est placé ce jour-là,
  // créneaux équilibrés ; seul un point de vente déjà planifié ce jour reste hors proposition.
  const oneDay = (id, extra) => e(id, { periode_debut: '2026-11-30', periode_fin: '2026-11-30', ...extra });
  const busy = proposePlanning([
    oneDay(1, { agence_id: '1' }), oneDay(2, { cible: 'mobi', point_vente_uid: 'pv-1' }), oneDay(3, { agence_id: '3' }), oneDay(4, { cible: 'mobi', point_vente_uid: 'pv-2' }),
  ], {
    today: '2026-11-30',
    existing20xx: [{ date_planification: '2026-11-30', creneau: 'matin', technicien_id: '7', agence_id: '9', statut: 'planifiee' }],
    existingMobi: [{ date_prevue: '2026-11-30', creneau: 'matin', point_vente_uid: 'pv-2', technicien_id: '8', statut: 'planifiee' }],
  });
  assert.deepEqual(busy.lignes.map((ligne) => ligne.echeance_id).sort(), [1, 2, 3]);
  assert.ok(busy.lignes.every((ligne) => ligne.date === '2026-11-30' && ligne.surcharge));
  assert.deepEqual(busy.lignes.map((ligne) => ligne.creneau).sort(), ['apres_midi', 'apres_midi', 'matin']);
  assert.deepEqual(busy.nonPlacees.map((item) => [item.echeance.id, item.raison]), [[4, 'Point de vente déjà planifié chaque jour de la période.']]);

  // Agence déjà planifiée le jour visé (par un autre technicien) : jour libre le plus proche.
  const conflict = proposePlanning([e(1, { periode_fin: '2026-12-03' })], {
    today: '2026-11-30', existing20xx: [{ date_planification: '2026-12-02', creneau: 'apres_midi', technicien_id: '8', agence_id: '1', statut: 'planifiee' }],
  });
  assert.equal(conflict.lignes[0].date, '2026-12-03');

  // Zone sans technicien : le technicien de repli.
  const fallback = proposePlanning([e(1, { technicien_id: null })], { today: '2026-11-30', technicienParDefaut: { id: '8', nom: 'Binta' } });
  assert.deepEqual([fallback.lignes[0].technicien_id, fallback.lignes[0].technicien_nom], ['8', 'Binta']);

  // Pas le jour même, sauf si la période se termine aujourd'hui.
  const sameDay = proposePlanning([e(9, { periode_debut: '2026-11-30' }), e(10, { agence_id: '3', periode_debut: '2026-11-25', periode_fin: '2026-11-30' })], { today: '2026-11-30' });
  assert.deepEqual(sameDay.lignes.map((ligne) => [ligne.echeance_id, ligne.date]), [[10, '2026-11-30'], [9, '2026-12-16']]);

  // MOBI : un point de vente déjà planifié ce jour-là est déplacé.
  const mobi = proposePlanning([e(1, { cible: 'mobi', point_vente_uid: 'pv-1', periode_fin: '2026-12-03' })], {
    today: '2026-11-30', existingMobi: [{ date_prevue: '2026-12-02', creneau: 'matin', point_vente_uid: 'pv-1', technicien_id: '8', statut: 'planifiee' }],
  });
  assert.equal(mobi.lignes[0].date, '2026-12-03');
});

test('lignes, états et avancement', () => {
  const echeance = { periode_debut: '2026-12-01', periode_fin: '2026-12-31' };
  assert.equal(ligneError({ date: '2026-12-05', creneau: 'matin', technicien_id: '7' }, echeance, '2026-11-30'), null);
  assert.match(ligneError({ date: '2027-01-05', creneau: 'matin', technicien_id: '7' }, echeance, '2026-11-30'), /hors de la période/);
  assert.match(ligneError({ date: '2026-12-05', creneau: 'matin' }, echeance, '2026-12-06'), /passée/);

  const rows = [
    { id: 1, cible: '20xx', statut: 'planifiee', planning_ref: 10, agence_code: '001', agence_nom: 'Gombe', technicien_id: '7', technicien_nom: 'Ali' },
    { id: 2, cible: '20xx', statut: 'planifiee', planning_ref: 11, agence_code: '001', agence_nom: 'Gombe', technicien_id: '7', technicien_nom: 'Ali' },
    { id: 3, cible: 'mobi', statut: 'planifiee', planning_ref: 20, agence_code: '002', agence_nom: 'Limete', technicien_id: '8', technicien_nom: 'Binta' },
    { id: 4, cible: 'mobi', statut: 'a_planifier', periode_fin: '2026-11-20', agence_code: '002', agence_nom: 'Limete', technicien_id: '8', technicien_nom: 'Binta' },
    { id: 5, cible: 'mobi', statut: 'a_planifier', periode_fin: '2026-12-31', agence_code: '002', agence_nom: 'Limete', technicien_id: '8', technicien_nom: 'Binta' },
    { id: 6, cible: '20xx', statut: 'annulee', agence_code: '001', agence_nom: 'Gombe' },
  ];
  const context = {
    today: '2026-11-30',
    planning20xx: new Map([['10', 'effectuee'], ['11', 'non_effectuee']]),
    planningMobi: new Map([['20', { statut: 'planifiee', date_prevue: '2026-12-03' }]]),
  };
  assert.deepEqual(rows.map((row) => echeanceEtat(row, context)), [
    ECHEANCE_ETATS.REALISEE, ECHEANCE_ETATS.EN_RETARD, ECHEANCE_ETATS.PLANIFIEE, ECHEANCE_ETATS.NON_PLANIFIEE, ECHEANCE_ETATS.A_PLANIFIER, ECHEANCE_ETATS.ANNULEE,
  ]);
  const progress = campaignProgress(rows, context);
  assert.deepEqual(progress.total, { total: 6, a_planifier: 1, non_planifiee: 1, planifiee: 1, en_retard: 1, realisee: 1, annulee: 1 });
  assert.equal(progress.tauxPlanification, 60); // 3 sur 5 utiles
  assert.equal(progress.tauxRealisation, 20);
  assert.deepEqual(progress.byTechnicien.map((row) => [row.label, row.total, row.realisee]), [['Ali', 2, 1], ['Binta', 3, 0], ['Sans technicien', 1, 0]]);
});

test('état de suivi d’une campagne', () => {
  const p = (counts) => ({ total: { total: 0, a_planifier: 0, non_planifiee: 0, planifiee: 0, en_retard: 0, realisee: 0, annulee: 0, ...counts } });
  const lancee = { statut: 'lancee' };
  assert.equal(campaignHealth({ statut: 'brouillon' }, p({})).key, 'a_lancer');
  assert.equal(campaignHealth(lancee, p({ total: 4, en_retard: 1, a_planifier: 2, realisee: 1 })).key, 'en_retard');
  assert.equal(campaignHealth(lancee, p({ total: 3, non_planifiee: 1, planifiee: 2 })).key, 'en_retard');
  assert.equal(campaignHealth(lancee, p({ total: 3, a_planifier: 1, planifiee: 2 })).key, 'a_planifier');
  assert.equal(campaignHealth(lancee, p({ total: 3, planifiee: 2, realisee: 1 })).key, 'dans_les_temps');
  assert.equal(campaignHealth(lancee, p({ total: 3, realisee: 2, annulee: 1 })).key, 'realisee');
  assert.equal(campaignHealth({ statut: 'cloturee' }, p({ total: 3, realisee: 2, annulee: 1 })).key, 'cloturee');
  assert.equal(campaignHealth({ statut: 'cloturee' }, p({ total: 3, realisee: 1, annulee: 1, planifiee: 1 })).key, 'cloturee_incomplete');
  assert.equal(campaignHealth({ statut: 'annulee' }, p({ total: 3, annulee: 3 })).key, 'annulee');
});

test('proposition : période trop courte, débordement réparti jusqu’à la fin de la campagne', () => {
  // Période d'un jour (lundi 30/11, ancien découpage), technicien déjà pris ce jour et le 01/12 ;
  // la campagne court jusqu'au 30/12 : une intervention par jour libre, étalées sur décembre.
  const oneDay = (id, extra) => e(id, { periode_debut: '2026-11-30', periode_fin: '2026-11-30', ...extra });
  const items = [
    oneDay(1, { agence_id: '1' }), oneDay(2, { cible: 'mobi', point_vente_uid: 'pv-3' }), oneDay(3, { agence_id: '3', agence_nom: 'PCD' }),
    oneDay(4, { agence_id: '3', agence_nom: 'PCD', cible: 'mobi', point_vente_uid: 'pv-1' }), oneDay(5, { agence_id: '3', agence_nom: 'PCD', cible: 'mobi', point_vente_uid: 'pv-4' }),
  ];
  const existing20xx = [
    { date_planification: '2026-11-30', creneau: 'matin', technicien_id: '7', agence_id: '9', statut: 'planifiee' },
    { date_planification: '2026-12-01', creneau: 'matin', technicien_id: '7', agence_id: '9', statut: 'planifiee' },
  ];
  const { lignes, nonPlacees } = proposePlanning(items, { today: '2026-11-30', existing20xx, campagneFin: '2026-12-30' });
  assert.deepEqual(nonPlacees, []);
  assert.equal(lignes.length, 5);
  const dates = lignes.map((ligne) => ligne.date);
  assert.equal(new Set(dates).size, 5); // une par jour
  assert.ok(lignes.every((ligne) => ligne.hors_periode && !ligne.surcharge && ligne.creneau === 'matin'));
  assert.ok(dates.every((day) => day > '2026-12-01' && day <= '2026-12-30' && !isWeekend(day)));
  // Étalées : du début à la fin du mois, pas groupées en début de mois.
  assert.ok(dates[0] <= '2026-12-07' && dates[4] >= '2026-12-21', dates.join(' '));

  // Lignes : après la période, permis jusqu'à la fin de la campagne seulement.
  const echeance = { periode_debut: '2026-11-30', periode_fin: '2026-11-30' };
  assert.equal(ligneError({ date: '2026-12-15', creneau: 'matin', technicien_id: '7' }, echeance, '2026-11-30', '2026-12-30'), null);
  assert.match(ligneError({ date: '2027-01-04', creneau: 'matin', technicien_id: '7' }, echeance, '2026-11-30', '2026-12-30'), /fin de la campagne/);
  assert.match(ligneError({ date: '2026-12-15', creneau: 'matin', technicien_id: '7' }, echeance, '2026-11-30'), /hors de la période/);
});

test('rappel au technicien : message selon l’état de l’intervention', () => {
  const campagne = { nom: 'Préventive décembre' };
  const mobi = { cible: 'mobi', code_point_vente: 'PV-001', agence_nom: 'Gombe', technicien_nom: 'Ali Traoré', periode_debut: '2026-12-01', periode_fin: '2026-12-31' };
  const msg = (etat, prevue, echeance = mobi) => campaignReminderMessage({ campagne, echeance, etat, prevue, creneauLabel: (value) => ({ matin: 'Matin' }[value]) });
  assert.equal(msg('planifiee', { date: '2026-12-08', creneau: 'matin' }),
    "Bonjour Ali Traoré, l'intervention MOBI PV-001 (Gombe) de la campagne « Préventive décembre » est prévue le 2026-12-08 (matin). Merci de bien la réaliser à cette date.");
  assert.match(msg('en_retard', { date: '2026-12-02' }), /était prévue le 2026-12-02 et n'a pas encore été réalisée/);
  assert.match(msg('a_planifier', null, { cible: '20xx', agence_nom: 'Limete', periode_debut: '2026-12-01', periode_fin: '2026-12-31' }),
    /^Bonjour, l'intervention 20XX Limete de la campagne « Préventive décembre » est à planifier du 2026-12-01 au 2026-12-31/);
  assert.match(msg('non_planifiee'), /n'a pas été planifiée/);
});
