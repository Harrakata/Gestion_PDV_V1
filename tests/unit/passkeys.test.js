import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearDevicePasskey, deviceLabel, isMobileDevice, passkeyDeviceKey, passkeyErrorMessage, readDevicePasskey, writeDevicePasskey,
} from '../../src/features/passkeys/passkeysModel.js';
import { createPasskeysRepository, isPasskeyAvailable } from '../../src/features/passkeys/passkeysRepository.js';

const memoryStorage = () => {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    map,
  };
};

test('mémoire de l’appareil : une clé par espace, lecture sûre', () => {
  const storage = memoryStorage();
  assert.equal(readDevicePasskey(storage, 'espace-guichetiere'), null);
  writeDevicePasskey(storage, 'espace-guichetiere', { passkeyId: 'pk-1', userId: 'u-1', label: 'Android · Chrome' });
  const value = readDevicePasskey(storage, 'espace-guichetiere');
  assert.equal(value.passkeyId, 'pk-1');
  assert.equal(value.userId, 'u-1');
  assert.ok(value.at, 'date d’activation posée');
  // Un autre espace du même appareil n'est pas concerné.
  assert.equal(readDevicePasskey(storage, 'espace-technicien'), null);
  clearDevicePasskey(storage, 'espace-guichetiere');
  assert.equal(readDevicePasskey(storage, 'espace-guichetiere'), null);
});

test('mémoire de l’appareil : valeur abîmée, sans utilisateur ou stockage absent → rien', () => {
  const storage = memoryStorage();
  storage.setItem(passkeyDeviceKey('x'), '{pas du json');
  assert.equal(readDevicePasskey(storage, 'x'), null);
  storage.setItem(passkeyDeviceKey('x'), JSON.stringify({ passkeyId: 'pk' }));
  assert.equal(readDevicePasskey(storage, 'x'), null);
  assert.equal(readDevicePasskey(null, 'x'), null);
  assert.doesNotThrow(() => writeDevicePasskey(null, 'x', { userId: 'u' }));
  const broken = { getItem() { throw new Error('bloqué'); }, setItem() { throw new Error('plein'); }, removeItem() { throw new Error('bloqué'); } };
  assert.equal(readDevicePasskey(broken, 'x'), null);
  assert.doesNotThrow(() => writeDevicePasskey(broken, 'x', { userId: 'u' }));
  assert.doesNotThrow(() => clearDevicePasskey(broken, 'x'));
});

test('nom de l’appareil lisible', () => {
  assert.equal(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0'), 'Windows · Edge');
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'), 'Android · Chrome');
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'), 'iPhone / iPad · Safari');
  assert.equal(deviceLabel(''), 'Appareil');
});

test('version mobile seulement : téléphone ou tablette, jamais ordinateur', () => {
  assert.equal(isMobileDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36' }), true);
  assert.equal(isMobileDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1' }), true);
  assert.equal(isMobileDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', maxTouchPoints: 5 }), true, 'iPad (iPadOS)');
  assert.equal(isMobileDevice({ userAgent: 'x', userAgentData: { mobile: true } }), true);
  assert.equal(isMobileDevice({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' }), false, 'Windows Hello exclu');
  assert.equal(isMobileDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', maxTouchPoints: 0 }), false);
  assert.equal(isMobileDevice(null), false);
});

test('messages d’erreur : annulation, doublon, appareil, expiration, serveur', () => {
  assert.match(passkeyErrorMessage({ name: 'NotAllowedError', message: 'The operation either timed out or was not allowed.' }), /annulée/);
  assert.match(passkeyErrorMessage({ name: 'InvalidStateError' }), /déjà enregistré/);
  assert.match(passkeyErrorMessage({ name: 'NotSupportedError' }), /ne permet pas/);
  assert.match(passkeyErrorMessage({ code: 'webauthn_challenge_expired' }), /expiré/);
  assert.match(passkeyErrorMessage({ message: 'Passkeys are disabled for this project' }), /serveur/);
  assert.equal(passkeyErrorMessage({ message: 'Erreur réseau' }), null);
  assert.equal(passkeyErrorMessage(null), null);
});

test('appareil compatible : contexte sécurisé + authentificateur de l’appareil', async () => {
  assert.equal(await isPasskeyAvailable(undefined), false);
  assert.equal(await isPasskeyAvailable({ isSecureContext: true }), false);
  const credential = (value) => ({ isUserVerifyingPlatformAuthenticatorAvailable: async () => value });
  assert.equal(await isPasskeyAvailable({ isSecureContext: false, PublicKeyCredential: credential(true) }), false);
  assert.equal(await isPasskeyAvailable({ isSecureContext: true, PublicKeyCredential: credential(true) }), true);
  assert.equal(await isPasskeyAvailable({ isSecureContext: true, PublicKeyCredential: credential(false) }), false);
  const failing = { isUserVerifyingPlatformAuthenticatorAvailable: async () => { throw new Error('x'); } };
  assert.equal(await isPasskeyAvailable({ isSecureContext: true, PublicKeyCredential: failing }), false);
});

test('dépôt : appels Supabase Auth et erreurs remontées', async () => {
  const calls = [];
  const ok = (data) => async (arg) => { calls.push(arg); return { data, error: null }; };
  const client = {
    auth: {
      registerPasskey: ok({ id: 'pk-1' }),
      signInWithPasskey: ok({ user: { id: 'u-1' }, session: {} }),
      passkey: {
        list: ok([{ id: 'pk-1', friendly_name: 'Windows · Edge' }]),
        update: ok({}),
        delete: ok({}),
      },
    },
  };
  const repo = createPasskeysRepository(client);
  assert.equal((await repo.register()).id, 'pk-1');
  assert.equal((await repo.signIn()).user.id, 'u-1');
  assert.equal((await repo.list()).length, 1);
  await repo.rename('pk-1', 'Mon PC');
  await repo.remove('pk-1');
  assert.deepEqual(calls.slice(-2), [{ passkeyId: 'pk-1', friendlyName: 'Mon PC' }, { passkeyId: 'pk-1' }]);

  const failing = createPasskeysRepository({ auth: { signInWithPasskey: async () => ({ data: null, error: { code: 'webauthn_challenge_expired' } }), passkey: { list: async () => ({ data: { passkeys: [{ id: 'a' }] }, error: null }) } } });
  await assert.rejects(() => failing.signIn(), (error) => error.code === 'webauthn_challenge_expired');
  assert.equal((await failing.list()).length, 1, 'liste sous forme { passkeys } acceptée');
});
