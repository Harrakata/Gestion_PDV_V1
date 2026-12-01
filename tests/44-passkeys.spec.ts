import { test, expect, type Page } from '@playwright/test';
import { sessionFor, simulateBackend, type Account, type Row } from './helpers/simulatedBackend';

// Connexion par empreinte ou visage (clé d'accès), sur une base simulée et avec le lecteur
// d'empreinte virtuel de Chromium : activation dans le profil, choix proposé à la connexion,
// retrait, et rien de visible tant que la fonctionnalité est désactivée ou sur ordinateur.
// Réservée à la version mobile : les tests se font avec un navigateur de téléphone Android.
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const account: Account = { id: 'auth-technicien', email: 'technicien@exemple.test', password: 'motdepasse-test' };
const technicien: Row = { id: 7, nom: 'Traoré', prenom: 'Ali', email: account.email, matricule: 'T-7', telephone: '70 00 00 07', auth_user_id: account.id, statut: 'Actif' };
const FEATURE_ON = { id: 1, key: 'functionalites_espaces', value: { 'connexion-biometrique': true } };
const tablesWith = (enabled: boolean): Record<string, Row[]> => ({ techniciens: [technicien], app_settings: enabled ? [FEATURE_ON] : [] });
const DEVICE_KEY = 'gpdv:passkey:espace-technicien';
const PASSKEY_BUTTON = /Se connecter avec l'empreinte ou le visage/;

const b64url = (text: string) => Buffer.from(text).toString('base64url');
const menuOf = (page: Page) => page.getByRole('navigation', { name: /^Menu · / });
const submit = (page: Page) => page.locator('main form button[type="submit"], form button[type="submit"]').first();

/** Lecteur d'empreinte de l'appareil, simulé : accepte sans geste. */
const addAuthenticator = async (page: Page) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
};

/** Clés d'accès de Supabase Auth (/auth/v1/passkeys), simulées. */
const passkeyServer = async (page: Page) => {
  const state = { keys: [] as Row[], calls: [] as string[] };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route(/\/auth\/v1\/passkeys/, (route) => {
    const request = route.request();
    const method = request.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = new URL(request.url()).pathname.split('/passkeys')[1] || '';
    state.calls.push(`${method} ${path || '/'}`);
    if (path === '/registration/options') {
      return route.fulfill({ headers: cors, json: { challenge_id: 'inscription-1', options: {
        challenge: b64url('defi-inscription'), rp: { name: 'Gestion PDV', id: 'localhost' },
        user: { id: b64url(account.id), name: account.email, displayName: 'Ali Traoré' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }], timeout: 60000,
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      } } });
    }
    if (path === '/registration/verify') {
      const key = { id: 'pk-1', friendly_name: null, created_at: '2026-12-01T10:00:00Z', last_used_at: null };
      state.keys.push(key);
      return route.fulfill({ headers: cors, json: key });
    }
    if (path === '/authentication/options') {
      return route.fulfill({ headers: cors, json: { challenge_id: 'connexion-1', options: { challenge: b64url('defi-connexion'), rpId: 'localhost', userVerification: 'required', allowCredentials: [], timeout: 60000 } } });
    }
    if (path === '/authentication/verify') return route.fulfill({ headers: cors, json: sessionFor(account) });
    const id = path.slice(1);
    if (method === 'PATCH') {
      state.keys = state.keys.map((key) => (key.id === id ? { ...key, friendly_name: request.postDataJSON()?.friendly_name } : key));
      return route.fulfill({ headers: cors, json: state.keys.find((key) => key.id === id) || {} });
    }
    if (method === 'DELETE') {
      state.keys = state.keys.filter((key) => key.id !== id);
      return route.fulfill({ status: 204, headers: cors });
    }
    return route.fulfill({ headers: cors, json: state.keys });
  });
  return state;
};

const signInWithPassword = async (page: Page) => {
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(account.email);
  await page.getByLabel(/^Mot de passe/).first().fill(account.password);
  await submit(page).click();
  await expect(menuOf(page)).toBeVisible();
};
const openSecurity = async (page: Page) => {
  await page.locator('.space-sidebar-card').getByRole('button', { name: 'Profil' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: /Sécurité/ }).click();
  return dialog;
};
const closeDialog = async (page: Page) => {
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
};
const signOut = async (page: Page) => {
  await page.getByRole('button', { name: 'Déconnexion' }).first().click();
  await expect(menuOf(page)).toHaveCount(0);
};

test.describe('Connexion par empreinte ou visage (base simulée)', () => {
  test.use({ userAgent: ANDROID });

  test('activée dans le profil, proposée à la connexion, puis retirée', async ({ page }) => {
    await addAuthenticator(page);
    const backend = await simulateBackend(page, { accounts: [account], tables: tablesWith(true) });
    const server = await passkeyServer(page);
    await page.goto('/espace-technicien');
    // Rien d'activé sur cet appareil : seul le mot de passe est proposé.
    await expect(page.getByRole('textbox', { name: /^(Email|Identifiant)/ })).toBeVisible();
    await expect(page.getByRole('button', { name: PASSKEY_BUTTON })).toHaveCount(0);
    await signInWithPassword(page);

    // Profil → Sécurité : en tête de l'onglet, un interrupteur active la méthode sur ce téléphone.
    let dialog = await openSecurity(page);
    const section = dialog.locator('[data-passkey-settings]');
    await expect(section).toBeVisible();
    const box = await section.boundingBox();
    const passwordBox = await dialog.getByLabel(/^Nouveau mot de passe/).boundingBox();
    expect(box!.y, 'avant le changement de mot de passe').toBeLessThan(passwordBox!.y);
    const toggle = section.getByRole('switch', { name: 'Connexion par empreinte ou visage sur cet appareil' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(section.locator('[data-passkey-hint]')).toContainText('Activée sur cet appareil (Android · Chrome)');
    await expect(section.locator('[data-passkey]'), 'cet appareil n’est pas listé parmi les autres').toHaveCount(0);
    expect(server.calls).toEqual(expect.arrayContaining(['POST /registration/options', 'POST /registration/verify', 'PATCH /pk-1']));
    const device = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), DEVICE_KEY);
    expect(device).toMatchObject({ passkeyId: 'pk-1', userId: account.id, email: account.email });
    await closeDialog(page);
    await signOut(page);

    // Connexion : la connexion rapide d'abord (compte reconnu, e-mail masqué), le mot de passe à un geste.
    await page.goto('/espace-technicien');
    await expect(page.locator('[data-passkey-account]')).toHaveText('te•••@exemple.test');
    await expect(page.getByLabel(/^Mot de passe/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Utiliser le mot de passe' }).click();
    await expect(page.getByLabel(/^Mot de passe/).first()).toBeVisible();
    await page.getByRole('button', { name: "Utiliser l'empreinte ou le visage" }).click();
    await page.getByRole('button', { name: PASSKEY_BUTTON }).click();
    await expect(menuOf(page)).toBeVisible();
    expect(server.calls).toEqual(expect.arrayContaining(['POST /authentication/options', 'POST /authentication/verify']));
    expect(backend.signIns).toEqual([account.email]); // le mot de passe n'a servi qu'une fois

    // Désactivation : la clé est supprimée du compte et l'appareil ne propose plus l'empreinte.
    dialog = await openSecurity(page);
    await dialog.locator('[data-passkey-settings]').getByRole('switch').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Désactiver', exact: true }).click();
    // Pendant la confirmation, le profil est masqué aux lecteurs d'écran : on attend le résultat réel.
    await expect(page.getByText('Connexion par empreinte ou visage désactivée').first()).toBeVisible();
    await expect(page.locator('[data-passkey-settings] [role="switch"]')).toHaveAttribute('aria-checked', 'false');
    expect(server.calls).toContain('DELETE /pk-1');
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), DEVICE_KEY)).toBeNull();
    await closeDialog(page);
    await signOut(page);
    await page.goto('/espace-technicien');
    await expect(page.getByLabel(/^Mot de passe/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: PASSKEY_BUTTON })).toHaveCount(0);
    expect(backend.errors).toEqual([]);
  });

  test('désactivée : ni choix à la connexion, ni section dans le profil, aucun appel', async ({ page }) => {
    await addAuthenticator(page);
    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ passkeyId: 'pk-1', userId: 'auth-technicien', at: '2026-12-01' })), DEVICE_KEY);
    const backend = await simulateBackend(page, { accounts: [account], tables: tablesWith(false) });
    const server = await passkeyServer(page);
    await page.goto('/espace-technicien');
    await expect(page.getByRole('textbox', { name: /^(Email|Identifiant)/ })).toBeVisible();
    await backend.settle();
    await expect(page.getByRole('button', { name: PASSKEY_BUTTON })).toHaveCount(0);
    await signInWithPassword(page);
    const dialog = await openSecurity(page);
    await expect(dialog.getByRole('button', { name: /Mettre à jour le mot de passe/ })).toBeVisible();
    await expect(dialog.locator('[data-passkey-settings]')).toHaveCount(0);
    expect(server.calls).toEqual([]);
    expect(backend.errors).toEqual([]);
  });

  test('chef d’agence : le choix est proposé dès la première étape', async ({ page }) => {
    await addAuthenticator(page);
    const chef = { id: 12, matricule: 'C1', nom: 'Traoré', prenom: 'Issa', email: 'chef@exemple.test', agenceEnCharge: 'Gombe', codePDV: '001', auth_user_id: 'auth-chef', is_current: true };
    const chefAccount: Account = { id: 'auth-chef', email: chef.email, password: 'motdepasse-test' };
    await page.addInitScript(() => localStorage.setItem('gpdv:passkey:espace-chef-agence', JSON.stringify({ passkeyId: 'pk-9', userId: 'auth-chef', at: '2026-12-01' })));
    const backend = await simulateBackend(page, { accounts: [chefAccount], tables: { chefs_agence: [chef], agences: [{ id: 1, nom: 'Gombe', codePDV: '001', is_current: true }], app_settings: [FEATURE_ON] } });
    // Serveur où les clés d'accès ne sont pas activées.
    await page.route(/\/auth\/v1\/passkeys/, (route) => route.fulfill({ status: 404, json: { error_code: 'passkey_not_found', msg: 'passkey not found' } }));
    await page.goto('/espace-chef-agence');
    const button = page.getByRole('button', { name: PASSKEY_BUTTON });
    await expect(button).toBeVisible();
    await button.click();
    // Refus du serveur : message lisible, on reste sur l'écran de connexion ; le mot de passe reste possible.
    await expect(page.getByText(/Connexion par empreinte ou visage impossible/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Utiliser le mot de passe' }).click();
    await expect(page.getByRole('textbox', { name: /^(Email|Identifiant)/ })).toBeVisible();
    expect(backend.signIns).toEqual([]);
    expect(backend.errors).toEqual([]);
  });
});

test.describe('Sur ordinateur', () => {
  test.use({ userAgent: DESKTOP });

  test('jamais proposée, même activée et avec un lecteur d’empreinte (Windows Hello)', async ({ page }) => {
    await addAuthenticator(page);
    await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ passkeyId: 'pk-1', userId: 'auth-technicien', at: '2026-12-01' })), DEVICE_KEY);
    const backend = await simulateBackend(page, { accounts: [account], tables: tablesWith(true) });
    const server = await passkeyServer(page);
    await page.goto('/espace-technicien');
    await expect(page.getByRole('textbox', { name: /^(Email|Identifiant)/ })).toBeVisible();
    await backend.settle();
    await expect(page.getByRole('button', { name: PASSKEY_BUTTON })).toHaveCount(0);
    await signInWithPassword(page);
    const dialog = await openSecurity(page);
    await expect(dialog.getByRole('button', { name: /Mettre à jour le mot de passe/ })).toBeVisible();
    await expect(dialog.locator('[data-passkey-settings]')).toHaveCount(0);
    expect(server.calls).toEqual([]);
    expect(backend.errors).toEqual([]);
  });
});
