import { test, expect, type Page } from '@playwright/test';
import { simulateBackend, type Account, type Row } from './helpers/simulatedBackend';

// Clôture de caisse, dans l'application complète, sur une base simulée : déclaration par la
// guichetière, justification, réception et décision par le chef d'agence, écarts répétés pour le
// chef de secteur. La base simulée ne change pas après une écriture : on vérifie ce qui est envoyé.
const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const TODAY = day(0);
const YESTERDAY = day(-1);
const BEFORE = day(-2);

const account = (id: string): Account => ({ id: `auth-${id}`, email: `${id}@exemple.test`, password: 'motdepasse-test' });
const person = (id: string, extra: Row = {}): Row => ({ id: `${id}-1`, nom: 'Diallo', prenom: 'Awa', email: `${id}@exemple.test`, matricule: `M-${id}`, auth_user_id: `auth-${id}`, is_current: true, statut: 'Actif', ...extra });
const FEATURE_ON = { id: 1, key: 'functionalites_espaces', value: { 'cloture-caisse': true } };
const base: Record<string, Row[]> = {
  agences: [{ id: 'a1', nom: 'Gombe', region: 'Nord', secteur: 'Secteur 1', codePDV: '001', is_current: true, statut: 'Actif' }],
  regions: [{ id: 'r1', nom: 'Nord' }],
  secteurs: [{ id: 's1', nom: 'Secteur 1', region: 'Nord', code: 'S1' }],
  guichetieres: [
    person('guichetiere', { codePrepose: 'P1', agenceAssigne: 'Gombe' }),
    { id: 'g2', nom: 'Koné', prenom: 'Mariam', codePrepose: 'P2', matricule: 'M-2', agenceAssigne: 'Gombe', is_current: true },
  ],
  // Dû : P1 = 1000 − 50 − 200 + 100 − 30 = 820 chaque jour ; P2 = 300 hier. Plus récent d'abord.
  cln_fnir_ccope: [
    { operateur: 'P1', date_op: `${YESTERDAY}T08:00:00`, mt_enr: 1000, mt_anc: 50, mt_pay: 200, m_avance: 100, m_retrait: 30 },
    { operateur: 'P2', date_op: `${YESTERDAY}T09:00:00`, mt_enr: 300 },
    { operateur: 'P1', date_op: `${BEFORE}T08:00:00`, mt_enr: 1000, mt_anc: 50, mt_pay: 200, m_avance: 100, m_retrait: 30 },
  ],
};
const cloture = (extra: Row): Row => ({ code_prepose: 'P1', guichetiere_nom: 'Awa Diallo', agence: 'Gombe', secteur: 'Secteur 1', declare_par_role: 'guichetiere', ...extra });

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
const openMenu = async (page: Page, name: string) => {
  await menuOf(page).locator('.space-menu-item').filter({ hasText: name }).first().click();
};
const writesTo = (backend: { writes: () => { method: string; table: string; body: any }[] }, table: string) => backend.writes().filter((write) => write.table === table);

test.describe('Clôture de caisse (base simulée)', () => {
  test('désactivée par défaut : ni menu ni lecture', async ({ page }) => {
    const backend = await simulateBackend(page, { accounts: [account('guichetiere')], tables: { ...base, app_settings: [] } });
    await signIn(page, '/espace-guichetiere', 'guichetiere');
    await backend.settle();
    await expect(menuOf(page).getByText('Clôture de caisse')).toHaveCount(0);
    expect(backend.reads).not.toContain('clotures_caisse');
  });

  test('guichetière : déclare sa caisse et justifie un écart', async ({ page }) => {
    const tables = {
      ...base,
      app_settings: [FEATURE_ON],
      clotures_caisse: [cloture({ id: 'c1', date_caisse: YESTERDAY, statut: 'recue', montant_declare: 800, montant_recu: 800 })],
    };
    const backend = await simulateBackend(page, { accounts: [account('guichetiere')], tables });
    await signIn(page, '/espace-guichetiere', 'guichetiere');
    await openMenu(page, 'Clôture de caisse');
    await backend.settle();

    // Écart d'hier : 800 remis pour 820 dus (gains payés déduits).
    const yesterday = page.locator('tr').filter({ hasText: 'Écart à justifier' });
    await expect(yesterday).toContainText('-20');

    await page.getByPlaceholder('Exemple : 125000').fill('125 000');
    await page.getByRole('button', { name: 'Déclarer', exact: true }).click();
    await expect.poll(() => writesTo(backend, 'clotures_caisse').length).toBe(1);
    const [declared] = writesTo(backend, 'clotures_caisse');
    expect(declared.method).toBe('POST');
    expect(declared.body).toMatchObject({ code_prepose: 'P1', agence: 'Gombe', secteur: 'Secteur 1', date_caisse: TODAY, montant_declare: 125000, declare_par_role: 'guichetiere' });
    expect(declared.body).not.toHaveProperty('montant_recu');

    await yesterday.getByRole('button', { name: 'Justifier' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder("Ce qui s'est passé, et ce que vous avez vérifié").fill('Monnaie mal rendue à un client');
    await dialog.getByRole('button', { name: 'Envoyer la justification' }).click();
    await expect.poll(() => writesTo(backend, 'clotures_caisse').length).toBe(2);
    const justified = writesTo(backend, 'clotures_caisse')[1];
    expect(justified.method).toBe('PATCH');
    expect(justified.body).toMatchObject({ motif_ecart: 'erreur_rendu', justification: 'Monnaie mal rendue à un client' });
    expect(Object.keys(justified.body).sort()).toEqual(['justification', 'justifie_le', 'motif_ecart']);
    expect(backend.errors).toEqual([]);
  });

  test("chef d'agence : reçoit, saisit une clôture manquante, tranche un écart", async ({ page }) => {
    const tables = {
      ...base,
      app_settings: [FEATURE_ON],
      chefs_agence: [person('chef', { id: 12, agenceEnCharge: 'Gombe', codePDV: '001' })],
      clotures_caisse: [
        cloture({ id: 'c2', date_caisse: TODAY, statut: 'declaree', montant_declare: 500 }),
        cloture({
          id: 'c3', date_caisse: BEFORE, statut: 'recue', montant_declare: 800, montant_recu: 800,
          motif_ecart: 'faux_billet', justification: 'Billet refusé par la banque', montant_du: 820, ecart: -20, hors_tolerance: true,
        }),
      ],
    };
    const backend = await simulateBackend(page, { accounts: [account('chef')], tables });
    await signIn(page, '/espace-chef-agence', 'chef', true);
    await openMenu(page, 'Clôtures de caisse');
    await backend.settle();

    // Réception de la déclaration du jour : le montant déclaré est proposé.
    await page.locator('tr').filter({ hasText: 'À recevoir' }).getByRole('button', { name: 'Recevoir' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmer' }).click();
    await expect.poll(() => writesTo(backend, 'clotures_caisse').length).toBe(1);
    expect(writesTo(backend, 'clotures_caisse')[0]).toMatchObject({ method: 'PATCH', body: { statut: 'recue', montant_recu: 500 } });

    // Guichetière qui a vendu hier sans déclarer : le chef saisit la clôture, l'écart est figé.
    await expect(page.locator('tr').filter({ hasText: 'Non déclarée' })).toHaveCount(2); // P1 aussi, hier
    const missing = page.locator('tr').filter({ hasText: 'Non déclarée' }).filter({ hasText: 'Mariam Koné' });
    await missing.getByRole('button', { name: 'Saisir' }).click();
    await page.getByRole('dialog').getByPlaceholder('Exemple : 125000').fill('300');
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmer' }).click();
    await expect.poll(() => writesTo(backend, 'clotures_caisse').length).toBe(2);
    expect(writesTo(backend, 'clotures_caisse')[1]).toMatchObject({
      method: 'POST',
      body: { code_prepose: 'P2', date_caisse: YESTERDAY, declare_par_role: 'chef_agence', statut: 'recue', montant_recu: 300, montant_du: 300, ecart: 0, hors_tolerance: false },
    });

    // Écart justifié : refus définitif.
    await page.locator('tr').filter({ hasText: 'Justification à valider' }).getByRole('button', { name: 'Trancher' }).click();
    await expect(page.getByRole('dialog')).toContainText('Billet refusé par la banque');
    await page.getByRole('dialog').getByRole('button', { name: 'Refuser' }).click();
    await expect.poll(() => writesTo(backend, 'clotures_caisse').length).toBe(3);
    expect(writesTo(backend, 'clotures_caisse')[2]).toMatchObject({ method: 'PATCH', body: { decision: 'refusee', montant_du: 820, ecart: -20 } });
    expect(backend.errors).toEqual([]);
  });

  test('chef de secteur : écarts répétés, sans action possible', async ({ page }) => {
    const negative = (offset: number) => cloture({
      id: `n${offset}`, date_caisse: day(offset), statut: 'recue', montant_declare: 770, montant_recu: 770, montant_du: 820, ecart: -50, hors_tolerance: true,
    });
    const tables = {
      ...base,
      app_settings: [FEATURE_ON],
      chefs_secteur: [person('secteur', { secteurEnCharge: 'Secteur 1', codeSecteur: 'S1' })],
      clotures_caisse: [negative(-10), negative(-12), negative(-14)],
    };
    const backend = await simulateBackend(page, { accounts: [account('secteur')], tables });
    await signIn(page, '/espace-chef-secteur', 'secteur');
    await openMenu(page, 'Clôtures de caisse');
    await backend.settle();
    await page.getByRole('tab', { name: 'Écarts répétés (1)' }).click();
    await expect(page.locator('tr').filter({ hasText: 'Awa Diallo' })).toContainText('3');
    await expect(page.getByRole('button', { name: /^(Recevoir|Saisir|Trancher)$/ })).toHaveCount(0);
    expect(backend.writes()).toEqual([]);
    expect(backend.errors).toEqual([]);
  });
});
