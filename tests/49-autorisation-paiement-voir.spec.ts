import { test, expect, type Page } from '@playwright/test';
import { EXPLOITATION_ACCESS_LEVELS, EXPLOITATION_MENU_PERMISSIONS } from '../src/lib/exploitationProfiles.js';
import { simulateBackend, type Row } from './helpers/simulatedBackend';

// Autorisation de paiement de gain : « Voir » ouvre le détail de la ligne choisie et l'amène à l'écran
// (le détail est sous la liste : sans défilement, le clic semblait sans effet).
const permissions = Object.fromEntries(EXPLOITATION_MENU_PERMISSIONS.map(({ path }) => [path, EXPLOITATION_ACCESS_LEVELS.WRITE]));
const demande = (n: number, extra: Row = {}): Row => ({
  id: `d${n}`,
  codeDemande: `PGG-TEST-${n}`,
  prenomGagnant: 'Gagnant',
  nomGagnant: `N${n}`,
  montantGain: 1000000 + n,
  agenceOrigineNom: 'Gombe',
  agencePaiementNom: 'Gombe',
  statutGlobal: 'Payée',
  updated_at: `2026-11-${String(10 + n).padStart(2, '0')}T10:00:00Z`,
  ...extra,
});

const open = async (page: Page) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const backend = await simulateBackend(page, {
    accounts: [{ id: 'auth-exploitation', email: 'exploitation@exemple.test', password: 'motdepasse-test' }],
    tables: {
      agences: [{ id: 'a1', nom: 'Gombe', region: 'Nord', secteur: 'Secteur 1', codePDV: '001', is_current: true }],
      profils_exploitation: [{ id: 'p1', nom: 'Diallo', prenom: 'Awa', email: 'exploitation@exemple.test', auth_user_id: 'auth-exploitation', is_current: true, statut: 'Actif', permissions }],
      demandes_paiement_gain: Array.from({ length: 12 }, (_, i) => demande(i + 1)),
    },
  });
  await page.goto('/espace-exploitation');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill('exploitation@exemple.test');
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await page.locator('form button[type="submit"]').first().click();
  await expect(page.getByRole('navigation', { name: /^Menu · / })).toBeVisible();
  await page.goto('/espace-exploitation/autorisation-paiement-gain');
  await backend.settle();
};

test('« Voir » affiche le détail de la demande choisie à l’écran', async ({ page }) => {
  await open(page);
  const detail = page.getByTestId('demande-detail');
  await expect(detail).toBeVisible();
  await expect(detail).not.toContainText('PGG-TEST-3');

  const row = page.getByRole('row').filter({ hasText: 'PGG-TEST-3' });
  await row.getByRole('button', { name: 'Voir' }).click();
  await expect(detail).toContainText('Détail de la demande PGG-TEST-3');
  await expect(detail).toBeInViewport();
});

test('un clic sur la ligne ouvre aussi le détail', async ({ page }) => {
  await open(page);
  await page.getByRole('row').filter({ hasText: 'PGG-TEST-5' }).getByRole('cell').first().click();
  const detail = page.getByTestId('demande-detail');
  await expect(detail).toContainText('Détail de la demande PGG-TEST-5');
  await expect(detail).toBeInViewport();
});
