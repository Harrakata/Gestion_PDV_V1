import { test, expect, type Page } from '@playwright/test';
import { EXPLOITATION_ACCESS_LEVELS, EXPLOITATION_MENU_PERMISSIONS, buildDefaultAppSpaceProfilePermissions } from '../src/lib/exploitationProfiles.js';
import { simulateBackend, type Row } from './helpers/simulatedBackend';

// Paramètres : chaque section se règle par profil. Aucun accès = masquée, Lecture = consultable
// sans modification, Écriture = modifiable ; les autres sections ne changent pas.
const { WRITE, READ, NONE } = EXPLOITATION_ACCESS_LEVELS;
const write = Object.fromEntries(EXPLOITATION_MENU_PERMISSIONS.map(({ path }: any) => [path, WRITE]));
const tables: Record<string, Row[]> = {
  app_settings: [
    { id: 1, key: 'general', value: { creneauxPointage: [{ debut: '08:00', fin: '09:00' }], rappelActif: true, sessionDureeMinutes: 60 } },
    { id: 2, key: 'powerbi_ccope_url', value: { iframeUrl: 'https://app.powerbi.com/reportEmbed?reportId=1' } },
  ],
};
const main = (page: Page) => page.locator('.app-space-main');
const section = (page: Page, name: RegExp) => main(page).getByRole('button', { name }).first();

const open = async (page: Page, permissions: Record<string, string>) => {
  const profile = { id: 'exploitation-1', nom: 'Diallo', prenom: 'Awa', email: 'exploitation@exemple.test', auth_user_id: 'auth-exploitation', statut: 'Actif', permissions: { ...write, ...permissions } };
  const backend = await simulateBackend(page, { accounts: [{ id: 'auth-exploitation', email: profile.email, password: 'motdepasse-test' }], tables: { ...tables, profils_exploitation: [profile] } });
  await page.goto('/espace-exploitation/parametres');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(profile.email);
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await page.locator('main form button[type="submit"], form button[type="submit"]').first().click();
  await expect(page.getByRole('heading', { name: 'Paramètres', exact: true })).toBeVisible();
  await backend.settle();
  return backend;
};

test('une section en Aucun accès est masquée, en Lecture consultable sans modification', async ({ page }) => {
  const backend = await open(page, { 'parametres.powerbi': NONE, 'parametres.langue': READ });
  await expect(section(page, /^Rapports Power BI/)).toHaveCount(0);

  await section(page, /^Langue/).click();
  await expect(main(page).getByRole('button', { name: /^Enregistrer la langue/ })).toHaveCount(0);

  // Les autres sections restent modifiables.
  await section(page, /^Pointage/).click();
  await expect(main(page).getByRole('button', { name: /^Enregistrer les paramètres de pointage/ })).toBeEnabled();
  expect(backend.writes()).toEqual([]);
  expect(backend.errors).toEqual([]);
});

test('Paramètres en Lecture : toutes les sections en lecture, même réglées en Écriture', async ({ page }) => {
  await open(page, { parametres: READ, 'parametres.pointage': WRITE });
  await section(page, /^Pointage/).click();
  await expect(main(page).getByRole('button', { name: /^Enregistrer les paramètres de pointage/ })).toHaveCount(0);
});

test('Utilisateurs et Fonctionnalités : onglet masqué, identité en lecture, fonctionnalités modifiables', async ({ page }) => {
  const profile = { id: 'exploitation-1', nom: 'Diallo', prenom: 'Awa', email: 'exploitation@exemple.test', auth_user_id: 'auth-exploitation', statut: 'Actif',
    permissions: { ...write, 'profils-exploitation.modeles': NONE, 'profils-exploitation.identite': READ } };
  const backend = await simulateBackend(page, { accounts: [{ id: 'auth-exploitation', email: profile.email, password: 'motdepasse-test' }], tables: { ...tables, profils_exploitation: [profile] } });
  await page.goto('/espace-exploitation/profils-exploitation');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(profile.email);
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await page.locator('main form button[type="submit"], form button[type="submit"]').first().click();
  await expect(page.getByRole('tab', { name: 'Utilisateurs', exact: true })).toBeVisible();
  await backend.settle();
  await expect(page.getByRole('tab', { name: 'Profils Utilisateurs', exact: true })).toHaveCount(0);
  // Les fonctionnalités ont leur propre menu (Configuration), plus d'onglet dans Utilisateurs.
  await expect(main(page).getByRole('tab', { name: 'Fonctionnalités', exact: true })).toHaveCount(0);
  const configuration = page.getByRole('navigation', { name: /^Menu · / }).locator('.space-menu-item');
  await expect(configuration.filter({ hasText: /^Utilisateurs$/ })).toHaveCount(1);
  await configuration.filter({ hasText: /^Fonctionnalités$/ }).first().click();
  await expect(page).toHaveURL(/\/espace-exploitation\/fonctionnalites$/);
  await backend.settle();
  // Identité client : consultable, enregistrement impossible.
  await expect(main(page).getByRole('button', { name: /Sauvegarder l.identité/ })).toBeDisabled();
  // Fonctionnalités et espaces : toujours modifiables.
  await page.getByRole('tab', { name: 'Espaces', exact: true }).click();
  await expect(main(page).getByRole('switch').first()).toBeEnabled();
  expect(backend.writes()).toEqual([]);
  expect(backend.errors).toEqual([]);
});

test('aucune section autorisée : message explicite', async ({ page }) => {
  const none = Object.fromEntries(['pointage', 'formules', 'powerbi', 'langue', 'ressources', 'cloture-caisse', 'sms', 'theme', 'mobile'].map((key) => [`parametres.${key}`, NONE]));
  await open(page, none);
  await expect(main(page).getByText('Aucune section autorisée')).toBeVisible();
});

test('Fonctionnalités : par domaine, recherche et interrupteurs', async ({ page }) => {
  const profile = { id: 'exploitation-1', nom: 'Diallo', prenom: 'Awa', email: 'exploitation@exemple.test', auth_user_id: 'auth-exploitation', statut: 'Actif', permissions: write };
  const backend = await simulateBackend(page, { accounts: [{ id: 'auth-exploitation', email: profile.email, password: 'motdepasse-test' }], tables: { ...tables, profils_exploitation: [profile] } });
  await page.goto('/espace-exploitation/fonctionnalites');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(profile.email);
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await page.locator('main form button[type="submit"], form button[type="submit"]').first().click();
  await expect(main(page).getByRole('heading', { name: 'Fonctionnalités' }).first()).toBeVisible();
  await backend.settle();
  await main(page).getByRole('tab', { name: 'Fonctionnalités', exact: true }).click();

  const panel = main(page).locator('[data-fonctionnalites]');
  await expect(panel.locator('[data-groupe-fonctionnalites]')).toHaveCount(5);
  // Sous-fonctionnalités GPS : réglables seulement quand la vérification GPS est active.
  const gps = panel.locator('[data-fonctionnalite="geolocation_verification"]');
  await expect(gps.getByRole('switch', { name: 'GPS · Terminaux MOBI' })).toBeDisabled();
  await gps.getByRole('switch', { name: 'Vérification GPS sur site' }).click();
  await expect(gps.getByRole('switch', { name: 'Vérification GPS sur site' })).toHaveAttribute('aria-checked', 'true');
  await expect(gps.getByRole('switch', { name: 'GPS · Terminaux MOBI' })).toBeEnabled();
  await expect.poll(() => JSON.stringify(backend.writes())).toContain('"geolocation_verification":true');

  await panel.getByRole('textbox', { name: 'Rechercher une fonctionnalité' }).fill('cloture');
  await expect(panel.locator('li[data-fonctionnalite]')).toHaveCount(1);
  await expect(panel.getByRole('switch', { name: 'Clôture de caisse' })).toBeVisible();
  expect(backend.errors).toEqual([]);
});

test('Fonctionnalités : espaces avec interrupteur, onglets dépliables et recherche', async ({ page }) => {
  const profile = { id: 'exploitation-1', nom: 'Diallo', prenom: 'Awa', email: 'exploitation@exemple.test', auth_user_id: 'auth-exploitation', statut: 'Actif', permissions: write };
  const backend = await simulateBackend(page, { accounts: [{ id: 'auth-exploitation', email: profile.email, password: 'motdepasse-test' }], tables: { ...tables, profils_exploitation: [profile] } });
  await page.goto('/espace-exploitation/fonctionnalites');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(profile.email);
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await page.locator('main form button[type="submit"], form button[type="submit"]').first().click();
  await expect(main(page).getByRole('heading', { name: 'Fonctionnalités' }).first()).toBeVisible();
  await backend.settle();
  await page.getByRole('tab', { name: 'Espaces', exact: true }).click();

  const panel = main(page).locator('[data-espaces]');
  await expect(panel.locator('li[data-espace]')).toHaveCount(7);
  // Exploitation : toujours disponible, sans interrupteur d'espace.
  await expect(panel.locator('[data-espace="espace-exploitation"] > div').first().getByRole('switch')).toHaveCount(0);
  // Couper l'espace Technicien enregistre le réglage.
  const technicien = panel.locator('[data-espace="espace-technicien"]');
  await technicien.getByRole('switch', { name: 'Espace Technicien' }).click();
  await expect(technicien.getByRole('switch', { name: 'Espace Technicien' })).toHaveAttribute('aria-checked', 'false');
  await expect.poll(() => JSON.stringify(backend.writes())).toContain('"espace-technicien":false');
  // Déplier l'espace : ses onglets, chacun avec son interrupteur.
  await technicien.getByRole('button', { name: /Espace Technicien/ }).click();
  await expect(technicien.locator('[data-onglet]').first()).toBeVisible();
  // Exploitation, groupe Configuration : Utilisateurs se coupe, Fonctionnalités reste toujours disponible.
  const exploitation = panel.locator('[data-espace="espace-exploitation"]');
  await exploitation.getByRole('button', { name: /Espace Exploitation/ }).click();
  await expect(exploitation.getByRole('switch', { name: 'Utilisateurs', exact: true })).toBeVisible();
  await expect(exploitation.locator('[data-onglet="espace-exploitation:fonctionnalites"]')).toContainText('Toujours disponible');
  await expect(exploitation.locator('[data-onglet="espace-exploitation:fonctionnalites"]').getByRole('switch')).toHaveCount(0);
  // Recherche d'un onglet : seuls les espaces qui l'ont, dépliés.
  await panel.getByRole('textbox', { name: 'Rechercher un espace ou un onglet' }).fill('Ma zone');
  await expect(panel.locator('[data-onglet="espace-technicien:ma-zone"]')).toBeVisible();
  expect(backend.errors).toEqual([]);
});

test('Paramètres → Notification SMS : étapes activables, message avec variables, enregistrement', async ({ page }) => {
  const backend = await open(page, {});
  await section(page, /^Notification SMS/).click();
  const panel = main(page).locator('[data-sms-parieur]');
  // Par défaut : les trois SMS historiques seulement.
  await expect(panel).toContainText('3 / 7');
  const soumise = panel.locator('[data-sms-etape="submitted"]');
  await soumise.getByRole('switch', { name: 'Demande soumise' }).click();
  const message = soumise.getByRole('textbox');
  await message.fill('Bonjour {prenom}, demande {code} reçue. {cod}');
  await expect(soumise).toContainText('Bonjour Moussa, demande PG-2026-0042 reçue.');
  await expect(soumise).toContainText('Variable inconnue');
  await main(page).getByRole('button', { name: 'Enregistrer les SMS' }).click();
  await expect.poll(() => backend.writes().filter((write) => write.table === 'app_settings').length).toBe(1);
  const saved = backend.writes().find((write) => write.table === 'app_settings')!.body;
  expect(saved.key ?? 'sms_parieur').toBe('sms_parieur');
  expect(saved.value.etapes.submitted).toEqual({ actif: true, message: 'Bonjour {prenom}, demande {code} reçue. {cod}' });
  expect(saved.value.etapes.authorized.actif).toBe(true);
  expect(backend.errors).toEqual([]);
});

// ── Super utilisateurs (Fonctionnalités → Super utilisateurs) ──
const superUser = { id: 'super-1', nom: 'Kader', prenom: 'Abdoul', email: 'super@exemple.test', auth_user_id: 'auth-super', statut: 'Actif', permissions: write, super_utilisateur: true };
const clientUser = { id: 'client-1', nom: 'Diallo', prenom: 'Awa', email: 'client@exemple.test', auth_user_id: 'auth-client', statut: 'Actif', permissions: write, super_utilisateur: false };
// superExist : réponse de la base à « existe-t-il un super utilisateur ? » (true, false, ou fonction absente).
const signInAs = async (page: Page, who: typeof superUser, { superExist = true as boolean | 'absente', plafond = null as Record<string, string> | null } = {}) => {
  const backend = await simulateBackend(page, {
    accounts: [{ id: who.auth_user_id, email: who.email, password: 'motdepasse-test' }],
    tables: {
      ...tables,
      app_settings: plafond ? [...tables.app_settings, { id: 9, key: 'droits_accordables', value: { plafond } }] : tables.app_settings,
      profils_exploitation: [superUser, clientUser],
    },
  });
  await page.route(/rest\/v1\/rpc\/super_utilisateurs_existent/, (route) => (superExist === 'absente'
    ? route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Could not find the function public.super_utilisateurs_existent' } })
    : route.fulfill({ json: superExist })));
  await page.goto('/espace-exploitation/fonctionnalites');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(who.email);
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await page.locator('main form button[type="submit"], form button[type="submit"]').first().click();
  await expect(main(page).getByRole('heading', { name: 'Fonctionnalités' }).first()).toBeVisible();
  await backend.settle();
  return backend;
};

test('super utilisateur : sous-onglet réservé, transfert d’un profil et plafond des droits', async ({ page }) => {
  const backend = await signInAs(page, superUser);
  await main(page).getByRole('tab', { name: 'Super utilisateurs' }).click();
  const panel = main(page).locator('[data-super-utilisateurs]');
  await expect(panel.locator('[data-super="super-1"]')).toContainText('Abdoul Kader');
  await expect(panel.locator('[data-super="client-1"]')).toHaveCount(0);
  // Transfert d'un profil du client.
  await panel.getByRole('combobox').first().click();
  await page.getByRole('option', { name: /Awa Diallo/ }).click();
  await panel.getByRole('button', { name: 'Transférer en super utilisateur' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Transférer' }).click();
  await expect.poll(() => backend.writes().filter((w) => w.table === 'profils_exploitation').length).toBe(1);
  expect(backend.writes().find((w) => w.table === 'profils_exploitation')).toMatchObject({ method: 'PATCH', body: { super_utilisateur: true } });
  // Plafond : Paramètres en lecture au plus.
  await panel.locator('[data-plafond-groupe="configuration"] > button').click();
  await panel.locator('[data-plafond="parametres"]').getByRole('radio', { name: 'Lecture' }).click();
  await expect(panel.locator('[data-plafond-compteur]')).toContainText('1');
  await panel.getByRole('button', { name: 'Enregistrer le plafond' }).click();
  await expect.poll(() => backend.writes().filter((w) => w.table === 'app_settings').length).toBe(1);
  expect(backend.writes().find((w) => w.table === 'app_settings')!.body).toMatchObject({ key: 'droits_accordables', value: { plafond: { parametres: 'read' } } });
  expect(backend.errors).toEqual([]);
});

test('utilisateur du client : ni sous-onglet Super utilisateurs, ni super utilisateurs dans Utilisateurs', async ({ page }) => {
  // Un super utilisateur existe déjà (la base le dit ; ses fiches restent invisibles).
  const backend = await signInAs(page, clientUser, { superExist: true });
  await expect(main(page).getByRole('tab', { name: 'Super utilisateurs' })).toHaveCount(0);
  await page.goto('/espace-exploitation/profils-exploitation');
  await backend.settle();
  await expect(main(page).getByText('client@exemple.test').first()).toBeVisible();
  await expect(main(page).getByText('super@exemple.test')).toHaveCount(0);
  expect(backend.errors).toEqual([]);
});

test('aucun super utilisateur : le sous-onglet permet de nommer le premier (soi-même)', async ({ page }) => {
  const backend = await simulateBackend(page, {
    accounts: [{ id: clientUser.auth_user_id, email: clientUser.email, password: 'motdepasse-test' }],
    tables: { ...tables, profils_exploitation: [{ ...clientUser }, { ...clientUser, id: 'client-2', prenom: 'Fanta', nom: 'Keita', email: 'f@exemple.test', auth_user_id: null }] },
  });
  // La base répond qu'aucun super utilisateur n'existe.
  await page.route(/rest\/v1\/rpc\/super_utilisateurs_existent/, (route) => route.fulfill({ json: false }));
  await page.goto('/espace-exploitation/fonctionnalites');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(clientUser.email);
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await page.locator('main form button[type="submit"], form button[type="submit"]').first().click();
  await backend.settle();
  await main(page).getByRole('tab', { name: 'Super utilisateurs' }).click();
  const panel = main(page).locator('[data-super-utilisateurs]');
  await expect(panel.locator('[data-premier-super]')).toBeVisible();
  await expect(panel.getByText('Droits accordables par le client')).toHaveCount(0);
  await panel.getByRole('combobox').first().click();
  await page.getByRole('option', { name: /Awa Diallo/ }).click();
  await panel.getByRole('button', { name: 'Transférer en super utilisateur' }).click();
  await expect(page.getByRole('dialog')).toContainText('Vous aurez un accès total');
  await page.getByRole('dialog').getByRole('button', { name: 'Transférer' }).click();
  await expect.poll(() => backend.writes().filter((w) => w.table === 'profils_exploitation').length).toBe(1);
  expect(backend.writes().find((w) => w.table === 'profils_exploitation')).toMatchObject({ method: 'PATCH', body: { super_utilisateur: true }, query: expect.stringContaining('client-1') });
  expect(backend.errors).toEqual([]);
});

test('super utilisateurs non installés : le sous-onglet l’indique au lieu de rester invisible', async ({ page }) => {
  await signInAs(page, clientUser, { superExist: 'absente' });
  await main(page).getByRole('tab', { name: 'Super utilisateurs' }).click();
  await expect(main(page).getByText('Super utilisateurs non installés')).toBeVisible();
});

test('super utilisateur : créer et modifier un super utilisateur (fiche et compte)', async ({ page }) => {
  const backend = await signInAs(page, superUser);
  const calls: any[] = [];
  await page.route('**/functions/v1/admin-manage-user', (route) => {
    const body = route.request().postDataJSON();
    calls.push(body);
    return route.fulfill({ json: body.action === 'create' ? { user: { id: 'auth-nouveau', email: body.email }, created: true } : { ok: true } });
  });
  await main(page).getByRole('tab', { name: 'Super utilisateurs' }).click();
  const panel = main(page).locator('[data-super-utilisateurs]');
  // Création.
  await panel.getByRole('button', { name: 'Créer' }).click();
  const dialog = page.locator('[data-super-editeur]');
  await dialog.getByLabel('Prénom').fill('Moussa');
  await dialog.getByLabel('Nom', { exact: true }).fill('Traoré');
  await dialog.getByLabel('E-mail de connexion').fill('Moussa@Exemple.test');
  await dialog.getByLabel('Mot de passe initial').fill('court');
  await expect(dialog.getByRole('button', { name: 'Créer le super utilisateur' })).toBeDisabled();
  await dialog.getByLabel('Mot de passe initial').fill('MotDePasse!1');
  await dialog.getByRole('button', { name: 'Créer le super utilisateur' }).click();
  await expect.poll(() => backend.writes().filter((w) => w.table === 'profils_exploitation').length).toBe(1);
  expect(calls[0]).toMatchObject({ action: 'create', email: 'moussa@exemple.test', table: 'profils_exploitation' });
  expect(backend.writes()[0]).toMatchObject({ method: 'POST', body: { nom: 'Traoré', prenom: 'Moussa', email: 'moussa@exemple.test', super_utilisateur: true, auth_user_id: 'auth-nouveau' } });
  expect(JSON.stringify(backend.writes()[0].body)).not.toContain('MotDePasse');
  // Modification : sans mot de passe, le compte garde le sien.
  await panel.getByRole('button', { name: 'Modifier Abdoul Kader' }).click();
  await dialog.getByLabel('Téléphone').fill('0700000000');
  await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(() => backend.writes().filter((w) => w.table === 'profils_exploitation').length).toBe(2);
  expect(backend.writes()[1]).toMatchObject({ method: 'PATCH', body: { telephone: '0700000000', super_utilisateur: true } });
  expect(calls).toHaveLength(1);
  expect(backend.errors).toEqual([]);
});

test('Utilisateurs : le total d’onglets (« sur N ») est celui que le client peut accorder', async ({ browser }) => {
  const totalShown = async (plafond: Record<string, string> | null) => {
    const page = await browser.newPage();
    const backend = await signInAs(page, clientUser, { plafond });
    await page.goto('/espace-exploitation/profils-exploitation');
    await backend.settle();
    const text = await main(page).locator('[data-access-total]').first().textContent();
    expect(backend.errors).toEqual([]);
    await page.close();
    return Number(String(text).replace(/\D/g, ''));
  };
  const all = await totalShown(null);
  const limited = await totalShown({ parametres: NONE });
  const closed = Object.keys(buildDefaultAppSpaceProfilePermissions('espace-exploitation', NONE)).filter((key) => key === 'parametres' || key.startsWith('parametres.')).length;
  expect(closed).toBeGreaterThan(1);
  expect(limited).toBe(all - closed);
});

test('Utilisateurs : les onglets fermés au client ne sont pas proposés, même par un super utilisateur', async ({ page }) => {
  const backend = await signInAs(page, superUser, { plafond: { parametres: NONE } });
  await page.goto('/espace-exploitation/profils-exploitation');
  await backend.settle();
  await main(page).getByRole('button', { name: 'Ajouter' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Configuration', exact: true }).click();
  await expect(dialog.getByRole('cell', { name: '└Profils et comptes' })).toBeVisible();
  await expect(dialog.getByRole('cell', { name: /^Paramètres$/ })).toHaveCount(0);
  await expect(dialog.getByRole('cell', { name: /Pointage, rappels et session/ })).toHaveCount(0);
  expect(backend.errors).toEqual([]);
});
