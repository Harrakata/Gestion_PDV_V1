import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignProgress, proposePlanning } from '../../src/features/campagnes/campagnesModel.js';
import { filterBoardItems, groupBoardItemsByDay } from '../../src/lib/planningBoard.js';

// Gros volumes : les règles pures restent rapides et justes (pas de calcul quadratique caché).

test('proposition : 2 000 interventions, 20 techniciens, période courte qui déborde', () => {
  const echeances = Array.from({ length: 2000 }, (_, i) => ({
    id: i + 1, cible: i % 3 ? '20xx' : 'mobi', agence_id: String(i % 400), agence_nom: `Agence ${i % 400}`,
    point_vente_uid: `pv-${i}`, code_point_vente: `PV-${i}`, periode_debut: '2026-12-01', periode_fin: '2026-12-31',
    rang: 1, technicien_id: String(1 + (i % 20)), technicien_nom: `Tech ${1 + (i % 20)}`,
  }));
  const start = performance.now();
  const { lignes, nonPlacees } = proposePlanning(echeances, { today: '2026-11-30', campagneFin: '2027-03-31' });
  const elapsed = performance.now() - start;
  assert.equal(lignes.length + nonPlacees.length, 2000);
  assert.equal(nonPlacees.length, 0);
  // Une intervention par jour et par technicien tant que c'est possible : 100 par technicien
  // sur ~85 jours ouvrés (décembre à mars) → quelques jours doublés au plus.
  const perDay = new Map();
  lignes.forEach((ligne) => perDay.set(`${ligne.technicien_id}|${ligne.date}`, (perDay.get(`${ligne.technicien_id}|${ligne.date}`) || 0) + 1));
  assert.ok(Math.max(...perDay.values()) <= 2, 'au plus 2 interventions le même jour');
  assert.ok(lignes.every((ligne) => ligne.date >= '2026-12-01' && ligne.date <= '2027-03-31'));
  assert.ok(elapsed < 2000, `${Math.round(elapsed)} ms`);
});

test('calendrier : 20 000 interventions filtrées et regroupées rapidement', () => {
  const items = Array.from({ length: 20000 }, (_, i) => ({
    key: String(i), date: `2026-12-${String(1 + (i % 28)).padStart(2, '0')}`, creneau: i % 2 ? 'matin' : 'apres_midi', cible: i % 3 ? '20xx' : 'mobi',
    titre: `Agence ${i % 500}`, region: i % 2 ? 'Nord' : 'Sud', agenceNom: `Agence ${i % 500}`, pointVente: i % 3 ? '' : `PV-${i % 900}`,
    technicienId: String(i % 50), technicienNom: `Tech ${i % 50}`, etat: 'a_venir', campagneNom: i % 4 ? '' : 'Campagne A', zoneNom: `Zone ${i % 10}`,
  }));
  const start = performance.now();
  const filtered = filterBoardItems(items, { region: ['Nord'], terminal: ['20xx', 'pv:PV-3'], campagne: [], zone: [] }, 'agence 1');
  const byDay = groupBoardItemsByDay(filtered);
  const elapsed = performance.now() - start;
  assert.ok(filtered.length > 0);
  assert.ok(Object.keys(byDay).length <= 28);
  assert.ok(elapsed < 500, `${Math.round(elapsed)} ms`);
});

test('avancement : 30 000 interventions de campagne comptées rapidement', () => {
  const echeances = Array.from({ length: 30000 }, (_, i) => ({
    id: i, cible: i % 2 ? '20xx' : 'mobi', statut: i % 5 ? 'planifiee' : 'a_planifier', planning_ref: i,
    periode_fin: '2026-12-31', technicien_id: String(i % 40), technicien_nom: `Tech ${i % 40}`, agence_code: String(i % 600), agence_nom: `Agence ${i % 600}`,
  }));
  const planningMobi = new Map(echeances.filter((e) => e.cible === 'mobi').map((e) => [String(e.id), { statut: e.id % 3 ? 'planifiee' : 'realisee', date_prevue: '2026-12-15' }]));
  const start = performance.now();
  const progress = campaignProgress(echeances, { today: '2026-12-01', planning20xx: new Map(), planningMobi });
  const elapsed = performance.now() - start;
  assert.equal(progress.total.total, 30000);
  assert.equal(progress.byTechnicien.length, 40);
  assert.equal(progress.byAgence.length, 600);
  assert.ok(elapsed < 1000, `${Math.round(elapsed)} ms`);
});
