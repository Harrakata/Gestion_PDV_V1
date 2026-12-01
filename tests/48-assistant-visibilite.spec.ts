import { test, expect, type Page } from '@playwright/test';
import { simulateBackend, type Account } from './helpers/simulatedBackend';

// Assistant flottant : seulement dans un espace, une fois connecté, et s'il n'est pas masqué dans
// le profil (Préférences). Jamais sur l'écran de connexion ni sur les pages publiques.
const account: Account = { id: 'auth-technicien', email: 'technicien@exemple.test', password: 'motdepasse-test' };
const technicien = { id: 7, nom: 'Traoré', prenom: 'Ali', email: account.email, matricule: 'T-7', auth_user_id: account.id, statut: 'Actif' };
const launcher = (page: Page) => page.getByRole('button', { name: 'Ouvrir l’assistant', exact: true });

test('écran de connexion et pages publiques : pas d’assistant ; connecté dans l’espace : assistant', async ({ page }) => {
  await simulateBackend(page, { accounts: [account], tables: { techniciens: [technicien] } });
  await page.goto('/espace-technicien');
  await expect(page.getByRole('textbox', { name: /^(Email|Identifiant)/ })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(launcher(page)).toHaveCount(0);
  await page.goto('/pointage');
  await page.waitForTimeout(800);
  await expect(launcher(page)).toHaveCount(0);

  await page.goto('/espace-technicien');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(account.email);
  await page.getByLabel(/^Mot de passe/).first().fill(account.password);
  await page.locator('form button[type="submit"]').first().click();
  await expect(launcher(page)).toBeVisible();
});
