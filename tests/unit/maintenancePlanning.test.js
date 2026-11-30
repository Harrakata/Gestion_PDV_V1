import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./_aliasLoader.mjs', import.meta.url);
const {
  buildMaintenancePlanningRows, extractMaintenancePlanningDateKey, getMaintenanceShiftFromDateTime,
} = await import('../../src/lib/maintenancePlanning.js');

// Ancienne recherche (parcours complet), gardée ici comme référence du résultat attendu.
const naiveMatches = (entry, interventions, terminauxById) => interventions
  .filter((intervention) => intervention.statut !== 'Annulée'
    && String(intervention.technicien_id) === String(entry.technicien_id)
    && extractMaintenancePlanningDateKey(intervention.date_intervention) === extractMaintenancePlanningDateKey(entry.date_planification)
    && getMaintenanceShiftFromDateTime(intervention.date_intervention) === entry.creneau
    && String(terminauxById[String(intervention.terminal_id)]?.agence_id || '') === String(entry.agence_id))
  .map((intervention) => intervention.id)
  .sort();

// Données pseudo-aléatoires reproductibles.
const random = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const dataset = (planningCount, interventionCount, rand) => {
  const pad = (n) => String(n).padStart(2, '0');
  const dayOf = (i) => `2026-12-${pad(1 + (i % 28))}`;
  const terminaux = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, agence_id: 1 + (i % 40) }));
  const terminauxById = Object.fromEntries(terminaux.map((terminal) => [String(terminal.id), terminal]));
  const planningEntries = Array.from({ length: planningCount }, (_, i) => ({
    id: i + 1, date_planification: dayOf(Math.floor(rand() * 28)), creneau: rand() < 0.5 ? 'matin' : 'apres_midi',
    agence_id: 1 + Math.floor(rand() * 40), technicien_id: 1 + Math.floor(rand() * 25), statut: rand() < 0.05 ? 'annulee' : 'planifiee',
  }));
  const interventions = Array.from({ length: interventionCount }, (_, i) => ({
    id: `i${i}`, technicien_id: 1 + Math.floor(rand() * 25), terminal_id: 1 + Math.floor(rand() * 300),
    date_intervention: `${dayOf(Math.floor(rand() * 28))}T${pad(7 + Math.floor(rand() * 10))}:15:00`,
    statut: rand() < 0.1 ? 'Annulée' : 'Validée',
  }));
  return { planningEntries, interventions, terminauxById };
};

test('planning 20XX : interventions rattachées identiques à l’ancienne recherche', () => {
  const { planningEntries, interventions, terminauxById } = dataset(400, 2000, random(7));
  const rows = buildMaintenancePlanningRows({ planningEntries, interventions, terminauxById });
  assert.equal(rows.length, planningEntries.length);
  let matched = 0;
  for (const row of rows) {
    const expected = naiveMatches(row, interventions, terminauxById);
    assert.deepEqual(row.matchedInterventions.map((intervention) => intervention.id).sort(), expected, `ligne ${row.id}`);
    if (expected.length) matched += 1;
    // L'intervention la plus récente d'abord.
    const dates = row.matchedInterventions.map((intervention) => new Date(intervention.date_intervention).getTime());
    assert.deepEqual(dates, [...dates].sort((a, b) => b - a));
  }
  assert.ok(matched > 0, 'le jeu de données doit contenir des correspondances');
});

test('planning 20XX : gros volume traité rapidement (index, pas de parcours croisé)', () => {
  const { planningEntries, interventions, terminauxById } = dataset(5000, 20000, random(11));
  const start = performance.now();
  const rows = buildMaintenancePlanningRows({ planningEntries, interventions, terminauxById });
  const elapsed = performance.now() - start;
  assert.equal(rows.length, 5000);
  // Ancien calcul : 100 millions de comparaisons ; l'index reste bien sous la seconde.
  assert.ok(elapsed < 1500, `${Math.round(elapsed)} ms`);
});
