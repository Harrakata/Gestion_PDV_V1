import { test, expect, type Page } from '@playwright/test';
import { simulateBackend, type Account, type Row } from './helpers/simulatedBackend';

// État comptable hors Exploitation, sur une base simulée : chaque espace ne voit que son
// périmètre (agence, secteur, région), sans synchronisation ni rapport Power BI national.
const today = new Date();
const pad = (n: number) => String(n).padStart(2, '0');
const TODAY = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

const account = (id: string): Account => ({ id: `auth-${id}`, email: `${id}@exemple.test`, password: 'motdepasse-test' });
const person = (id: string, extra: Row = {}): Row => ({ id: `${id}-1`, nom: 'Chef', prenom: 'Test', email: `${id}@exemple.test`, matricule: `M-${id}`, auth_user_id: `auth-${id}`, is_current: true, statut: 'Actif', ...extra });
const base: Record<string, Row[]> = {
  agences: [
    { id: 'a1', nom: 'Gombe', region: 'Nord', secteur: 'Secteur 1', codePDV: '001', is_current: true, statut: 'Actif' },
    { id: 'a2', nom: 'Limete', region: 'Nord', secteur: 'Secteur 1', codePDV: '002', is_current: true, statut: 'Actif' },
    { id: 'a3', nom: 'Matadi', region: 'Sud', secteur: 'Secteur 2', codePDV: '003', is_current: true, statut: 'Actif' },
  ],
  regions: [{ id: 'r1', nom: 'Nord' }, { id: 'r2', nom: 'Sud' }],
  secteurs: [{ id: 's1', nom: 'Secteur 1', region: 'Nord', code: 'S1' }, { id: 's2', nom: 'Secteur 2', region: 'Sud', code: 'S2' }],
  guichetieres: [
    { id: 'g1', codePrepose: 'P1', prenom: 'Awa', nom: 'Diallo', agenceAssigne: 'Gombe', is_current: true },
    { id: 'g2', codePrepose: 'P2', prenom: 'Mariam', nom: 'Koné', agenceAssigne: 'Limete', is_current: true },
    { id: 'g3', codePrepose: 'P3', prenom: 'Moussa', nom: 'Traoré', agenceAssigne: 'Matadi', is_current: true },
  ],
  cln_fnir_ccope: ['P1', 'P2', 'P3'].map((operateur, index) => ({ id_ccope: index + 1, operateur, date_op: `${TODAY}T08:00:00`, mt_enr: 1000 * (index + 1), nt_enr: 1 })),
};

const menuOf = (page: Page) => page.getByRole('navigation', { name: /^Menu · / });
const submit = (page: Page) => page.locator('main form button[type="submit"], form button[type="submit"]').first();
const open = async (page: Page, path: string, id: string, tables: Record<string, Row[]>, twoSteps = false) => {
  const backend = await simulateBackend(page, { accounts: [account(id)], tables: { ...base, ...tables } });
  await page.goto(path);
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(`${id}@exemple.test`);
  if (twoSteps) await submit(page).click();
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await submit(page).click();
  await expect(menuOf(page)).toBeVisible();
  await menuOf(page).locator('.space-menu-item').filter({ hasText: 'États comptables' }).first().click();
  await backend.settle();
  return backend;
};
const main = (page: Page) => page.locator('.app-space-main');

test.describe('État comptable par périmètre (base simulée)', () => {
  test("chef d'agence : son agence seulement", async ({ page }) => {
    const backend = await open(page, '/espace-chef-agence', 'chef', { chefs_agence: [person('chef', { id: 12, agenceEnCharge: 'Gombe', codePDV: '001' })] }, true);
    await expect(main(page)).toContainText('Agence : Gombe');
    await expect(main(page)).toContainText('Awa Diallo');
    await expect(main(page)).not.toContainText('Mariam Koné');
    await expect(main(page)).not.toContainText('Moussa Traoré');
    await expect(main(page).getByRole('button', { name: 'Synchroniser' })).toHaveCount(0);
    await expect(main(page).getByRole('tab', { name: /Rapport Power BI/ })).toHaveCount(0);
    expect(backend.writes()).toEqual([]);
    expect(backend.errors).toEqual([]);
  });

  test('chef de secteur : les agences de son secteur', async ({ page }) => {
    const backend = await open(page, '/espace-chef-secteur', 'secteur', { chefs_secteur: [person('secteur', { secteurEnCharge: 'Secteur 1', codeSecteur: 'S1' })] });
    await expect(main(page)).toContainText('Secteur : Secteur 1');
    await expect(main(page)).toContainText('Awa Diallo');
    await expect(main(page)).toContainText('Mariam Koné');
    await expect(main(page)).not.toContainText('Moussa Traoré');
    await expect(main(page).getByRole('button', { name: 'Synchroniser' })).toHaveCount(0);
    expect(backend.writes()).toEqual([]);
    expect(backend.errors).toEqual([]);
  });

  test('directeur régional : sa région', async ({ page }) => {
    const backend = await open(page, '/espace-validation-paiement-gain', 'regional', { validateurs_paiement_gain: [person('regional', { id: 3, fonction: 'Directeur régional', regionAssignee: 'Nord' })] });
    await expect(main(page)).toContainText('Région : Nord');
    await expect(main(page)).toContainText('Mariam Koné');
    await expect(main(page)).not.toContainText('Moussa Traoré');
    expect(backend.errors).toEqual([]);
  });
});
