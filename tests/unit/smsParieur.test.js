import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SMS_STEPS, normalizeSmsSettings, renderSmsTemplate, smsSegments, smsStepOfTransition, unknownSmsVariables,
} from '../../src/features/paiementGain/smsParieurModel.js';

test('SMS parieur : sans réglage, seuls les trois SMS historiques sont actifs', () => {
  const settings = normalizeSmsSettings(null);
  const active = SMS_STEPS.filter(({ key }) => settings.etapes[key].actif).map(({ key }) => key);
  assert.deepEqual(active, ['authorized', 'rejected', 'paid']);
  // Un réglage enregistré l'emporte ; un message vide reprend le texte par défaut (traduit).
  const custom = normalizeSmsSettings({ etapes: { submitted: { actif: true, message: 'Bonjour {prenom}' }, paid: { actif: false, message: ' ' } } }, (text) => `EN:${text}`);
  assert.equal(custom.etapes.submitted.actif, true);
  assert.equal(custom.etapes.submitted.message, 'Bonjour {prenom}');
  assert.equal(custom.etapes.paid.actif, false);
  assert.match(custom.etapes.paid.message, /^EN:/);
});

test('SMS parieur : variables remplacées, inconnues signalées, nombre de SMS', () => {
  assert.equal(renderSmsTemplate('{prenom}, gain de {montant} ({code})', { prenom: 'Awa', montant: '10 F', code: 'PG-1' }), 'Awa, gain de 10 F (PG-1)');
  assert.equal(renderSmsTemplate('{prenom}, demande {code}', { prenom: '', code: 'PG-1' }), 'demande PG-1', 'prénom absent : pas de virgule en tête');
  assert.equal(renderSmsTemplate('Code {cod}', { code: 'PG-1' }), 'Code {cod}');
  assert.deepEqual(unknownSmsVariables('{prenom} {cod} {cod} {agence}'), ['cod']);
  assert.equal(smsSegments('x'.repeat(160)), 1);
  assert.equal(smsSegments('x'.repeat(161)), 2);
});

test('SMS parieur : étape déclenchée par chaque changement de statut', () => {
  const step = (transition) => smsStepOfTransition(transition);
  assert.equal(step({ actionType: 'creation_demande', actorType: 'chef_agence', statusBefore: null, statusAfter: 'En attente chef d’agence' }), 'submitted');
  assert.equal(step({ actionType: 'validation_chef', actorType: 'chef_agence', statusBefore: 'a', statusAfter: 'En attente directeur régional' }), 'chef_validated');
  assert.equal(step({ actionType: 'validation', actorType: 'directeur_regional', statusBefore: 'a', statusAfter: 'b' }), 'regional_validated');
  assert.equal(step({ actionType: 'validation', actorType: 'directeur_general', statusBefore: 'a', statusAfter: 'b' }), 'general_validated');
  assert.equal(step({ actionType: 'rejet', actorType: 'directeur_regional', statusBefore: 'a', statusAfter: 'Refusée' }), 'rejected');
  // Envoyés par leur écran (comme avant) : pas de second envoi.
  assert.equal(step({ actionType: 'rejet_chef', actorType: 'chef_agence', statusBefore: 'a', statusAfter: 'Refusée' }), null);
  assert.equal(step({ actionType: 'autorisation', actorType: 'exploitation', statusBefore: 'a', statusAfter: 'Autorisée pour paiement' }), null);
  assert.equal(step({ actionType: 'paiement', actorType: 'agence_paiement', statusBefore: 'a', statusAfter: 'Payée' }), null);
});
