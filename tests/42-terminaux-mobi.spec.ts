import { test, expect, type Page } from '@playwright/test';
import { EXPLOITATION_ACCESS_LEVELS, EXPLOITATION_MENU_PERMISSIONS } from '../src/lib/exploitationProfiles.js';
import { simulateBackend, type Account, type Row } from './helpers/simulatedBackend';

// Terminaux MOBI (Espace Exploitation), sur une base simulée : menus renommés, parc des terminaux
// avec leur état d'affectation, configuration des points de vente dans son sous-onglet.
const account = (id: string): Account => ({ id: `auth-${id}`, email: `${id}@exemple.test`, password: 'motdepasse-test' });
const person = (id: string, extra: Row = {}): Row => ({ id: `${id}-1`, nom: 'Diallo', prenom: 'Awa', email: `${id}@exemple.test`, matricule: `M-${id}`, telephone: '0700000000', auth_user_id: `auth-${id}`, is_current: true, statut: 'Actif', ...extra });
const allWrite = Object.fromEntries(EXPLOITATION_MENU_PERMISSIONS.map(({ path }) => [path, EXPLOITATION_ACCESS_LEVELS.WRITE]));

const tables: Record<string, Row[]> = {
  agences: [{ id: 1, nom: 'Gombe', codePDV: '001', region: 'Nord', secteur: 'Secteur 1', is_current: true, statut: 'Actif' }],
  regions: [{ id: 'r1', nom: 'Nord' }],
  secteurs: [{ id: 's1', nom: 'Secteur 1', region: 'Nord', code: 'S1' }],
  profils_exploitation: [person('exploitation', { permissions: allWrite })],
  terminaux_mobi: [
    { id: 1, reference: 'MOB-1', modele: 'Sunmi V2', imei1: '111', dateMiseEnService: '2026-01-10', statut: 'Actif' },
    { id: 2, reference: 'MOB-2', modele: 'Sunmi V2', imei1: '222', dateMiseEnService: '2026-01-10', statut: 'Actif' },
    { id: 3, reference: 'MOB-3', modele: 'Sunmi V2', imei1: '333', dateMiseEnService: '2026-01-10', statut: 'Inactif' },
  ],
  points_vente_mobi: [
    { id: 10, pointVenteUid: 'pv-1', codePointVente: 'PV-001', region: 'Nord', agenceNom: 'Gombe', agenceCodePDV: '001', terminalReference: 'MOB-1', guichetiereMatricule: 'G-1', guichetiereNom: 'Fanta Keita', dateDebutValidite: '2026-02-01', statut: 'Actif' },
    // Ancienne version : MOB-2 a quitté ce point de vente, il est disponible.
    { id: 9, pointVenteUid: 'pv-1', codePointVente: 'PV-001', region: 'Nord', agenceNom: 'Gombe', agenceCodePDV: '001', terminalReference: 'MOB-2', guichetiereMatricule: 'G-1', guichetiereNom: 'Fanta Keita', dateDebutValidite: '2026-01-15', dateFinValidite: '2026-02-01', statut: 'Inactif' },
  ],
};

const menuOf = (page: Page) => page.getByRole('navigation', { name: /^Menu · / });
const submit = (page: Page) => page.locator('main form button[type="submit"], form button[type="submit"]').first();
const signIn = async (page: Page) => {
  await page.goto('/espace-exploitation');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill('exploitation@exemple.test');
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await submit(page).click();
  await expect(menuOf(page)).toBeVisible();
};

test.describe('Terminaux MOBI (base simulée)', () => {
  test('menus renommés ; le parc quitte Gestion Référentiel', async ({ page }) => {
    const backend = await simulateBackend(page, { accounts: [account('exploitation')], tables });
    await signIn(page);
    const items = menuOf(page).locator('.space-menu-item');
    await expect(items.filter({ hasText: 'Terminaux 20XX' })).toHaveCount(1);
    await expect(items.filter({ hasText: 'Terminaux MOBI' })).toHaveCount(1);
    await expect(items.filter({ hasText: /Maintenance Terminaux|Point de Vente Mobi|^Terminaux Mobi$/ })).toHaveCount(0);
    // L'ancienne adresse du parc mène à Terminaux MOBI.
    await page.goto('/espace-exploitation/terminaux-mobi');
    await expect(page).toHaveURL(/\/espace-exploitation\/points-vente-mobi$/);
    expect(backend.errors).toEqual([]);
  });

  test('parc : état assigné / disponible / inactif, filtre et suppression protégée', async ({ page }) => {
    const backend = await simulateBackend(page, { accounts: [account('exploitation')], tables });
    await signIn(page);
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux MOBI' }).first().click();
    await expect(page.getByRole('tab', { name: 'Suivi des points de vente' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Configurer' })).toBeVisible();
    await page.getByRole('tab', { name: 'Parc Terminaux MOBI' }).click();
    await backend.settle();

    const panel = page.getByRole('tabpanel');
    const row = (reference: string) => panel.getByRole('row').filter({ hasText: reference });
    await expect(row('MOB-1')).toContainText('Assigné');
    await expect(row('MOB-1')).toContainText('PV-001');
    await expect(row('MOB-2')).toContainText('Disponible');
    await expect(row('MOB-3')).toContainText('Inactif');

    // Filtre « Disponibles » : seul MOB-2 reste.
    await panel.getByLabel('État').click();
    await page.getByRole('option', { name: 'Disponibles' }).click();
    await expect(panel.getByRole('row').filter({ hasText: /MOB-\d/ })).toHaveCount(1);
    await expect(row('MOB-2')).toBeVisible();
    await panel.getByLabel('État').click();
    await page.getByRole('option', { name: 'Tous les états' }).click();

    // Un terminal assigné ne se supprime pas.
    await row('MOB-1').getByRole('button', { name: 'Supprimer le terminal MOB-1' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    await expect(page.getByText('Terminal assigné', { exact: true }).first()).toBeVisible();
    expect(backend.writes().filter((write) => write.table === 'terminaux_mobi')).toEqual([]);
    expect(backend.errors).toEqual([]);
  });

  test('configurer : la liste des points de vente actifs est dans son sous-onglet', async ({ page }) => {
    const backend = await simulateBackend(page, { accounts: [account('exploitation')], tables });
    await signIn(page);
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux MOBI' }).first().click();
    await backend.settle();
    await expect(page.getByRole('tabpanel').getByText('Points de Vente Actifs', { exact: true })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Configurer' }).click();
    await expect(page.getByRole('tabpanel').getByText('Points de Vente Actifs', { exact: true })).toBeVisible();
    await expect(page.getByRole('tabpanel')).toContainText('PV-001');
    expect(backend.errors).toEqual([]);
  });
});

// ── Lot 2 : intervention du technicien, atelier ─────────────────────────────
const codes: Row[] = [
  { id: 1, type: 'panne', code: 'MP-01', libelle: 'Ne démarre pas', actif: true },
  { id: 2, type: 'panne', code: 'MP-02', libelle: 'Batterie défectueuse', actif: true },
  { id: 3, type: 'reparation', code: 'MR-01', libelle: 'Redémarrer', actif: true },
  { id: 4, type: 'reparation', code: 'MR-02', libelle: 'Remplacer la batterie', actif: true },
];
const pick = async (page: Page, id: string, search: string, option: RegExp | string) => {
  await page.locator(`#${id}`).click();
  await page.getByRole('dialog').last().getByRole('combobox').or(page.locator('[cmdk-input]')).last().fill(search);
  await page.getByRole('option', { name: option }).first().click();
};
// Signe les deux cadres : technicien, puis chef d'agence ou guichetière.
const sign = async (page: Page) => {
  const pads = page.locator('[data-signature-pad] canvas');
  for (let index = 0; index < await pads.count(); index += 1) {
    const pad = pads.nth(index);
    await pad.scrollIntoViewIfNeeded();
    const box = (await pad.boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 60, { steps: 8 });
    await page.mouse.move(box.x + 200, box.y + 30, { steps: 8 });
    await page.mouse.up();
  }
};

test.describe('Maintenance MOBI (base simulée)', () => {
  test('signataire prérempli : chef retrouvé par code PDV, guichetière par matricule', async ({ page }) => {
    const backend = await simulateBackend(page, {
      accounts: [account('technicien')],
      tables: {
        ...tables, mobi_codes: codes, mobi_interventions: [],
        techniciens: [person('technicien', { id: 7, nom: 'Traoré', prenom: 'Ali' })],
        // Nom d'agence écrit autrement : retrouvé par le code PDV.
        chefs_agence: [{ id: 12, prenom: 'Issa', nom: 'Koné', agenceEnCharge: 'GOMBE (centre)', codePDV: '001', is_current: true }],
        guichetieres: [{ id: 'g1', prenom: 'Fanta', nom: 'Keita', matricule: 'G-1', is_current: true }],
        // Point de vente sans nom de guichetière : retrouvé par le matricule.
        points_vente_mobi: tables.points_vente_mobi.map((point) => ({ ...point, guichetiereNom: null })),
      },
    });
    await page.goto('/espace-technicien');
    await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill('technicien@exemple.test');
    await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
    await submit(page).click();
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux MOBI' }).first().click();
    await backend.settle();
    // Sans point de vente : champ verrouillé, l'aide l'explique.
    await expect(page.getByLabel('Nom du signataire')).toBeDisabled();
    await pick(page, 'mobi-point', 'PV-001', /PV-001/);
    await expect(page.getByLabel('Nom du signataire')).toHaveValue('Fanta Keita');
    await page.getByRole('radio', { name: "Chef d'agence" }).click();
    await expect(page.getByLabel('Nom du signataire')).toHaveValue('Issa Koné');
    expect(backend.errors).toEqual([]);
  });

  test('technicien : intervention curative avec remplacement, signée par la guichetière', async ({ page }) => {
    const backend = await simulateBackend(page, {
      accounts: [account('technicien')],
      tables: { ...tables, mobi_codes: codes, mobi_interventions: [], techniciens: [person('technicien', { id: 7, nom: 'Traoré', prenom: 'Ali' })] },
    });
    await page.goto('/espace-technicien');
    await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill('technicien@exemple.test');
    await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
    await submit(page).click();
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux MOBI' }).first().click();
    await backend.settle();

    await pick(page, 'mobi-point', 'PV-001', /PV-001/);
    await expect(page.getByText('Terminal en place', { exact: true })).toBeVisible();
    await page.getByRole('radio', { name: 'Curative' }).click();
    await pick(page, 'mobi-panne', 'MP-02', /MP-02/);
    await page.getByLabel(/Remplacer le terminal/).check();
    // Stock disponible : MOB-2 seulement (MOB-1 est en place, MOB-3 inactif).
    await page.locator('#mobi-nouveau').click();
    await expect(page.getByRole('option')).toHaveCount(1);
    await page.getByRole('option', { name: /MOB-2/ }).click();
    // La guichetière du point de vente est proposée comme signataire.
    await expect(page.getByLabel('Nom du signataire')).toHaveValue('Fanta Keita');
    // Sans la signature du technicien, l'intervention ne s'enregistre pas.
    await expect(page.getByRole('button', { name: "Enregistrer l'intervention" })).toBeDisabled();
    await sign(page);
    await expect(page.getByText('Signature enregistrée.')).toHaveCount(2);

    const request = page.waitForRequest((req) => req.url().includes('/rest/v1/rpc/mobi_enregistrer_intervention'));
    await page.getByRole('button', { name: "Enregistrer l'intervention" }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remplacer' }).click();
    const body = (await request).postDataJSON();
    expect(body.p).toMatchObject({
      type: 'curative', point_vente_uid: 'pv-1', code_panne: 'MP-02', remplacer: true, nouveau_terminal_reference: 'MOB-2',
      technicien_id: '7', technicien_nom: 'Ali Traoré', signataire_role: 'guichetiere', signataire_nom: 'Fanta Keita',
    });
    expect(body.p.signature).toMatch(/^data:image\/png;base64,/);
    expect(body.p.signature_technicien).toMatch(/^data:image\/png;base64,/);
    expect(backend.errors).toEqual([]);
  });

  test('atelier : stock défectueux, réparation, nouvelle action de réparation', async ({ page }) => {
    const backend = await simulateBackend(page, {
      accounts: [account('exploitation')],
      tables: {
        ...tables,
        terminaux_mobi: [...tables.terminaux_mobi, { id: 5, reference: 'MOB-5', modele: 'Sunmi V2', imei1: '555', dateMiseEnService: '2026-01-10', statut: 'Actif', etat_technique: 'defectueux' }],
        mobi_codes: codes,
        mobi_interventions: [{ id: 30, type: 'curative', remplacement: true, terminal_reference: 'MOB-5', nouveau_terminal_reference: 'MOB-1', code_point_vente: 'PV-001', agence_nom: 'Gombe', code_panne: 'MP-02', panne_libelle: 'Batterie défectueuse', technicien_nom: 'Ali Traoré', date_intervention: '2026-11-28T09:00:00Z' }],
        mobi_reparations: [],
      },
    });
    await signIn(page);
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux MOBI' }).first().click();
    await page.getByRole('tab', { name: 'Atelier' }).click();
    await backend.settle();

    // Réparer s'ouvre en premier (onglet le plus à gauche).
    await expect(page.getByRole('tab', { name: 'Réparer' })).toHaveAttribute('data-state', 'active');
    // Code panne : les deux listes, et l'ajout d'une action.
    await page.getByRole('tab', { name: 'Code panne' }).click();
    await expect(page.locator('[data-code="MP-01"]')).toBeVisible();
    await page.getByRole('button', { name: 'Nouvelle action' }).click();
    await page.getByLabel('Code', { exact: true }).fill('MR-03');
    await page.getByLabel('Libellé').fill('Mettre à jour le logiciel');
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
    await expect.poll(() => backend.writes().filter((write) => write.table === 'mobi_codes').length).toBe(1);
    expect(backend.writes().find((write) => write.table === 'mobi_codes')).toMatchObject({ method: 'POST', body: { type: 'reparation', code: 'MR-03', libelle: 'Mettre à jour le logiciel', actif: true } });

    // Stock défectueux → Réparer.
    await page.getByRole('tab', { name: 'Stock défectueux' }).click();
    const row = page.locator('[data-terminal="MOB-5"]');
    await expect(row).toContainText('PV-001');
    await expect(row).toContainText('Batterie défectueuse');
    await row.getByRole('button', { name: 'Réparer' }).click();
    await expect(page.getByRole('tab', { name: 'Réparer' })).toHaveAttribute('data-state', 'active');
    await page.getByLabel('Remplacer la batterie').check();
    const request = page.waitForRequest((req) => req.url().includes('/rest/v1/rpc/mobi_enregistrer_reparation'));
    await page.getByRole('button', { name: 'Enregistrer la réparation' }).click();
    expect((await request).postDataJSON().p).toMatchObject({ terminal_reference: 'MOB-5', diagnostic_code: 'MP-02', actions: ['MR-02'], resultat: 'repare' });
    expect(backend.errors).toEqual([]);
  });

  test('parc : un terminal défectueux n’est pas disponible', async ({ page }) => {
    const backend = await simulateBackend(page, {
      accounts: [account('exploitation')],
      tables: { ...tables, terminaux_mobi: [...tables.terminaux_mobi, { id: 5, reference: 'MOB-5', modele: 'Sunmi V2', imei1: '555', dateMiseEnService: '2026-01-10', statut: 'Actif', etat_technique: 'defectueux' }] },
    });
    await signIn(page);
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux MOBI' }).first().click();
    await page.getByRole('tab', { name: 'Parc Terminaux MOBI' }).click();
    await backend.settle();
    await expect(page.getByRole('tabpanel').getByRole('row').filter({ hasText: 'MOB-5' })).toContainText('Défectueux');
    expect(backend.errors).toEqual([]);
  });
});

// ── Lot 3 : planification des interventions ─────────────────────────────────
const pad2 = (n: number) => String(n).padStart(2, '0');
const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const techniciens = [person('technicien', { id: 7, nom: 'Traoré', prenom: 'Ali', matricule: 'T-7' }), { id: 8, nom: 'Sow', prenom: 'Binta', matricule: 'T-8' }];
const planning = (extra: Row = {}): Row => ({ id: 70, date_prevue: day(-2), creneau: 'matin', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', agence_nom: 'Gombe', terminal_reference: 'MOB-1', type: 'preventive', technicien_id: '7', technicien_nom: 'Ali Traoré', statut: 'planifiee', ...extra });

test.describe('Planification MOBI (base simulée)', () => {
  test('exploitation : retard visible, planifier un point de vente, annuler', async ({ page }) => {
    const backend = await simulateBackend(page, { accounts: [account('exploitation')], tables: { ...tables, techniciens, mobi_planning: [planning()] } });
    await signIn(page);
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux MOBI' }).first().click();
    await page.getByRole('tab', { name: 'Planification' }).click();
    await backend.settle();

    // Calendrier (vue par défaut), placé sur le jour de l'intervention en retard.
    await page.getByLabel('Aller à une date').fill(day(-2));
    const pin = page.locator(`[data-jour="${day(-2)}"] [data-planning-jour="PV-001 · Gombe"]`);
    await expect(pin).toContainText('En retard');
    // Carte des agences du jour choisi.
    await page.getByRole('button', { name: 'Visualiser sur carte' }).click();
    await expect(page.locator('[data-carte]')).toContainText('Points de vente Mobi planifiés');
    // Cliquer l'intervention ouvre sa modification.
    await pin.click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: "Modifier l'intervention planifiée" })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Annuler', exact: true }).click();
    // Filtre par état : « Réalisée » masque l'intervention en retard.
    await page.getByRole('combobox', { name: 'États' }).click();
    await page.getByRole('option', { name: 'Réalisée' }).click();
    await page.keyboard.press('Escape');
    await expect(pin).toHaveCount(0);
    await page.getByRole('combobox', { name: /États/ }).click();
    await page.getByRole('option', { name: 'Réalisée' }).click();
    await page.keyboard.press('Escape');
    await expect(pin).toBeVisible();

    // Vue liste.
    await page.getByRole('button', { name: 'Liste' }).click();
    const late = page.locator('[data-planning="PV-001"]');
    await expect(late).toContainText('En retard');
    await expect(late).toContainText('Ali Traoré');

    await page.getByRole('button', { name: 'Planifier une intervention' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#mobi-plan-points').click();
    await page.getByRole('option', { name: /PV-001/ }).click();
    await dialog.getByRole('heading', { name: 'Planifier une intervention MOBI' }).click(); // referme la liste
    await dialog.locator('#mobi-plan-technicien').click();
    await page.getByRole('option', { name: 'Binta Sow' }).click();
    await dialog.getByLabel('Date').fill(day(3));
    await dialog.getByLabel('Consignes').fill('Contrôle batterie');
    await dialog.getByRole('button', { name: 'Planifier', exact: true }).click();
    await expect.poll(() => backend.writes().filter((write) => write.table === 'mobi_planning').length).toBe(1);
    expect(backend.writes().find((write) => write.table === 'mobi_planning')).toMatchObject({
      method: 'POST',
      body: [{ date_prevue: day(3), creneau: 'matin', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', type: 'preventive', technicien_id: '8', technicien_nom: 'Binta Sow', notes: 'Contrôle batterie' }],
    });

    // Annuler l'intervention en retard (seulement si elle est encore planifiée).
    await late.getByRole('button', { name: 'Annuler PV-001' }).click();
    await page.getByRole('dialog').getByRole('button', { name: "Annuler l'intervention" }).click();
    await expect.poll(() => backend.writes().filter((write) => write.table === 'mobi_planning' && write.method === 'PATCH').length).toBe(1);
    const cancel = backend.writes().find((write) => write.table === 'mobi_planning' && write.method === 'PATCH')!;
    expect(cancel.body).toMatchObject({ statut: 'annulee' });
    expect(cancel.query).toContain('statut=eq.planifiee');
    expect(backend.errors).toEqual([]);
  });

  test('technicien : réaliser une intervention depuis son planning', async ({ page }) => {
    const backend = await simulateBackend(page, {
      accounts: [account('technicien')],
      tables: { ...tables, mobi_codes: codes, mobi_interventions: [], techniciens, mobi_planning: [planning({ date_prevue: day(0), notes: 'Contrôle batterie' }), planning({ id: 71, technicien_id: '8', point_vente_uid: 'pv-9', code_point_vente: 'PV-009' })] },
    });
    await page.goto('/espace-technicien');
    await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill('technicien@exemple.test');
    await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
    await submit(page).click();
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux MOBI' }).first().click();
    await backend.settle();

    // Seules ses interventions : PV-009 est confiée à un autre technicien.
    await expect(page.getByText('Mes interventions planifiées (1)')).toBeVisible();
    const row = page.locator('[data-planning="PV-001"]');
    await expect(row).toContainText("Aujourd'hui");
    await row.getByRole('button', { name: 'Réaliser' }).click();
    await expect(page.getByText('Intervention planifiée', { exact: true })).toBeVisible();
    await expect(page.locator('#mobi-point')).toContainText('PV-001');
    await sign(page);

    const request = page.waitForRequest((req) => req.url().includes('/rest/v1/rpc/mobi_enregistrer_intervention'));
    await page.getByRole('button', { name: "Enregistrer l'intervention" }).click();
    expect((await request).postDataJSON().p).toMatchObject({ type: 'preventive', point_vente_uid: 'pv-1', planning_id: 70, remplacer: false });
    expect(backend.errors).toEqual([]);
  });
  test('technicien : onglet « Mon planning Terminaux MOBI » (ses interventions), clic pour réaliser', async ({ page }) => {
    const backend = await simulateBackend(page, {
      accounts: [account('technicien')],
      tables: { ...tables, mobi_codes: codes, mobi_interventions: [], techniciens, mobi_planning: [planning({ date_prevue: day(0) }), planning({ id: 71, date_prevue: day(0), technicien_id: '8', point_vente_uid: 'pv-9', code_point_vente: 'PV-009' })] },
    });
    await page.goto('/espace-technicien');
    await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill('technicien@exemple.test');
    await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
    await submit(page).click();
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux MOBI' }).first().click();
    await backend.settle();
    await page.getByRole('tab', { name: 'Mon planning Terminaux MOBI' }).click();
    const cell = page.locator(`[data-jour="${day(0)}"]`);
    await expect(cell.locator('[data-planning-jour="PV-001 · Gombe"]')).toBeVisible();
    await expect(cell.locator('[data-planning-jour="PV-009 · Gombe"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Planifier une intervention' })).toHaveCount(0);
    await cell.locator('[data-planning-jour="PV-001 · Gombe"]').click();
    await expect(page.getByText('Intervention planifiée', { exact: true })).toBeVisible();
    await expect(page.locator('#mobi-point')).toContainText('PV-001');
    expect(backend.errors).toEqual([]);
  });

  test("chef d'agence : planning MOBI de son agence seulement, en lecture", async ({ page }) => {
    const backend = await simulateBackend(page, {
      accounts: [account('chef')],
      tables: {
        ...tables,
        agences: [...tables.agences, { id: 2, nom: 'Limete', codePDV: '002', region: 'Nord', secteur: 'Secteur 1', is_current: true, statut: 'Actif' }],
        chefs_agence: [person('chef', { id: 12, agenceEnCharge: 'Gombe', codePDV: '001' })],
        techniciens,
        mobi_planning: [planning({ date_prevue: day(1) }), planning({ id: 72, date_prevue: day(1), agence_nom: 'Limete', point_vente_uid: 'pv-5', code_point_vente: 'PV-005' })],
      },
    });
    await page.goto('/espace-chef-agence');
    await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill('chef@exemple.test');
    await submit(page).click();
    await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
    await submit(page).click();
    await expect(menuOf(page)).toBeVisible();
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux MOBI' }).first().click();
    await backend.settle();
    await page.getByRole('tab', { name: 'Planification' }).click();
    await page.getByLabel('Aller à une date').fill(day(1));
    const cell = page.locator(`[data-jour="${day(1)}"]`);
    await expect(cell.locator('[data-planning-jour="PV-001 · Gombe"]')).toBeVisible();
    await expect(cell.locator('[data-planning-jour="PV-005 · Limete"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Planifier une intervention' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Visualiser sur carte' })).toHaveCount(0);
    expect(backend.writes().filter((write) => write.table === 'mobi_planning')).toEqual([]);
    expect(backend.errors).toEqual([]);
  });
  test('technicien : « Mon planning » regroupe 20XX, MOBI et campagnes, avec filtres', async ({ page }) => {
    const backend = await simulateBackend(page, {
      accounts: [account('technicien')],
      tables: {
        ...tables, techniciens,
        campagnes: [{ id: 'c1', nom: 'Préventive décembre', date_debut: day(0), date_fin: day(40), statut: 'lancee' }],
        planning_maintenance: [
          { id: 80, campagne_id: 'c1', date_planification: day(1), creneau: 'matin', region: 'Nord', agence_id: 1, agence_nom: 'Gombe', technicien_id: 7, technicien_label: 'Ali Traoré', statut: 'planifiee' },
          { id: 81, date_planification: day(1), creneau: 'matin', region: 'Nord', agence_id: 1, agence_nom: 'Gombe', technicien_id: 8, technicien_label: 'Binta Sow', statut: 'planifiee' },
        ],
        mobi_planning: [planning({ date_prevue: day(1), creneau: 'apres_midi' })],
        interventions_maintenance: [],
        terminaux: [],
      },
    });
    await page.goto('/espace-technicien');
    await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill('technicien@exemple.test');
    await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
    await submit(page).click();
    await expect(menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux 20XX' })).toHaveCount(1);
    await menuOf(page).locator('.space-menu-item').filter({ hasText: /^Mon planning$/ }).first().click();
    await backend.settle();
    await page.getByLabel('Aller à une date').fill(day(1));
    const cell = page.locator(`[data-jour="${day(1)}"]`);
    // Ses deux interventions (20XX de campagne, MOBI) ; pas celle de Binta.
    await expect(cell.locator('[data-planning-jour]')).toHaveCount(2);
    await expect(cell.locator('[data-planning-jour="Gombe"]')).toHaveAttribute('data-serie', 'Préventive décembre');
    await expect(cell.locator('[data-planning-jour="PV-001 · Gombe"]')).toBeVisible();
    // Clic sur une intervention : ses détails (campagne, technicien, créneau, terminaux).
    await cell.locator('[data-planning-jour="Gombe"]').click();
    const details = page.locator('[data-planning-details]');
    await expect(details).toContainText('Préventive décembre');
    await expect(details).toContainText('Ali Traoré');
    await expect(details).toContainText('Terminaux 20XX');
    await page.keyboard.press('Escape');
    await expect(details).toHaveCount(0);
    await expect(page.locator('[data-mon-planning-kpi]')).toContainText('1 Terminaux 20XX · 1 MOBI · 1 de campagne');
    // Carte : jour choisi sans intervention → agences de la période affichée (pas de carte vide).
    await page.getByLabel('Aller à une date').fill(day(3));
    await page.getByRole('button', { name: 'Visualiser sur carte' }).click();
    await expect(page.locator('[data-carte]')).toContainText('période affichée');
    await expect(page.locator('[data-carte]')).toContainText('Gombe');
    // Jour avec interventions choisi : la carte montre ce jour seul.
    await page.getByLabel('Aller à une date').fill(day(1));
    await expect(page.locator('[data-carte]')).not.toContainText('période affichée');
    await page.getByRole('button', { name: 'Masquer la carte' }).click();
    // Légende des campagnes : un clic n'affiche que cette campagne, un second remet tout.
    const legende = page.locator('[data-campagnes-legende]');
    await expect(legende.locator('[data-campagne-legende="Préventive décembre"]')).toContainText('1');
    await legende.locator('[data-campagne-legende="Préventive décembre"]').click();
    await expect(cell.locator('[data-planning-jour]')).toHaveCount(1);
    await legende.locator('[data-campagne-legende="Préventive décembre"]').click();
    await expect(cell.locator('[data-planning-jour]')).toHaveCount(2);
    // Filtre Campagnes : seulement l'intervention de la campagne.
    await page.getByRole('combobox', { name: 'Campagnes' }).click();
    await page.getByRole('option', { name: 'Préventive décembre' }).click();
    await page.keyboard.press('Escape');
    await expect(cell.locator('[data-planning-jour]')).toHaveCount(1);
    await expect(cell.locator('[data-planning-jour="Gombe"]')).toBeVisible();
    expect(backend.errors).toEqual([]);
  });
  test("chef d'agence : « Planning Maintenance » regroupe 20XX et MOBI de son agence, filtre par campagne", async ({ page }) => {
    const backend = await simulateBackend(page, {
      accounts: [account('chef')],
      tables: {
        ...tables, techniciens,
        chefs_agence: [person('chef', { id: 12, agenceEnCharge: 'Gombe', codePDV: '001' })],
        campagnes: [{ id: 'c1', nom: 'Préventive décembre', date_debut: day(0), date_fin: day(40), statut: 'lancee' }],
        planning_maintenance: [
          { id: 90, campagne_id: 'c1', date_planification: day(2), creneau: 'matin', region: 'Nord', agence_id: 1, agence_nom: 'Gombe', technicien_id: 7, technicien_label: 'Ali Traoré', statut: 'planifiee' },
          { id: 91, date_planification: day(2), creneau: 'matin', region: 'Nord', agence_id: 2, agence_nom: 'Limete', technicien_id: 8, technicien_label: 'Binta Sow', statut: 'planifiee' },
        ],
        mobi_planning: [planning({ date_prevue: day(2), creneau: 'apres_midi' })],
        interventions_maintenance: [],
        terminaux: [],
      },
    });
    await page.goto('/espace-chef-agence');
    await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill('chef@exemple.test');
    await submit(page).click();
    await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
    await submit(page).click();
    await expect(menuOf(page)).toBeVisible();
    // Menu groupé : Gestion guichetière, États comptables, Gestion Terminaux.
    const groupe = (label: string) => menuOf(page).locator(`[data-menu-group="${label}"]`);
    await expect(groupe('Gestion guichetières').locator('.space-menu-item')).toHaveText([/Mon Planning/, /Mes Guichetières/, /Suivi Pointage/, /Demandes d'absence/]);
    await expect(groupe('Gestion Terminaux').locator('.space-menu-item')).toHaveText([/Planning Maintenance/, /Terminaux 20XX/, /Terminaux MOBI/, /Tickets/]);
    await expect(groupe('États comptables').locator('.space-menu-item')).toHaveText([/États comptables/, /Rapports/, /Paiement Gros Gain/]);
    // Replier un groupe masque ses onglets ; le déplier les remet.
    await groupe('Gestion Terminaux').getByRole('button', { name: /Gestion Terminaux/ }).click();
    await expect(groupe('Gestion Terminaux').locator('.space-menu-item')).toHaveCount(0);
    await groupe('Gestion Terminaux').getByRole('button', { name: /Gestion Terminaux/ }).click();
    // Menus renommés.
    await expect(menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux 20XX' })).toHaveCount(1);
    await expect(menuOf(page).locator('.space-menu-item').filter({ hasText: 'Point de Vente Mobi' })).toHaveCount(0);
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Planning Maintenance' }).first().click();
    await backend.settle();
    await page.getByLabel('Aller à une date').fill(day(2));
    const cell = page.locator(`[data-jour="${day(2)}"]`);
    // Gombe : 20XX (campagne) et MOBI ; pas Limete.
    await expect(cell.locator('[data-planning-jour]')).toHaveCount(2);
    await expect(cell.locator('[data-planning-jour="Gombe"]')).toHaveAttribute('data-serie', 'Préventive décembre');
    // Pas de carte dans l'espace Chef d'agence.
    await expect(page.getByRole('button', { name: 'Visualiser sur carte' })).toHaveCount(0);
    // Champ « Terminaux » fusionné : un point de vente MOBI seulement.
    await page.getByRole('combobox', { name: 'Terminaux' }).click();
    await page.getByRole('option', { name: 'MOBI · PV-001' }).click();
    await page.keyboard.press('Escape');
    await expect(cell.locator('[data-planning-jour]')).toHaveCount(1);
    await expect(cell.locator('[data-planning-jour="PV-001 · Gombe"]')).toBeVisible();
    await page.getByRole('combobox', { name: /^Terminaux/ }).click();
    await page.getByRole('option', { name: 'MOBI · PV-001' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('combobox', { name: 'Campagnes' }).click();
    await page.getByRole('option', { name: 'Préventive décembre' }).click();
    await page.keyboard.press('Escape');
    await expect(cell.locator('[data-planning-jour]')).toHaveCount(1);
    expect(backend.writes().filter((write) => ['planning_maintenance', 'mobi_planning'].includes(write.table))).toEqual([]);
    // Terminaux 20XX : pas de carte non plus (suivi et planification).
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux 20XX' }).first().click();
    await backend.settle();
    await expect(page.getByRole('heading', { name: 'Terminaux 20XX' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Visualiser sur carte/ })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Planification de Maintenance' }).click();
    await expect(page.getByRole('button', { name: /Visualiser sur (la )?carte/ })).toHaveCount(0);
    expect(backend.errors).toEqual([]);
  });
  // Planning Maintenance des espaces de supervision : les agences du périmètre seulement.
  const supervisionTables = {
    ...tables, techniciens,
    agences: [
      { id: 1, nom: 'Gombe', codePDV: '001', region: 'Nord', secteur: 'Secteur 1', is_current: true, statut: 'Actif' },
      { id: 2, nom: 'Limete', codePDV: '002', region: 'Sud', secteur: 'Secteur 2', is_current: true, statut: 'Actif' },
    ],
    campagnes: [],
    planning_maintenance: [
      { id: 95, date_planification: day(2), creneau: 'matin', region: 'Nord', agence_id: 1, agence_nom: 'Gombe', technicien_id: 7, technicien_label: 'Ali Traoré', statut: 'planifiee' },
      { id: 96, date_planification: day(2), creneau: 'matin', region: 'Sud', agence_id: 2, agence_nom: 'Limete', technicien_id: 8, technicien_label: 'Binta Sow', statut: 'planifiee' },
    ],
    mobi_planning: [
      planning({ date_prevue: day(2), creneau: 'apres_midi' }),
      planning({ id: 79, date_prevue: day(2), creneau: 'matin', point_vente_uid: 'pv-5', code_point_vente: 'PV-005', agence_nom: 'Limete', technicien_id: '8', technicien_nom: 'Binta Sow' }),
    ],
    points_vente_mobi: [
      ...tables.points_vente_mobi,
      { id: 20, pointVenteUid: 'pv-5', codePointVente: 'PV-005', region: 'Sud', agenceNom: 'Limete', agenceCodePDV: '002', terminalReference: 'MOB-5', guichetiereMatricule: 'G-5', guichetiereNom: 'Mariam Sow', dateDebutValidite: '2026-02-01', statut: 'Actif' },
    ],
    interventions_maintenance: [],
    terminaux: [],
  };
  for (const space of [
    { name: 'chef de secteur', id: 'secteur', path: '/espace-chef-secteur', extra: { chefs_secteur: [person('secteur', { secteurEnCharge: 'Secteur 1', codeSecteur: 'S1' })] } },
    { name: 'directeur régional', id: 'regional', path: '/espace-validation-paiement-gain', extra: { validateurs_paiement_gain: [person('regional', { fonction: 'Directeur régional', regionAssignee: 'Nord' })] } },
  ]) {
    test(`${space.name} : « Planning Maintenance » et « Terminaux MOBI » de son périmètre ; menu Terminaux 20XX`, async ({ page }) => {
      const backend = await simulateBackend(page, { accounts: [account(space.id)], tables: { ...supervisionTables, ...space.extra } });
      await page.goto(space.path);
      await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(`${space.id}@exemple.test`);
      await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
      await submit(page).click();
      await expect(menuOf(page)).toBeVisible();
      await expect(menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux 20XX' })).toHaveCount(1);
      await expect(menuOf(page).locator('.space-menu-item').filter({ hasText: /^Maintenance/ })).toHaveCount(0);
      await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Planning Maintenance' }).first().click();
      await backend.settle();
      await page.getByLabel('Aller à une date').fill(day(2));
      const cell = page.locator(`[data-jour="${day(2)}"]`);
      // Gombe (20XX et MOBI) est dans le périmètre ; Limete n'y est pas.
      await expect(cell.locator('[data-planning-jour]')).toHaveCount(2);
      await expect(cell.locator('[data-planning-jour="Gombe"]')).toBeVisible();
      await expect(cell.locator('[data-planning-jour="Limete"]')).toHaveCount(0);

      // Terminaux MOBI : points de vente et planning du périmètre seulement, en lecture.
      await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Terminaux MOBI' }).first().click();
      await backend.settle();
      await expect(page.locator('[data-mobi-point]')).toHaveCount(1);
      await expect(page.locator('[data-mobi-point="PV-001"]')).toContainText('MOB-1');
      await page.getByRole('tab', { name: 'Planification' }).click();
      await page.getByLabel('Aller à une date').fill(day(2));
      const mobiCell = page.locator(`[data-jour="${day(2)}"]`);
      await expect(mobiCell.locator('[data-planning-jour="PV-001 · Gombe"]')).toBeVisible();
      await expect(mobiCell.locator('[data-planning-jour="PV-005 · Limete"]')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Planifier une intervention' })).toHaveCount(0);
      expect(backend.writes().filter((write) => ['planning_maintenance', 'mobi_planning'].includes(write.table))).toEqual([]);
      expect(backend.errors).toEqual([]);
    });
  }
});
