import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ACTION_KINDS, ELEMENT_TYPES, ROLES, ZONE_ETATS, affectationError, buildZoneActions, buildZoneResolver, classifyAffectations,
  describeEvent, nextChange, perimeterPlan, planChangeNow, planEnd, reminderMessage, responsibleAt, summarizeActions, zoneEtat,
  zonesOfTechnicien,
} from '../../src/features/zones/zonesModel.js';

const NOW = Date.parse('2026-11-29T10:00:00Z');
const iso = (value) => new Date(value).toISOString();
const day = (offset) => iso(NOW + offset * 24 * 3600 * 1000);

const titulaire = { id: 't1', zone_id: 'z1', technicien_id: '7', technicien_nom: 'Ali Traoré', role: ROLES.TITULAIRE, debut: day(-30), fin: null };
const remplacant = { id: 'r1', zone_id: 'z1', technicien_id: '9', technicien_nom: 'Binta Sow', role: ROLES.REMPLACANT, debut: day(-1), fin: day(2) };
const futur = { id: 't2', zone_id: 'z1', technicien_id: '8', technicien_nom: 'Moussa Keita', role: ROLES.TITULAIRE, debut: day(10), fin: null };

test('responsable : le remplaçant en période prend la main, sinon le titulaire', () => {
  assert.equal(responsibleAt([titulaire, remplacant], NOW).responsable.id, 'r1');
  assert.equal(responsibleAt([titulaire, remplacant], NOW).titulaire.id, 't1');
  assert.equal(responsibleAt([titulaire, remplacant], Date.parse(day(3))).responsable.id, 't1');
  assert.equal(responsibleAt([{ ...titulaire, annulee: true }], NOW).responsable, null);
  // [debut, fin) : à l'instant de fin, la période ne couvre plus.
  assert.equal(responsibleAt([remplacant], Date.parse(day(2))).responsable, null);
});

test('périodes classées et prochain changement', () => {
  const groups = classifyAffectations([titulaire, remplacant, futur, { ...futur, id: 'x', annulee: true }, { ...titulaire, id: 'old', debut: day(-90), fin: day(-30) }], NOW);
  assert.deepEqual(groups.enCours.map((row) => row.id), ['r1', 't1']);
  assert.deepEqual(groups.programmees.map((row) => row.id), ['t2']);
  assert.deepEqual(groups.passees.map((row) => row.id), ['old']);
  assert.deepEqual(groups.annulees.map((row) => row.id), ['x']);
  const next = nextChange([titulaire, remplacant, futur], NOW);
  assert.equal(next.type, 'fin');
  assert.equal(next.affectation.id, 'r1');
});

test('saisie d’une période : technicien, dates et chevauchement du même rôle', () => {
  assert.equal(affectationError({ technicien_id: '', debut: day(0) }), 'Choisissez un technicien.');
  assert.equal(affectationError({ technicien_id: '8', debut: '' }), 'Indiquez le début de la période.');
  assert.equal(affectationError({ technicien_id: '8', debut: day(2), fin: day(1) }), 'La fin doit suivre le début.');
  assert.match(affectationError({ technicien_id: '8', role: ROLES.TITULAIRE, debut: day(1), fin: day(5) }, [titulaire]), /titulaire est déjà en charge.*Ali Traoré/);
  // Un remplaçant peut couvrir la période d'un titulaire.
  assert.equal(affectationError({ technicien_id: '8', role: ROLES.REMPLACANT, debut: day(3), fin: day(5) }, [titulaire, remplacant]), null);
  assert.match(affectationError({ technicien_id: '8', role: ROLES.REMPLACANT, debut: day(1), fin: day(5) }, [remplacant]), /remplaçant est déjà prévu/);
  // Modifier une période ne la compare pas à elle-même ; une période annulée ne gêne pas.
  assert.equal(affectationError({ ...titulaire, fin: day(5) }, [titulaire]), null);
  assert.equal(affectationError({ technicien_id: '8', debut: day(1) }, [{ ...titulaire, annulee: true }]), null);
  // Fins et débuts qui se touchent ne se chevauchent pas.
  assert.equal(affectationError({ technicien_id: '8', debut: day(2), fin: day(4) }, [{ ...remplacant, role: ROLES.TITULAIRE }]), null);
});

test('changement immédiat : la période en cours se termine, la nouvelle s’arrête avant la suivante programmée', () => {
  const plan = planChangeNow({ affectations: [titulaire, futur], technicien: { id: 5, prenom: 'Awa', nom: 'Diallo' }, at: NOW });
  assert.deepEqual(plan.close, { id: 't1', fin: iso(NOW) });
  assert.equal(plan.open.technicien_id, '5');
  assert.equal(plan.open.technicien_nom, 'Awa Diallo');
  assert.equal(plan.open.debut, iso(NOW));
  assert.equal(plan.open.fin, futur.debut);
  assert.equal(affectationError(plan.open, [{ ...titulaire, fin: plan.close.fin }, futur]), null);
  assert.equal(planChangeNow({ affectations: [titulaire], technicien: { id: 7 }, at: NOW }).error, 'Ce technicien est déjà en charge de la zone.');
  assert.equal(planChangeNow({ affectations: [], technicien: { id: 5 }, at: NOW }).close, null);
});

test('terminer une période : maintenant si elle a commencé, annulée sinon', () => {
  assert.deepEqual(planEnd(titulaire, NOW), { patch: { fin: iso(NOW) } });
  assert.deepEqual(planEnd(futur, NOW), { patch: { annulee: true } });
  assert.ok(planEnd({ ...titulaire, fin: day(-1) }, NOW).error);
});

test('périmètre : ajout, retrait et déplacement depuis une autre zone', () => {
  const openRows = [
    { id: 'p1', zone_id: 'z1', element_type: ELEMENT_TYPES.AGENCE, element_cle: '001', element_nom: 'Gombe' },
    { id: 'p2', zone_id: 'z1', element_type: ELEMENT_TYPES.AGENCE, element_cle: '002', element_nom: 'Kalaban' },
    { id: 'p3', zone_id: 'z2', element_type: ELEMENT_TYPES.AGENCE, element_cle: '003', element_nom: 'Sikasso' },
    { id: 'old', zone_id: 'z1', element_type: ELEMENT_TYPES.AGENCE, element_cle: '009', element_nom: 'Fermée', fin: day(-5) },
  ];
  const plan = perimeterPlan({
    zoneId: 'z1',
    openRows,
    wanted: [
      { element_type: ELEMENT_TYPES.AGENCE, element_cle: ' 001 ', element_nom: 'Gombe' },
      { element_type: ELEMENT_TYPES.AGENCE, element_cle: '003', element_nom: 'Sikasso' },
      { element_type: ELEMENT_TYPES.PVM, element_cle: 'PV-12', element_nom: 'PV-12', agence_nom: 'Gombe' },
    ],
  });
  assert.deepEqual(plan.close.sort(), ['p2', 'p3']);
  assert.deepEqual(plan.open.map((row) => `${row.element_type}:${row.element_cle}`), ['agence:003', 'point_vente_mobi:PV-12']);
  assert.deepEqual(plan.moved.map((item) => item.fromZoneId), ['z2']);
});

const zones = [{ id: 'z1', nom: 'Bamako Nord', statut: 'active' }, { id: 'z2', nom: 'Sud', statut: 'active' }, { id: 'z3', nom: 'Ancienne', statut: 'archivee' }];
const perimetre = [
  { id: 'p1', zone_id: 'z1', element_type: 'agence', element_cle: '001' },
  { id: 'p2', zone_id: 'z2', element_type: 'agence', element_cle: '002' },
  { id: 'p3', zone_id: 'z2', element_type: 'point_vente_mobi', element_cle: 'PV-2' },
  { id: 'p4', zone_id: 'z3', element_type: 'agence', element_cle: '003' },
];
const agences = [{ id: 1, nom: 'Gombé', codePDV: '001' }, { id: 2, nom: 'Kalaban', codePDV: '002' }, { id: 3, nom: 'Sikasso', codePDV: '003' }];
const pvms = [
  { codePointVente: 'PV-1', agenceNom: 'Gombé', terminalReference: 'M-1' }, // zone de son agence
  { codePointVente: 'PV-2', agenceNom: 'Gombé', terminalReference: 'M-2' }, // listé dans la zone Sud
];
const resolver = buildZoneResolver({ zones, perimetre, agences, pvms });

test('résolution : agence par codePDV, point de vente listé sinon zone de son agence, zone archivée ignorée', () => {
  assert.equal(resolver.zoneOfAgenceNom(' gombe '), 'z1');
  assert.equal(resolver.zoneOfAgenceId(2), 'z2');
  assert.equal(resolver.zoneOfAgenceNom('Sikasso'), null);
  assert.equal(resolver.zoneOfMobiRef('M-1'), 'z1');
  assert.equal(resolver.zoneOfMobiRef('M-2'), 'z2');
  assert.deepEqual(resolver.pvmsOf('z2').map((pvm) => [pvm.codePointVente, pvm.explicit]), [['PV-2', true]]);
  assert.equal(resolver.zoneOfTicket({ agence_nom: 'Gombé' }), 'z1');
  assert.equal(resolver.zoneOfTicket({ agence_nom: 'Gombé', terminal_kind: 'mobi', terminal_reference: 'M-2' }), 'z2');
  assert.equal(resolver.zoneOfTicket({ agence_nom: 'Gombé', zone_id: 'z2' }), 'z2');
  assert.equal(resolver.zoneOfTicket({ agence_nom: 'Gombé', zone_id: 'z3' }), null);
});

test('actions en attente : tickets actifs, maintenances non effectuées ou proches, préventives ; retards d’abord', () => {
  const tickets = [
    { id: 10, code: 'INC-1', titre: 'Imprimante', statut: 'ouvert', agence_nom: 'Gombé', created_at: day(-3), priorite: 'urgente' },
    { id: 11, titre: 'Écran', statut: 'en_cours', agence_nom: 'Gombé', assigne_a_id: '7', created_at: day(-1) },
    { id: 12, titre: 'Résolu', statut: 'resolu', agence_nom: 'Gombé' },
    { id: 13, titre: 'Ailleurs', statut: 'ouvert', agence_nom: 'Kalaban' },
  ];
  const planning = [
    { id: 20, agence_id: 1, agence_nom: 'Gombé', date_planification: day(-2), execution: 'non_effectuee' },
    { id: 21, agence_id: 1, agence_nom: 'Gombé', date_planification: day(3), execution: 'planifiee' },
    { id: 22, agence_id: 1, agence_nom: 'Gombé', date_planification: day(30), execution: 'planifiee' }, // trop loin
    { id: 23, agence_id: 1, agence_nom: 'Gombé', date_planification: day(-1), execution: 'effectuee' },
  ];
  const dueTerminals = [{ terminalId: 30, agenceId: 1, reference: 'T-30', agenceNom: 'Gombé' }, { terminalId: 31, agenceId: 2 }];
  const actions = buildZoneActions({ zoneId: 'z1', resolver, tickets, planning, dueTerminals, isOverdue: (ticket) => ticket.priorite === 'urgente', at: NOW });
  assert.deepEqual(actions.map((action) => action.key), ['ticket-10', 'planning-20', 'ticket-11', 'planning-21', 'preventive-30']);
  const summary = summarizeActions(actions);
  assert.deepEqual(summary, { total: 5, retard: 2, tickets: 2, aAssigner: 1, planning: 2, nonEffectuees: 1, preventives: 1 });
  assert.equal(actions.find((action) => action.kind === ACTION_KINDS.TICKET && action.ref === '10').aAssigner, true);
});

test('état de zone', () => {
  const someone = { technicien_id: '7' };
  assert.equal(zoneEtat({ zone: { statut: 'archivee' }, responsable: someone, summary: { total: 0 } }), ZONE_ETATS.ARCHIVEE);
  assert.equal(zoneEtat({ zone: {}, responsable: null, summary: { total: 0 } }), ZONE_ETATS.SANS_TECHNICIEN);
  assert.equal(zoneEtat({ zone: {}, responsable: someone, summary: { total: 3, retard: 1 } }), ZONE_ETATS.EN_RETARD);
  assert.equal(zoneEtat({ zone: {}, responsable: someone, summary: { total: 3, retard: 0 } }), ZONE_ETATS.EN_ATTENTE);
  assert.equal(zoneEtat({ zone: {}, responsable: someone, summary: { total: 0, retard: 0 } }), ZONE_ETATS.A_JOUR);
});

test('vue technicien : zones en charge, remplacement en cours, périodes programmées', () => {
  const all = [titulaire, remplacant, futur, { ...titulaire, id: 't9', zone_id: 'z2', technicien_id: '7', debut: day(-5) }];
  const mine = zonesOfTechnicien(all, 7, NOW);
  assert.deepEqual(mine.current.map((item) => [item.zoneId, item.responsable, item.remplacePar?.technicien_nom || null]).sort(), [['z1', false, 'Binta Sow'], ['z2', true, null]]);
  assert.deepEqual(zonesOfTechnicien(all, '9', NOW).current.map((item) => [item.zoneId, item.responsable]), [['z1', true]]);
  assert.deepEqual(zonesOfTechnicien(all, '8', NOW).upcoming.map((item) => item.affectation.id), ['t2']);
});

test('historique et rappels : libellés', () => {
  assert.deepEqual(describeEvent({ type: 'element_ajoute', details: { element_type: 'agence', element_cle: '001', element_nom: 'Gombé' } }), { titre: 'Agence ajoutée', detail: 'Gombé (001)' });
  const affected = describeEvent({ type: 'technicien_affecte', details: { role: 'remplacant', technicien_nom: 'Binta Sow', debut: 'D1', fin: 'D2', motif: 'Congé' } }, (value) => `[${value}]`);
  assert.deepEqual(affected, { titre: 'Remplaçant affecté', detail: 'Binta Sow · [D1] → [D2] · « Congé »' });
  assert.equal(describeEvent({ type: 'zone_modifiee', details: { avant: { nom: 'A' }, apres: { nom: 'B' } } }).detail, 'Nom : A → B');
  const message = reminderMessage({ kind: ACTION_KINDS.TICKET, ref: '10', code: 'INC-1', titre: 'Imprimante', agenceNom: 'Gombé', retard: true }, 'Bamako Nord');
  assert.equal(message, 'Zone Bamako Nord — Le ticket INC-1 (Gombé) attend votre intervention : Imprimante. Cette action est en retard.');
});
