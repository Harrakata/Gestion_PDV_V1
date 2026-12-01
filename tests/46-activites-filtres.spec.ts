import { test, expect, type Page } from '@playwright/test';
import { EXPLOITATION_ACCESS_LEVELS, EXPLOITATION_MENU_PERMISSIONS } from '../src/lib/exploitationProfiles.js';
import { simulateBackend, type Row } from './helpers/simulatedBackend';

// Activités utilisateurs : barre de filtres (espaces, état selon l'onglet, rôle, appareil, durée),
// compteurs, réinitialisation, et espace figé quand le profil n'en voit qu'un.
const write = Object.fromEntries(EXPLOITATION_MENU_PERMISSIONS.map(({ path }: any) => [path, EXPLOITATION_ACCESS_LEVELS.WRITE]));
const account = { id: 'auth-exploitation', email: 'exploitation@exemple.test', password: 'motdepasse-test' };
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const sessions: Row[] = [
  { id: 's1', user_key: 'u1', user_name: 'Awa Diallo', user_email: account.email, user_role: 'exploitation', space_key: 'espace-exploitation', started_at: minutesAgo(90), last_seen_at: minutesAgo(0), user_agent: WINDOWS },
  { id: 's2', user_key: 'u2', user_name: 'Issa Traoré', user_email: 'chef@exemple.test', user_role: 'chef_agence', space_key: 'espace-chef-agence', started_at: minutesAgo(120), last_seen_at: minutesAgo(100), ended_at: minutesAgo(100), user_agent: ANDROID },
  { id: 's3', user_key: 'u3', user_name: 'Ali Cissé', user_email: 'tech@exemple.test', user_role: 'technicien', space_key: 'espace-technicien', started_at: minutesAgo(3), last_seen_at: minutesAgo(1), user_agent: ANDROID },
];

const open = async (page: Page, permissions: Record<string, string> = write) => {
  const profile = { id: 'e1', nom: 'Diallo', prenom: 'Awa', email: account.email, auth_user_id: account.id, statut: 'Actif', permissions };
  const backend = await simulateBackend(page, { accounts: [account], tables: { profils_exploitation: [profile], activites_sessions: sessions } });
  await page.goto('/espace-exploitation/activites-et-audit');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(account.email);
  await page.getByLabel(/^Mot de passe/).first().fill(account.password);
  await page.locator('form button[type="submit"]').first().click();
  await expect(page.locator('[data-activity-filters]')).toBeVisible();
  await backend.settle();
  return backend;
};
const rowsOf = (page: Page) => page.locator('.app-space-main tbody tr');
const filter = (page: Page, name: string) => page.locator(`[data-activity-${name}-filter] button`).first();
/** Ouvre une liste de filtre, coche une option, referme. */
const choose = async (page: Page, name: string, option: RegExp) => {
  await filter(page, name).click();
  await page.getByRole('option', { name: option }).click();
  await page.keyboard.press('Escape');
};
const optionsOf = async (page: Page, name: string) => {
  await filter(page, name).click();
  const labels = (await page.getByRole('option').allTextContents()).map((text) => text.trim());
  await page.keyboard.press('Escape');
  return labels;
};

test('espaces, état selon l’onglet, rôle / appareil / durée et réinitialisation', async ({ page }) => {
  const backend = await open(page);
  // Tous les espaces proposés, avec leur nombre de sessions en direct.
  expect(await optionsOf(page, 'space')).toEqual(expect.arrayContaining(['Technicien (1)', 'Guichetière (0)', 'Exploitation (1)']));
  // En direct : pas de « Hors ligne » (rien à afficher).
  expect((await optionsOf(page, 'status')).some((label) => label.startsWith('Hors ligne'))).toBe(false);
  await expect(rowsOf(page)).toHaveCount(2);
  await choose(page, 'space', /^Technicien/);
  await expect(rowsOf(page)).toHaveCount(1);
  await expect(rowsOf(page).first()).toContainText('Ali Cissé');

  // Historique : « Hors ligne » apparaît ; le filtre d'espace reste appliqué, puis on réinitialise.
  await page.getByRole('tab', { name: /Historique des sessions/ }).click();
  expect((await optionsOf(page, 'status')).some((label) => label.startsWith('Hors ligne'))).toBe(true);
  await page.getByRole('button', { name: /Réinitialiser \(1\)/ }).click();
  await expect(rowsOf(page)).toHaveCount(3);
  await expect(page.getByRole('button', { name: /Réinitialiser/ })).toHaveCount(0);

  // Appareil puis durée.
  expect(await optionsOf(page, 'device')).toEqual(expect.arrayContaining(['Téléphone / tablette (2)', 'Ordinateur (1)']));
  await choose(page, 'device', /^Téléphone/);
  await expect(rowsOf(page)).toHaveCount(2);
  await choose(page, 'duration', /^Moins de 5 min/);
  await expect(rowsOf(page)).toHaveCount(1);
  await expect(rowsOf(page).first()).toContainText('Ali Cissé');
  await expect(page.getByRole('button', { name: /Réinitialiser \(2\)/ })).toBeVisible();
  expect(backend.errors).toEqual([]);
});

test('profil limité à un espace : le filtre d’espace est figé sur celui-ci', async ({ page }) => {
  const only = Object.fromEntries(['espace-technicien', 'espace-guichetiere', 'espace-chef-agence', 'espace-chef-secteur', 'espace-directeur-regional', 'espace-directeur-general']
    .map((space) => [`activites-et-audit.activites.${space}`, EXPLOITATION_ACCESS_LEVELS.NONE]));
  await open(page, { ...write, ...only });
  await expect(filter(page, 'space')).toBeDisabled();
  await expect(filter(page, 'space')).toContainText('Exploitation');
  await expect(rowsOf(page)).toHaveCount(1);
});

test('droits modifiés pendant la session : appliqués sans se reconnecter', async ({ page }) => {
  const only = Object.fromEntries(['espace-technicien', 'espace-guichetiere', 'espace-chef-agence', 'espace-chef-secteur', 'espace-directeur-regional', 'espace-directeur-general']
    .map((space) => [`activites-et-audit.activites.${space}`, EXPLOITATION_ACCESS_LEVELS.NONE]));
  const profile = { id: 'e1', nom: 'Diallo', prenom: 'Awa', email: account.email, auth_user_id: account.id, statut: 'Actif', permissions: { ...write, ...only } };
  const backend = await simulateBackend(page, { accounts: [account], tables: { profils_exploitation: [profile], activites_sessions: sessions } });
  await page.goto('/espace-exploitation/activites-et-audit');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(account.email);
  await page.getByLabel(/^Mot de passe/).first().fill(account.password);
  await page.locator('form button[type="submit"]').first().click();
  await expect(filter(page, 'space')).toBeDisabled();
  // Le profil reçoit tous les droits (enregistré depuis Profil et Fonctionnalité).
  profile.permissions = write;
  await page.evaluate(() => window.dispatchEvent(new Event('exploitation-profiles-updated')));
  await expect(filter(page, 'space')).toBeEnabled();
  await expect(rowsOf(page)).toHaveCount(2);
  // Mémorisé pour la suite de la session (rechargement de la page).
  await page.reload();
  await expect(filter(page, 'space')).toBeEnabled();
  expect(backend.errors).toEqual([]);
});
