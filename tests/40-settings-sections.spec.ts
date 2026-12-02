import { test, expect, type Page } from '@playwright/test';
import { EXPLOITATION_ACCESS_LEVELS, EXPLOITATION_MENU_PERMISSIONS } from '../src/lib/exploitationProfiles.js';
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

test('Profil et Fonctionnalité : onglet masqué, identité en lecture, fonctionnalités modifiables', async ({ page }) => {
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

  await page.getByRole('tab', { name: 'Fonctionnalités', exact: true }).first().click();
  // Identité client : consultable, enregistrement impossible.
  await expect(main(page).getByRole('button', { name: /Sauvegarder l.identité/ })).toBeDisabled();
  // Fonctionnalités et espaces : toujours modifiables.
  await page.getByRole('tab', { name: 'Espaces', exact: true }).click();
  await expect(main(page).getByRole('button', { name: /^(Activer|Désactiver)/ }).first()).toBeEnabled();
  expect(backend.writes()).toEqual([]);
  expect(backend.errors).toEqual([]);
});

test('aucune section autorisée : message explicite', async ({ page }) => {
  const none = Object.fromEntries(['pointage', 'formules', 'powerbi', 'langue', 'ressources', 'cloture-caisse', 'theme', 'mobile'].map((key) => [`parametres.${key}`, NONE]));
  await open(page, none);
  await expect(main(page).getByText('Aucune section autorisée')).toBeVisible();
});
