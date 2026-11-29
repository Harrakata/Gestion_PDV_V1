import { test, expect, type Page } from '@playwright/test';
import { EXPLOITATION_ACCESS_LEVELS, EXPLOITATION_MENU_PERMISSIONS } from '../src/lib/exploitationProfiles.js';
import { simulateBackend, type Account, type Row } from './helpers/simulatedBackend';

// Zones techniciens, dans l'application complète, sur une base simulée : technicien en charge,
// tableau de bord du technicien, suivi et rappels par l'Exploitation, technicien de la zone vu
// par l'agence. La base simulée ne change pas après une écriture : on vérifie ce qui est envoyé.
const at = (days: number) => new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();
const account = (id: string): Account => ({ id: `auth-${id}`, email: `${id}@exemple.test`, password: 'motdepasse-test' });
const person = (id: string, extra: Row = {}): Row => ({ id: `${id}-1`, nom: 'Diallo', prenom: 'Awa', email: `${id}@exemple.test`, matricule: `M-${id}`, telephone: '0700000000', auth_user_id: `auth-${id}`, is_current: true, statut: 'Actif', ...extra });
const allWrite = Object.fromEntries(EXPLOITATION_MENU_PERMISSIONS.map(({ path }) => [path, EXPLOITATION_ACCESS_LEVELS.WRITE]));
const FEATURE_ON = { id: 1, key: 'functionalites_espaces', value: { 'zones-techniciens': true } };

const base: Record<string, Row[]> = {
  agences: [
    { id: 1, nom: 'Gombe', codePDV: '001', region: 'Nord', secteur: 'Secteur 1', is_current: true, statut: 'Actif' },
    { id: 2, nom: 'Kalaban', codePDV: '002', region: 'Nord', secteur: 'Secteur 1', is_current: true, statut: 'Actif' },
  ],
  regions: [{ id: 'r1', nom: 'Nord' }],
  secteurs: [{ id: 's1', nom: 'Secteur 1', region: 'Nord', code: 'S1' }],
  techniciens: [
    person('technicien', { id: 7, nom: 'Traoré', prenom: 'Ali', matricule: 'T-7', telephone: '70 00 00 07' }),
    { id: 8, nom: 'Sow', prenom: 'Binta', matricule: 'T-8', telephone: '70 00 00 08', email: 'binta@exemple.test' },
  ],
  zones_techniciens: [{ id: 'z1', nom: 'Bamako Nord', code: 'Z01', statut: 'active', created_at: at(-60) }],
  zones_techniciens_perimetre: [{ id: 'p1', zone_id: 'z1', element_type: 'agence', element_cle: '001', element_nom: 'Gombe', debut: at(-60), fin: null }],
  zones_techniciens_affectations: [{ id: 'a1', zone_id: 'z1', technicien_id: '7', technicien_nom: 'Ali Traoré', role: 'titulaire', debut: at(-30), fin: null, annulee: false }],
  // Urgent et créé il y a deux jours : hors délai.
  tickets_incidents: [{ id: 50, code: 'INC-2026-AAA', titre: 'Imprimante bloquée', statut: 'ouvert', priorite: 'urgente', categorie: 'terminal', agence_nom: 'Gombe', created_at: at(-2) }],
};

const menuOf = (page: Page) => page.getByRole('navigation', { name: /^Menu · / });
const submit = (page: Page) => page.locator('main form button[type="submit"], form button[type="submit"]').first();
const signIn = async (page: Page, path: string, id: string, twoSteps = false) => {
  await page.goto(path);
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(`${id}@exemple.test`);
  if (twoSteps) await submit(page).click();
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await submit(page).click();
  await expect(menuOf(page)).toBeVisible();
};
const openMenu = (page: Page, name: string) => menuOf(page).locator('.space-menu-item').filter({ hasText: name }).first().click();
const writesTo = (backend: { writes: () => { method: string; table: string; body: any }[] }, table: string) => backend.writes().filter((write) => write.table === table);
const ZONE_TABLES = ['zones_techniciens', 'zones_techniciens_perimetre', 'zones_techniciens_affectations', 'zones_techniciens_rappels'];

test.describe('Zones techniciens (base simulée)', () => {
  test('désactivée par défaut : ni onglet, ni bouton, ni lecture', async ({ page }) => {
    const backend = await simulateBackend(page, { accounts: [account('technicien')], tables: { ...base, app_settings: [] } });
    await signIn(page, '/espace-technicien', 'technicien');
    await backend.settle();
    await expect(menuOf(page).getByText('Ma zone')).toHaveCount(0);
    expect(backend.reads.filter((table) => ZONE_TABLES.includes(table))).toEqual([]);
    expect(backend.errors).toEqual([]);
  });

  test('désactivée par défaut : pas de menu Zones techniciens dans l’Exploitation', async ({ page }) => {
    const tables = { ...base, app_settings: [], profils_exploitation: [person('exploitation', { permissions: allWrite })] };
    const backend = await simulateBackend(page, { accounts: [account('exploitation')], tables });
    await signIn(page, '/espace-exploitation', 'exploitation');
    await backend.settle();
    await expect(menuOf(page).locator('.space-menu-item').filter({ hasText: 'Maintenance Terminaux' }).first()).toBeVisible();
    await expect(menuOf(page).getByText('Zones techniciens')).toHaveCount(0);
    expect(backend.reads.filter((table) => ZONE_TABLES.includes(table))).toEqual([]);
    expect(backend.errors).toEqual([]);
  });

  test('technicien : tableau de bord de sa zone, prise en charge d’un incident, rappels', async ({ page }) => {
    const tables = {
      ...base,
      app_settings: [FEATURE_ON],
      zones_techniciens_rappels: [{ id: 'r1', zone_id: 'z1', technicien_id: '7', action_libelle: 'Ticket INC-2026-AAA', message: 'Merci de passer à Gombe aujourd’hui.', maj_par_nom: 'Awa Diallo', created_at: at(0) }],
    };
    const backend = await simulateBackend(page, { accounts: [account('technicien')], tables });
    await signIn(page, '/espace-technicien', 'technicien');
    await backend.settle();

    // « Ma zone » est l'onglet d'arrivée.
    const main = page.locator('.app-space-main');
    await expect(main.getByRole('heading', { name: 'Ma zone', exact: true })).toBeVisible();
    // Sous le titre : le nom de la zone seulement ; l'icône ouvre ses détails.
    const titleCard = main.locator('.rounded-xl, [class*="rounded"]').filter({ has: page.getByRole('heading', { name: 'Ma zone', exact: true }) }).last();
    await expect(titleCard.locator('[data-zone="Bamako Nord"]')).toHaveText('Bamako Nord');
    await titleCard.getByRole('button', { name: 'Détails de la zone Bamako Nord' }).click();
    const details = page.getByRole('dialog');
    await expect(details).toContainText('Titulaire');
    await expect(details).toContainText('Gombe');
    await page.keyboard.press('Escape');
    await expect(details).toHaveCount(0);
    await expect(main).toContainText('Merci de passer à Gombe aujourd’hui.');
    const incident = main.locator('div.rounded-xl').filter({ hasText: 'Imprimante bloquée' }).first();
    await expect(incident).toContainText('En retard');

    await incident.getByRole('button', { name: 'Prendre en charge' }).click();
    await expect.poll(() => writesTo(backend, 'tickets_incidents').length).toBe(1);
    expect(writesTo(backend, 'tickets_incidents')[0]).toMatchObject({ method: 'PATCH', body: { assigne_a_id: '7', assigne_a_nom: 'Ali Traoré', statut: 'en_cours' } });
    expect(backend.errors).toEqual([]);
  });

  test('exploitation : état des zones, rappel au technicien, changement immédiat', async ({ page }) => {
    const tables = { ...base, app_settings: [FEATURE_ON], profils_exploitation: [person('exploitation', { permissions: allWrite })] };
    const backend = await simulateBackend(page, { accounts: [account('exploitation')], tables });
    await signIn(page, '/espace-exploitation', 'exploitation');
    // Menu propre dans « Suivi et maintenance Terminaux », plus un onglet de Maintenance Terminaux.
    await openMenu(page, 'Maintenance Terminaux');
    await expect(page.getByRole('tab', { name: 'Atelier', exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Zones', exact: true })).toHaveCount(0);
    await openMenu(page, 'Zones techniciens');
    await expect(page).toHaveURL(/\/espace-exploitation\/zones-techniciens$/);
    await backend.settle();

    const row = page.locator('tr[data-zone="Bamako Nord"]');
    await expect(row).toContainText('Ali Traoré');
    await expect(row).toContainText('1 en retard');
    await expect(row).toContainText('En retard');

    // Rappel à propos du ticket hors délai.
    await row.getByRole('button', { name: 'Bamako Nord' }).click();
    const detail = page.getByRole('dialog');
    await expect(detail).toContainText('Imprimante bloquée');
    await detail.locator('div.rounded-xl').filter({ hasText: 'Imprimante bloquée' }).getByRole('button', { name: 'Rappeler' }).click();
    const reminder = page.getByRole('dialog').filter({ hasText: 'Envoyer un rappel' });
    await expect(reminder.getByRole('textbox')).toHaveValue(/Le ticket INC-2026-AAA \(Gombe\) attend votre intervention/);
    await reminder.getByRole('button', { name: 'Envoyer' }).click();
    await expect.poll(() => writesTo(backend, 'zones_techniciens_rappels').length).toBe(1);
    expect(writesTo(backend, 'messages_exploitation')[0]).toMatchObject({ method: 'POST', body: { destinataires: 'technicien', technicien_ids: [7], titre: 'Rappel — Zone Bamako Nord', categorie: 'alerte' } });
    expect(writesTo(backend, 'zones_techniciens_rappels')[0]).toMatchObject({ method: 'POST', body: { zone_id: 'z1', technicien_id: '7', action_type: 'ticket', action_ref: '50', message_id: 1 } });

    // Changement immédiat : la période d'Ali se termine, celle de Binta commence.
    await page.getByRole('dialog').getByRole('tab', { name: 'Techniciens' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Changer maintenant' }).click();
    const change = page.getByRole('dialog').filter({ hasText: 'Changer le technicien maintenant' });
    await change.getByRole('combobox').first().click();
    await page.getByRole('option', { name: /Binta Sow/ }).click();
    await change.getByRole('button', { name: 'Changer maintenant' }).click();
    await expect.poll(() => writesTo(backend, 'zones_techniciens_affectations').length).toBe(2);
    const [closed, opened] = writesTo(backend, 'zones_techniciens_affectations');
    expect(closed.method).toBe('PATCH');
    expect(Object.keys(closed.body).sort()).toEqual(['fin', 'maj_par_nom']);
    expect(opened).toMatchObject({ method: 'POST', body: { zone_id: 'z1', technicien_id: '8', technicien_nom: 'Binta Sow', role: 'titulaire', fin: null } });
    expect(opened.body.debut).toBe(closed.body.fin);
    expect(backend.errors).toEqual([]);
  });

  test("chef d'agence : technicien de la zone et ses coordonnées", async ({ page }) => {
    const tables = {
      ...base,
      app_settings: [FEATURE_ON],
      chefs_agence: [person('chef', { id: 12, agenceEnCharge: 'Gombe', codePDV: '001' })],
    };
    const backend = await simulateBackend(page, { accounts: [account('chef')], tables });
    await signIn(page, '/espace-chef-agence', 'chef', true);
    await backend.settle();
    await page.getByRole('button', { name: 'Technicien de ma zone' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Zone Bamako Nord');
    await expect(dialog).toContainText('Ali Traoré');
    await expect(dialog.getByRole('link', { name: 'Appeler' })).toHaveAttribute('href', 'tel:70000007');
    expect(backend.writes()).toEqual([]);
    expect(backend.errors).toEqual([]);
  });

  test('guichetière d’une agence hors zone : aucun bouton', async ({ page }) => {
    const tables = { ...base, app_settings: [FEATURE_ON], guichetieres: [person('guichetiere', { agenceAssigne: 'Kalaban', codePrepose: 'P1' })] };
    const backend = await simulateBackend(page, { accounts: [account('guichetiere')], tables });
    await signIn(page, '/espace-guichetiere', 'guichetiere');
    await backend.settle();
    await expect(page.getByRole('button', { name: 'Technicien de ma zone' })).toHaveCount(0);
    expect(backend.errors).toEqual([]);
  });
});
