import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./_aliasLoader.mjs', import.meta.url);
const { isGeoEnabledForScreen } = await import('../../src/lib/geolocation.js');
const { normalizeAppSpaceFunctionalities } = await import('../../src/lib/exploitationProfiles.js');
const { interventionPayload } = await import('../../src/features/mobi/mobiMaintenanceModel.js');

const screens = (raw) => {
  const flags = normalizeAppSpaceFunctionalities(raw);
  return ['pointage', 'maintenance', 'mobi'].filter((screen) => isGeoEnabledForScreen(flags, screen));
};

test('GPS : désactivé par défaut, puis activable écran par écran', () => {
  assert.deepEqual(screens({}), [], 'interrupteur principal désactivé par défaut');
  // Client qui avait déjà activé la vérification : pointage et 20XX restent actifs ; MOBI attend son activation.
  assert.deepEqual(screens({ geolocation_verification: true }), ['pointage', 'maintenance']);
  assert.deepEqual(screens({ geolocation_verification: true, geolocation_verification_mobi: true }), ['pointage', 'maintenance', 'mobi']);
  assert.deepEqual(screens({ geolocation_verification: true, geolocation_verification_pointage: false }), ['maintenance']);
  assert.deepEqual(screens({ geolocation_verification: false, geolocation_verification_mobi: true }), [], 'principal coupé : aucun écran');
});

test('MOBI : la position accompagne l’intervention seulement si elle a été prise', () => {
  const draft = {
    type: 'preventive', point: { pointVenteUid: 'pv-1' }, signataireRole: 'guichetiere', signataireNom: 'Fanta Keita',
    signature: 'data:image/png;base64,A', signatureTechnicien: 'data:image/png;base64,T',
  };
  assert.equal('latitude' in interventionPayload(draft, { id: 7 }), false);
  const payload = interventionPayload({ ...draft, geo: { latitude: 4.3, longitude: 15.3, geo_distance_m: 850, geo_verified: false, geo_justification: '  Agence fermée  ' } }, { id: 7 });
  assert.deepEqual(
    [payload.latitude, payload.longitude, payload.geo_distance_m, payload.geo_verified, payload.geo_justification],
    [4.3, 15.3, 850, false, 'Agence fermée'],
  );
});
