import { test, expect, type Page } from '@playwright/test';
import { EXPLOITATION_ACCESS_LEVELS, EXPLOITATION_MENU_PERMISSIONS } from '../src/lib/exploitationProfiles.js';
import { simulateBackend, type Account, type Row } from './helpers/simulatedBackend';

// Rapports Power BI : plusieurs rapports nommés (Paramètres), attribués par profil dans Profil et
// Fonctionnalité (un sous-onglet par rapport) et, pour les directeurs, par deux cases.
const write = Object.fromEntries(EXPLOITATION_MENU_PERMISSIONS.map(({ path }: any) => [path, EXPLOITATION_ACCESS_LEVELS.WRITE]));
const account: Account = { id: 'auth-exploitation', email: 'exploitation@exemple.test', password: 'motdepasse-test' };
const reportKey = (id: string) => `chiffres-daffaires.rapport-bi.${id}`;
const embed = (id: string) => `https://app.powerbi.com/reportEmbed?reportId=${id}`;
const REPORTS = {
  reports: [
    { id: 'fin', nom: 'Finance', iframeUrl: embed('fin'), webUrl: '', showWebButton: true, directeurs: { regional: true, general: false } },
    { id: 'com', nom: 'Commercial', iframeUrl: embed('com'), webUrl: '', showWebButton: true, directeurs: { regional: false, general: true } },
  ],
};
const profileWith = (permissions: Record<string, string>) => ({ id: 'e1', nom: 'Diallo', prenom: 'Awa', email: account.email, auth_user_id: account.id, statut: 'Actif', permissions: { ...write, ...permissions } });

const signIn = async (page: Page, path: string, email: string, password: string) => {
  await page.goto(path);
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(email);
  await page.getByLabel(/^Mot de passe/).first().fill(password);
  await page.locator('form button[type="submit"]').first().click();
};
const panel = (page: Page) => page.locator('[data-powerbi-panel]');

test('Exploitation : seuls les rapports attribués au profil, choix entre plusieurs', async ({ page }) => {
  const tables: Record<string, Row[]> = { app_settings: [{ id: 5, key: 'powerbi_ccope_url', value: REPORTS }], profils_exploitation: [profileWith({ [reportKey('fin')]: 'read', [reportKey('com')]: 'none' })] };
  const backend = await simulateBackend(page, { accounts: [account], tables });
  await signIn(page, '/espace-exploitation/chiffres-daffaires?tab=rapport-bi', account.email, account.password);
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toContainText('Finance');
  await expect(panel(page)).not.toContainText('Commercial');
  await expect(panel(page).locator('iframe')).toHaveAttribute('src', embed('fin'));
  // Gardé dans l'application : sorties de la barre Power BI couvertes, pas de bouton vers le navigateur.
  await expect(panel(page).locator('[data-powerbi-cover]')).toHaveCount(2);
  await expect(panel(page).getByRole('button', { name: /Ouvrir dans le navigateur/ })).toHaveCount(0);
  await expect(panel(page).getByRole('button', { name: /Plein écran/ })).toBeVisible();

  // Les deux rapports attribués : un sélecteur, l'iframe suit le choix.
  tables.profils_exploitation = [profileWith({ [reportKey('fin')]: 'read', [reportKey('com')]: 'write' })];
  await page.evaluate(() => window.dispatchEvent(new Event('exploitation-profiles-updated')));
  await panel(page).getByRole('tab', { name: 'Commercial' }).click();
  await expect(panel(page).locator('iframe')).toHaveAttribute('src', embed('com'));
  expect(backend.errors).toEqual([]);
});

test('Exploitation : aucun rapport attribué → message, pas d’iframe', async ({ page }) => {
  const tables: Record<string, Row[]> = { app_settings: [{ id: 5, key: 'powerbi_ccope_url', value: REPORTS }], profils_exploitation: [profileWith({})] };
  await simulateBackend(page, { accounts: [account], tables });
  await signIn(page, '/espace-exploitation/chiffres-daffaires?tab=rapport-bi', account.email, account.password);
  await expect(page.locator('[data-powerbi-empty]')).toContainText('Aucun rapport ne vous est attribué');
  await expect(page.locator('iframe[title="Finance"]')).toHaveCount(0);
});

test('Directeur régional : les rapports cochés « Directeurs régionaux »', async ({ page }) => {
  const regional: Account = { id: 'auth-regional', email: 'regional@exemple.test', password: 'motdepasse-test' };
  const tables: Record<string, Row[]> = {
    app_settings: [{ id: 5, key: 'powerbi_ccope_url', value: REPORTS }],
    validateurs_paiement_gain: [{ id: 31, fonction: 'Directeur régional', nom: 'Keita', prenom: 'Sira', email: regional.email, regionAssignee: 'Nord', statut: 'Actif', auth_user_id: regional.id }],
    regions: [{ id: 'r1', nom: 'Nord' }],
  };
  await simulateBackend(page, { accounts: [regional], tables });
  await signIn(page, '/espace-validation-paiement-gain', regional.email, regional.password);
  await page.getByRole('navigation', { name: /^Menu · / }).locator('.space-menu-item').filter({ hasText: /comptable/i }).first().click();
  await page.getByRole('tab', { name: /Rapport Power BI/ }).click();
  await expect(panel(page)).toContainText('Finance');
  await expect(panel(page)).not.toContainText('Commercial');
});

test('Paramètres : ajouter un rapport, le nommer, l’ouvrir aux directeurs, enregistrer', async ({ page }) => {
  const tables: Record<string, Row[]> = {
    // Ancien format : un seul lien, devenu le rapport « Rapport BI ».
    app_settings: [{ id: 5, key: 'powerbi_ccope_url', value: { iframeUrl: embed('ancien'), webUrl: '', showWebButton: true } }],
    profils_exploitation: [profileWith({})],
  };
  const backend = await simulateBackend(page, { accounts: [account], tables });
  await signIn(page, '/espace-exploitation/parametres', account.email, account.password);
  const main = page.locator('.app-space-main');
  await main.getByRole('button', { name: /^Rapports Power BI/ }).click();
  await expect(main.locator('[data-powerbi-report="Rapport BI"]')).toBeVisible();
  await main.getByRole('button', { name: 'Ajouter un rapport' }).click();
  await main.getByRole('textbox', { name: 'Nom du rapport' }).last().fill('Finance');
  await main.getByRole('textbox', { name: 'Lien intégré du rapport Finance' }).fill(`<iframe src="${embed('fin')}"></iframe>`);
  await main.getByRole('switch', { name: 'Directeurs régionaux — Finance' }).click();
  await main.getByRole('button', { name: 'Enregistrer les rapports' }).click();
  await expect.poll(() => backend.writes().find((write) => write.table === 'app_settings')?.body?.value?.reports?.length).toBe(2);
  const saved = backend.writes().find((write) => write.table === 'app_settings')!.body.value;
  expect(saved.reports[0]).toMatchObject({ id: 'principal', nom: 'Rapport BI', iframeUrl: embed('ancien') });
  expect(saved.reports[1]).toMatchObject({ nom: 'Finance', iframeUrl: embed('fin'), bloquerSorties: true, directeurs: { regional: true, general: false } });
  expect(saved.iframeUrl).toBe(embed('ancien'));
});
