import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./_aliasLoader.mjs', import.meta.url);
const { createTechnicienPlanningRepository } = await import('../../src/features/planning/technicienPlanningRepository.js');
const { fetchTerminauxOf } = await import('../../src/lib/terminauxOf.js');

// Faux client Supabase : applique eq / in / ilike / gte / lte et enregistre chaque requête.
const fakeClient = (tables) => {
  const calls = [];
  const from = (table) => {
    const filters = [];
    const call = { table, filters };
    const builder = {
      select: () => builder,
      eq: (column, value) => { filters.push(['eq', column, value]); return builder; },
      in: (column, values) => { filters.push(['in', column, values]); return builder; },
      ilike: (column, value) => { filters.push(['ilike', column, value]); return builder; },
      gte: (column, value) => { filters.push(['gte', column, value]); return builder; },
      lte: (column, value) => { filters.push(['lte', column, value]); return builder; },
      order: () => builder,
      range: async (start, end) => run(start, end),
      then: (resolve, reject) => run(0, Infinity).then(resolve, reject),
    };
    const run = async (start, end) => {
      calls.push(call);
      const rows = (tables[table] || []).filter((row) => filters.every(([op, column, value]) => {
        const cell = row[column];
        if (op === 'eq') return String(cell) === String(value);
        if (op === 'in') return value.map(String).includes(String(cell));
        if (op === 'ilike') return String(cell).toLowerCase() === String(value).toLowerCase();
        if (op === 'gte') return String(cell) >= String(value);
        return String(cell) <= String(value);
      }));
      return { data: rows.slice(start, end + 1), error: null };
    };
    return builder;
  };
  return { client: { from }, calls };
};

test('terminaux : seulement ceux des interventions, par lots', async () => {
  const terminaux = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1, agence_id: 1 }));
  const { client, calls } = fakeClient({ terminaux });
  const interventions = Array.from({ length: 400 }, (_, i) => ({ terminal_id: (i % 320) + 1 }));
  const rows = await fetchTerminauxOf(client, [...interventions, { terminal_id: null }]);
  assert.equal(rows.length, 320);
  assert.equal(calls.length, 3); // 320 identifiants → 3 lots de 150 au plus
  assert.ok(calls.every((call) => call.filters[0][2].length <= 150));
  assert.deepEqual(await fetchTerminauxOf(client, []), []);
});

test('planning consolidé : périmètre en lots, interventions des seuls techniciens planifiés', async () => {
  const agences = Array.from({ length: 200 }, (_, i) => `Agence ${i}`);
  const tables = {
    planning_maintenance: [
      { id: 1, agence_nom: 'Agence 5', technicien_id: 7, date_planification: '2026-12-02', creneau: 'matin', statut: 'planifiee' },
      { id: 2, agence_nom: 'Agence 150', technicien_id: 8, date_planification: '2026-12-03', creneau: 'matin', statut: 'planifiee' },
      { id: 3, agence_nom: 'Hors périmètre', technicien_id: 9, date_planification: '2026-12-03', creneau: 'matin', statut: 'planifiee' },
    ],
    mobi_planning: [{ id: 10, agence_nom: 'Agence 199', technicien_id: '7', date_prevue: '2026-12-04', statut: 'planifiee' }],
    interventions_maintenance: [
      { id: 'a', technicien_id: 7, terminal_id: 1, date_intervention: '2026-12-02T09:00:00', statut: 'Validée' },
      { id: 'b', technicien_id: 9, terminal_id: 2, date_intervention: '2026-12-03T09:00:00', statut: 'Validée' },
    ],
    terminaux: [{ id: 1, agence_id: 1 }, { id: 2, agence_id: 2 }, { id: 3, agence_id: 3 }],
  };
  const { client, calls } = fakeClient(tables);
  const repository = createTechnicienPlanningRepository(client);
  const data = await repository.load({ agenceNoms: agences, from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(data.planning20xx.map((row) => row.id).sort(), [1, 2]);
  assert.deepEqual(data.planningMobi.map((row) => row.id), [10]);
  // 200 agences → 3 lots de 80 au plus, pour chacune des deux tables.
  const planningCalls = calls.filter((call) => call.table === 'planning_maintenance');
  assert.equal(planningCalls.length, 3);
  assert.ok(planningCalls.every((call) => call.filters.find(([op]) => op === 'in')[2].length <= 80));
  // Interventions : techniciens 7 et 8 seulement ; terminaux : ceux de ces interventions.
  assert.deepEqual(data.interventions.map((row) => row.id), ['a']);
  assert.deepEqual(data.terminaux.map((row) => row.id), [1]);
  // Périmètre vide : aucune lecture.
  const before = calls.length;
  assert.deepEqual((await repository.load({ agenceNoms: [], from: '2026-12-01', to: '2026-12-31' })).planning20xx, []);
  assert.equal(calls.length, before);
});
