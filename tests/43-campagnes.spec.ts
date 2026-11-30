import { test, expect, type Page } from '@playwright/test';
import { EXPLOITATION_ACCESS_LEVELS, EXPLOITATION_MENU_PERMISSIONS } from '../src/lib/exploitationProfiles.js';
import { simulateBackend, type Account, type Row } from './helpers/simulatedBackend';

// Campagnes d'interventions, sur une base simulée : création, couverture des zones, lancement,
// proposition de planning, suivi, planification par le technicien. La base simulée ne change pas
// après une écriture : on vérifie ce qui est envoyé.
const pad = (n: number) => String(n).padStart(2, '0');
const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const at = (days: number) => new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();
const account = (id: string): Account => ({ id: `auth-${id}`, email: `${id}@exemple.test`, password: 'motdepasse-test' });
const person = (id: string, extra: Row = {}): Row => ({ id: `${id}-1`, nom: 'Diallo', prenom: 'Awa', email: `${id}@exemple.test`, matricule: `M-${id}`, auth_user_id: `auth-${id}`, is_current: true, statut: 'Actif', ...extra });
const allWrite = Object.fromEntries(EXPLOITATION_MENU_PERMISSIONS.map(({ path }) => [path, EXPLOITATION_ACCESS_LEVELS.WRITE]));
const FEATURES = { id: 1, key: 'functionalites_espaces', value: { campagnes: true, 'zones-techniciens': true } };

const campagne = (extra: Row = {}): Row => ({
  id: 'c1', nom: 'Préventive décembre', date_debut: day(0), date_fin: day(40), cibles: ['20xx', 'mobi'], type_intervention: 'preventive',
  nb_interventions: 1, periodicite: 'mois', mode_planification: 'exploitation', perimetre: { regions: ['Nord'], secteurs: [], agences: [] }, statut: 'brouillon', ...extra,
});
const base: Record<string, Row[]> = {
  app_settings: [FEATURES],
  agences: [
    { id: 1, nom: 'Gombe', codePDV: '001', region: 'Nord', secteur: 'S1', is_current: true, statut: 'Actif' },
    { id: 2, nom: 'Limete', codePDV: '002', region: 'Nord', secteur: 'S1', is_current: true, statut: 'Actif' },
    { id: 3, nom: 'Matadi', codePDV: '003', region: 'Sud', secteur: 'S2', is_current: true, statut: 'Actif' },
  ],
  regions: [{ id: 'r1', nom: 'Nord' }, { id: 'r2', nom: 'Sud' }],
  secteurs: [{ id: 's1', nom: 'S1', region: 'Nord', code: 'S1' }],
  techniciens: [person('technicien', { id: 7, nom: 'Traoré', prenom: 'Ali', matricule: 'T-7' }), { id: 8, nom: 'Sow', prenom: 'Binta', matricule: 'T-8' }],
  profils_exploitation: [person('exploitation', { permissions: allWrite })],
  points_vente_mobi: [{ id: 10, pointVenteUid: 'pv-1', codePointVente: 'PV-001', region: 'Nord', agenceNom: 'Gombe', agenceCodePDV: '001', terminalReference: 'MOB-1', guichetiereMatricule: 'G-1', dateDebutValidite: '2026-01-01', statut: 'Actif' }],
  // Zone Nord : Gombe seulement (Limete n'est dans aucune zone).
  zones_techniciens: [{ id: 'z1', nom: 'Bamako Nord', statut: 'active' }],
  zones_techniciens_perimetre: [{ id: 'p1', zone_id: 'z1', element_type: 'agence', element_cle: '001', element_nom: 'Gombe', debut: at(-60), fin: null }],
  zones_techniciens_affectations: [{ id: 'a1', zone_id: 'z1', technicien_id: '7', technicien_nom: 'Ali Traoré', role: 'titulaire', debut: at(-30), fin: null, annulee: false }],
};

const menuOf = (page: Page) => page.getByRole('navigation', { name: /^Menu · / });
const submit = (page: Page) => page.locator('main form button[type="submit"], form button[type="submit"]').first();
const signIn = async (page: Page, path: string, id: string) => {
  await page.goto(path);
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(`${id}@exemple.test`);
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await submit(page).click();
  await expect(menuOf(page)).toBeVisible();
};
const openCampagnes = async (page: Page, backend: { settle: () => Promise<void> }) => {
  await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Campagnes' }).first().click();
  await backend.settle();
};
const rpcBody = (page: Page, fn: string) => page.waitForRequest((req) => req.url().includes(`/rest/v1/rpc/${fn}`)).then((req) => req.postDataJSON());

test.describe('Campagnes (base simulée)', () => {
  test('désactivées par défaut : ni menu, ni onglet technicien', async ({ page }) => {
    const backend = await simulateBackend(page, { accounts: [account('exploitation')], tables: { ...base, app_settings: [] } });
    await signIn(page, '/espace-exploitation', 'exploitation');
    await backend.settle();
    await expect(menuOf(page).locator('.space-menu-item').filter({ hasText: 'Campagnes' })).toHaveCount(0);
    expect(backend.reads.filter((table) => table.startsWith('campagne'))).toEqual([]);
  });

  test('créer un brouillon : périmètre et aperçu du volume', async ({ page }) => {
    const backend = await simulateBackend(page, { accounts: [account('exploitation')], tables: { ...base, campagnes: [] } });
    await signIn(page, '/espace-exploitation', 'exploitation');
    await openCampagnes(page, backend);
    await page.getByRole('button', { name: 'Nouvelle campagne' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Nom').fill('Préventive T1');
    await dialog.getByLabel('Début').fill(day(0));
    await dialog.getByLabel('Fin').fill(day(20));
    await dialog.getByLabel('Terminaux MOBI').check();
    await dialog.locator('#campagne-regions').click();
    await page.getByRole('option', { name: 'Nord' }).click();
    await dialog.getByRole('heading', { name: 'Nouvelle campagne' }).click();
    await expect(dialog.locator('[data-apercu]')).toContainText('2 agence(s), 1 point(s) de vente Mobi');
    // La région a coché ses agences : toutes visibles dans la liste intégrée, groupées par région.
    const picker = dialog.locator('[data-agences-picker]');
    await expect(picker.locator('[data-agences-compteur]')).toHaveText('2 / 3 agence(s)');
    await expect(picker.locator('[data-agence-option][data-checked]')).toHaveCount(2);
    await expect(picker.locator('[data-agences-region]')).toHaveCount(2);
    // On décoche Limete ; on cherche puis coche Matadi ; « Sélectionnées » ne montre que le choix.
    await picker.locator('[data-agence-option="002"]').click();
    await picker.getByLabel('Rechercher une agence').fill('mata');
    await expect(picker.locator('[data-agence-option]')).toHaveCount(1);
    await picker.locator('[data-agence-option="003"]').click();
    await picker.getByLabel('Rechercher une agence').fill('');
    await picker.getByRole('radio', { name: /Sélectionnées/ }).click();
    await expect(picker.locator('[data-agence-option]')).toHaveCount(2);
    // Case de la région Sud : la décocher retire Matadi.
    await picker.getByRole('radio', { name: 'Toutes' }).click();
    await picker.getByLabel('Toutes les agences : Sud').uncheck();
    await expect(picker.locator('[data-agence-option][data-checked]')).toHaveCount(1);
    await expect(picker.locator('[data-agences-compteur]')).toHaveText('1 / 3 agence(s)');
    await expect(dialog.locator('[data-apercu]')).toContainText('1 agence(s), 1 point(s) de vente Mobi');
    await dialog.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
    await expect.poll(() => backend.writes().filter((write) => write.table === 'campagnes').length).toBe(1);
    expect(backend.writes().find((write) => write.table === 'campagnes')!.body).toMatchObject({
      nom: 'Préventive T1', date_debut: day(0), date_fin: day(20), cibles: ['20xx', 'mobi'], nb_interventions: 1, periodicite: 'mois',
      mode_planification: 'exploitation', perimetre: { regions: ['Nord'], agences: ['001'] },
    });
    expect(backend.errors).toEqual([]);
  });

  test('couverture des zones puis lancement : interventions par agence et par point de vente', async ({ page }) => {
    const backend = await simulateBackend(page, { accounts: [account('exploitation')], tables: { ...base, campagnes: [campagne()] } });
    await signIn(page, '/espace-exploitation', 'exploitation');
    await openCampagnes(page, backend);
    await page.locator('[data-campagne="Préventive décembre"]').getByRole('button').click();
    await backend.settle();
    // Gombe (20XX et PV-001) a un technicien ; Limete n'est dans aucune zone.
    await expect(page.locator('[data-couverture="Gombe"]')).toContainText('Ali Traoré');
    await expect(page.locator('[data-couverture="PV-001"]')).toContainText('Ali Traoré');
    await expect(page.locator('[data-couverture="Limete"]')).toContainText('Sans technicien');
    await expect(page.locator('[data-non-couverts]')).toContainText('Limete');

    const body = rpcBody(page, 'campagne_lancer');
    await page.getByRole('button', { name: 'Lancer', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Lancer' }).click();
    const { p } = await body;
    expect(p.campagne_id).toBe('c1');
    const first = p.echeances.filter((e: Row) => e.periode_debut === day(0));
    expect(first.map((e: Row) => [e.cible, e.agence_nom, e.code_point_vente, e.technicien_id])).toEqual([
      ['20xx', 'Gombe', null, '7'], ['mobi', 'Gombe', 'PV-001', '7'], ['20xx', 'Limete', null, null],
    ]);
    expect(backend.errors).toEqual([]);
  });

  test('mode techniciens : lancement refusé tant qu’une agence n’a pas de technicien', async ({ page }) => {
    const backend = await simulateBackend(page, { accounts: [account('exploitation')], tables: { ...base, campagnes: [campagne({ mode_planification: 'technicien' })] } });
    await signIn(page, '/espace-exploitation', 'exploitation');
    await openCampagnes(page, backend);
    await page.locator('[data-campagne="Préventive décembre"]').getByRole('button').click();
    await backend.settle();
    await page.getByRole('button', { name: 'Lancer', exact: true }).click();
    await expect(page.getByText('Zones incomplètes', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Gérer les zones' })).toBeVisible();
  });

  test('planifier (Exploitation) : proposition modifiable, puis validation ; suivi', async ({ page }) => {
    const echeances = [
      { id: 101, campagne_id: 'c1', cible: '20xx', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', region: 'Nord', periode_debut: day(0), periode_fin: day(30), rang: 1, technicien_id: '7', technicien_nom: 'Ali Traoré', statut: 'a_planifier' },
      { id: 102, campagne_id: 'c1', cible: 'mobi', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', periode_debut: day(0), periode_fin: day(30), rang: 1, technicien_id: '7', technicien_nom: 'Ali Traoré', statut: 'a_planifier' },
      { id: 103, campagne_id: 'c1', cible: '20xx', agence_code: '002', agence_id: '2', agence_nom: 'Limete', periode_debut: day(0), periode_fin: day(30), rang: 1, technicien_id: null, statut: 'a_planifier' },
      { id: 104, campagne_id: 'c1', cible: 'mobi', agence_code: '001', agence_nom: 'Gombe', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', periode_debut: day(-30), periode_fin: day(-1), rang: 1, technicien_id: '7', technicien_nom: 'Ali Traoré', statut: 'planifiee', planning_ref: 55 },
    ];
    const backend = await simulateBackend(page, {
      accounts: [account('exploitation')],
      tables: { ...base, campagnes: [campagne({ statut: 'lancee' })], campagne_echeances: echeances, mobi_planning: [{ id: 55, campagne_id: 'c1', statut: 'realisee', date_prevue: day(-5), creneau: 'matin', point_vente_uid: 'pv-1', technicien_id: '7' }] },
    });
    await signIn(page, '/espace-exploitation', 'exploitation');
    await openCampagnes(page, backend);
    await page.locator('[data-campagne="Préventive décembre"]').getByRole('button').click();
    await backend.settle();

    // Suivi : 3 à planifier, 1 réalisée (planning MOBI réalisé).
    await expect(page.locator('[data-avancement="Ali Traoré"]')).toContainText('3');

    await page.getByRole('tab', { name: 'Planifier' }).click();
    await page.getByLabel("Technicien si la zone n'en a pas").click();
    await page.getByRole('option', { name: 'Binta Sow' }).click();
    await page.getByRole('button', { name: 'Proposer le planning' }).click();
    await expect(page.locator('[data-proposition]')).toHaveCount(3);
    await expect(page.locator('[data-proposition="Limete"]')).toContainText('Binta Sow');

    const body = rpcBody(page, 'campagne_planifier');
    await page.getByRole('button', { name: /Valider le planning \(3\)/ }).click();
    const { p } = await body;
    expect(p.campagne_id).toBe('c1');
    expect(p.lignes.map((ligne: Row) => [ligne.echeance_id, ligne.technicien_id])).toEqual(expect.arrayContaining([[101, '7'], [102, '7'], [103, '8']]));
    for (const ligne of p.lignes) {
      expect(ligne.date >= day(0) && ligne.date <= day(30)).toBe(true);
      expect([0, 6]).not.toContain(new Date(`${ligne.date}T12:00:00`).getDay());
    }
    expect(backend.errors).toEqual([]);
  });

  test('planifier : période trop courte, interventions réparties sur la suite de la campagne', async ({ page }) => {
    // Période d'un seul jour (aujourd'hui) ; Ali a déjà une intervention ce jour-là.
    const one = { campagne_id: 'c1', periode_debut: day(0), periode_fin: day(0), rang: 1, statut: 'a_planifier' };
    const echeances = [
      { ...one, id: 501, cible: '20xx', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', technicien_id: '7', technicien_nom: 'Ali Traoré' },
      { ...one, id: 502, cible: 'mobi', agence_code: '001', agence_nom: 'Gombe', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', technicien_id: '7', technicien_nom: 'Ali Traoré' },
      { ...one, id: 503, cible: '20xx', agence_code: '002', agence_id: '2', agence_nom: 'Limete', technicien_id: null },
    ];
    const backend = await simulateBackend(page, {
      accounts: [account('exploitation')],
      tables: {
        ...base, campagnes: [campagne({ statut: 'lancee' })], campagne_echeances: echeances,
        planning_maintenance: [{ id: 400, date_planification: day(0), creneau: 'matin', agence_id: 9, agence_nom: 'GAO-1', technicien_id: 7, statut: 'planifiee' }],
      },
    });
    await signIn(page, '/espace-exploitation', 'exploitation');
    await openCampagnes(page, backend);
    await page.locator('[data-campagne="Préventive décembre"]').getByRole('button').click();
    await backend.settle();
    await page.getByRole('tab', { name: 'Planifier' }).click();
    await page.getByRole('button', { name: 'Proposer le planning' }).click();
    // Ali est pris le seul jour de la période : Gombe et PV-001 débordent sur la suite de la
    // campagne, un jour chacune, signalées ; Limete (sans technicien) est à ajouter.
    await expect(page.locator('[data-proposition]')).toHaveCount(2);
    await expect(page.locator('[data-proposition="Gombe"] [data-hors-periode]')).toBeVisible();
    await expect(page.locator('[data-proposition] [data-surcharge]')).toHaveCount(0);
    await expect(page.locator('[data-non-placee="Limete"]')).toBeVisible();

    // Retirer puis remettre PV-001 ; ajouter Limete et choisir son technicien.
    await page.getByRole('button', { name: 'Retirer PV-001' }).click();
    await expect(page.locator('[data-proposition]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Tout ajouter' }).click();
    await expect(page.locator('[data-proposition]')).toHaveCount(3);
    await expect(page.locator('[data-non-placees]')).toHaveCount(0);
    await expect(page.getByText('1 ligne(s) à corriger')).toBeVisible();
    await page.locator('[data-proposition="Limete"]').getByRole('combobox', { name: 'Technicien' }).click();
    await page.getByRole('option', { name: 'Binta Sow' }).click();

    const body = rpcBody(page, 'campagne_planifier');
    await page.getByRole('button', { name: /Valider le planning \(3\)/ }).click();
    const { p } = await body;
    expect(p.lignes.map((ligne: Row) => [ligne.echeance_id, ligne.technicien_id]).sort()).toEqual([[501, '7'], [502, '7'], [503, '8']]);
    // Ali : dates réparties après la période, dans la campagne, une par jour.
    const ali = p.lignes.filter((ligne: Row) => ligne.technicien_id === '7').map((ligne: Row) => ligne.date);
    expect(new Set(ali).size).toBe(2);
    for (const date of ali) expect(date > day(0) && date <= day(40)).toBe(true);
    // Limete : Binta est libre, le jour de la période convient.
    expect(p.lignes.find((ligne: Row) => ligne.echeance_id === 503).date).toBe(day(0));
    expect(backend.errors).toEqual([]);
  });

  test('planning de la campagne : calendrier 20XX et MOBI, filtre par terminaux, carte', async ({ page }) => {
    const backend = await simulateBackend(page, {
      accounts: [account('exploitation')],
      tables: {
        ...base,
        campagnes: [campagne({ statut: 'lancee' })],
        campagne_echeances: [
          { id: 201, campagne_id: 'c1', cible: '20xx', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', periode_debut: day(0), periode_fin: day(40), rang: 1, technicien_id: '7', statut: 'planifiee', planning_ref: 300 },
          { id: 202, campagne_id: 'c1', cible: 'mobi', agence_code: '001', agence_nom: 'Gombe', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', periode_debut: day(0), periode_fin: day(40), rang: 1, technicien_id: '7', statut: 'planifiee', planning_ref: 301 },
          { id: 203, campagne_id: 'c1', cible: '20xx', agence_code: '002', agence_id: '2', agence_nom: 'Limete', periode_debut: day(0), periode_fin: day(40), rang: 1, technicien_id: null, statut: 'a_planifier' },
        ],
        // Interventions dans plus d'un mois : le calendrier s'ouvre dessus.
        planning_maintenance: [{ id: 300, campagne_id: 'c1', date_planification: day(35), creneau: 'matin', region: 'Nord', agence_id: 1, agence_nom: 'Gombe', technicien_id: 7, technicien_label: 'Ali Traoré', statut: 'planifiee' }],
        mobi_planning: [{ id: 301, campagne_id: 'c1', date_prevue: day(35), creneau: 'apres_midi', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', agence_nom: 'Gombe', region: 'Nord', technicien_id: '7', technicien_nom: 'Ali Traoré', statut: 'planifiee' }],
        interventions_maintenance: [],
        terminaux: [],
      },
    });
    await signIn(page, '/espace-exploitation', 'exploitation');
    await openCampagnes(page, backend);
    await page.locator('[data-campagne="Préventive décembre"]').getByRole('button').click();
    await backend.settle();
    await page.getByRole('tab', { name: 'Planning' }).click();
    await expect(page.getByLabel('Aller à une date')).toHaveValue(day(35));
    await expect(page.locator('[data-planning-resume]')).toContainText('1 intervention(s) 20XX planifiée(s)');
    await expect(page.locator('[data-planning-resume]')).toContainText('1 intervention(s) pas encore planifiée(s)');
    // Limete n'est pas encore planifiée : listée sous le calendrier.
    await expect(page.locator('[data-restante="Limete"]')).toBeVisible();
    await expect(page.locator('[data-restante="Gombe"]')).toHaveCount(0);
    // Vue liste : les deux interventions du mois.
    await page.getByRole('button', { name: 'Liste' }).click();
    await expect(page.locator('[data-planning-ligne]')).toHaveCount(2);
    await page.getByRole('button', { name: 'Calendrier' }).click();
    const cell = page.locator(`[data-jour="${day(35)}"]`);
    await expect(cell.locator('[data-planning-jour="Gombe"]')).toContainText('Matin');
    await expect(cell.locator('[data-planning-jour="PV-001 · Gombe"]')).toContainText('Après-midi');
    // Filtre « Terminaux » (la campagne couvre 20XX et MOBI) : MOBI seulement.
    await page.getByRole('combobox', { name: 'Terminaux' }).click();
    await page.getByRole('option', { name: 'Terminaux MOBI' }).click();
    await page.keyboard.press('Escape');
    await expect(cell.locator('[data-planning-jour="Gombe"]')).toHaveCount(0);
    await expect(cell.locator('[data-planning-jour="PV-001 · Gombe"]')).toBeVisible();
    await page.getByRole('button', { name: 'Visualiser sur carte' }).click();
    await expect(page.locator('[data-carte]')).toContainText('Interventions de la campagne');
    // Interventions : date et créneau prévus ; celles pas encore planifiées en dernier, sans date.
    await page.getByRole('tab', { name: 'Interventions' }).click();
    const lignes = page.locator('[data-echeance]');
    await expect(lignes).toHaveCount(3);
    await expect(lignes.nth(0).locator('[data-date-prevue]')).toHaveAttribute('data-date-prevue', day(35));
    await expect(page.locator('[data-echeance="PV-001"] [data-date-prevue]')).toContainText('Après-midi');
    await expect(page.locator('[data-echeance="Limete"] [data-date-prevue]')).toHaveAttribute('data-date-prevue', '');
    await expect(lignes.nth(2)).toHaveAttribute('data-echeance', 'Limete');
    expect(backend.errors).toEqual([]);
  });

  test('vue d’ensemble : KPI globaux, état de suivi par campagne, planning global', async ({ page }) => {
    const periode = { periode_debut: day(-10), periode_fin: day(20), rang: 1, technicien_id: '7', technicien_nom: 'Ali Traoré' };
    const backend = await simulateBackend(page, {
      accounts: [account('exploitation')],
      tables: {
        ...base,
        campagnes: [
          campagne({ statut: 'lancee' }),
          campagne({ id: 'c2', nom: 'Curative janvier', statut: 'lancee' }),
          campagne({ id: 'c3', nom: 'Brouillon T2' }),
        ],
        campagne_echeances: [
          // c1 : une MOBI en retard (date passée), une 20XX planifiée à venir.
          { ...periode, id: 1, campagne_id: 'c1', cible: 'mobi', agence_code: '001', agence_nom: 'Gombe', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', statut: 'planifiee', planning_ref: 601 },
          { ...periode, id: 2, campagne_id: 'c1', cible: '20xx', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', statut: 'planifiee', planning_ref: 600 },
          // c2 : une agence encore à planifier.
          { ...periode, id: 3, campagne_id: 'c2', cible: '20xx', agence_code: '002', agence_id: '2', agence_nom: 'Limete', statut: 'a_planifier' },
        ],
        planning_maintenance: [{ id: 600, campagne_id: 'c1', date_planification: day(3), creneau: 'matin', region: 'Nord', agence_id: 1, agence_nom: 'Gombe', technicien_id: 7, technicien_label: 'Ali Traoré', statut: 'planifiee' }],
        mobi_planning: [{ id: 601, campagne_id: 'c1', date_prevue: day(-2), creneau: 'matin', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', agence_nom: 'Gombe', region: 'Nord', technicien_id: '7', technicien_nom: 'Ali Traoré', statut: 'planifiee' }],
        interventions_maintenance: [],
        terminaux: [],
      },
    });
    await signIn(page, '/espace-exploitation', 'exploitation');
    await openCampagnes(page, backend);

    // État de suivi de chaque campagne.
    await expect(page.locator('[data-campagne="Préventive décembre"] [data-sante]')).toHaveAttribute('data-sante', 'en_retard');
    await expect(page.locator('[data-campagne="Curative janvier"] [data-sante]')).toHaveAttribute('data-sante', 'a_planifier');
    await expect(page.locator('[data-campagne="Brouillon T2"] [data-sante]')).toHaveAttribute('data-sante', 'a_lancer');
    // c1 : 2 sur 2 planifiées, 0 réalisée.
    await expect(page.locator('[data-campagne="Préventive décembre"] [data-avancement-campagne]')).toHaveAttribute('data-avancement-campagne', '100/0');
    await expect(page.locator('[data-campagne="Curative janvier"]')).toContainText('1 à planifier');
    // KPI globaux et répartition des campagnes en cours.
    const kpis = page.locator('[data-kpi-global]');
    await expect(kpis).toContainText('Campagnes en cours');
    await expect(kpis).toContainText('1 brouillon(s) · 0 clôturée(s)');
    await expect(page.locator('[data-sante-globale]')).toContainText('1 en retard');
    await expect(page.locator('[data-sante-globale]')).toContainText('1 à planifier');

    // Planning global : s'ouvre sur la prochaine intervention ; filtre par campagne ; clic → campagne.
    await page.getByRole('tab', { name: 'Planning global' }).click();
    await expect(page.getByLabel('Aller à une date')).toHaveValue(day(3));
    // Chaque intervention porte sa campagne (liseré de couleur + nom) ; la légende filtre.
    await expect(page.locator(`[data-jour="${day(3)}"] [data-planning-jour="Gombe"]`)).toHaveAttribute('data-serie', 'Préventive décembre');
    const legende = page.locator('[data-campagnes-legende]');
    await expect(legende.locator('[data-campagne-legende]')).toHaveCount(2);
    await legende.locator('[data-campagne-legende="Curative janvier"]').click();
    await expect(page.locator(`[data-jour="${day(3)}"] [data-planning-jour]`)).toHaveCount(0);
    await legende.locator('[data-campagne-legende="Curative janvier"]').click();
    await expect(page.locator(`[data-jour="${day(3)}"] [data-planning-jour="Gombe"]`)).toBeVisible();
    await page.getByRole('button', { name: 'Liste' }).click();
    await expect(page.locator('[data-planning-global="Gombe"]')).toContainText('Préventive décembre');
    await page.locator('#campagnes-planning-filtre').click();
    await page.getByRole('option', { name: 'Curative janvier' }).click();
    await expect(page.locator('[data-planning-global]')).toHaveCount(0);
    await page.locator('#campagnes-planning-filtre').click();
    await page.getByRole('option', { name: 'Toutes les campagnes' }).click();
    await page.locator('[data-planning-global="Gombe"]').click();
    await expect(page.getByRole('tab', { name: 'Planifier' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Préventive décembre' })).toBeVisible();
    expect(backend.errors).toEqual([]);
  });

  test('interventions : modifier, annuler (retour à planifier), planifier une seule', async ({ page }) => {
    const periode = { campagne_id: 'c1', periode_debut: day(0), periode_fin: day(30), rang: 1 };
    const backend = await simulateBackend(page, {
      accounts: [account('exploitation')],
      tables: {
        ...base,
        campagnes: [campagne({ statut: 'lancee' })],
        campagne_echeances: [
          { ...periode, id: 801, cible: '20xx', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', zone_id: 'z1', technicien_id: '7', technicien_nom: 'Ali Traoré', statut: 'planifiee', planning_ref: 700 },
          { ...periode, id: 802, cible: 'mobi', agence_code: '001', agence_nom: 'Gombe', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', technicien_id: '7', technicien_nom: 'Ali Traoré', statut: 'planifiee', planning_ref: 701 },
          { ...periode, id: 803, cible: '20xx', agence_code: '002', agence_id: '2', agence_nom: 'Limete', technicien_id: null, statut: 'a_planifier' },
        ],
        planning_maintenance: [{ id: 700, campagne_id: 'c1', date_planification: day(5), creneau: 'matin', region: 'Nord', agence_id: 1, agence_nom: 'Gombe', technicien_id: 7, technicien_label: 'Ali Traoré', statut: 'planifiee' }],
        mobi_planning: [{ id: 701, campagne_id: 'c1', date_prevue: day(6), creneau: 'matin', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', agence_nom: 'Gombe', region: 'Nord', technicien_id: '7', technicien_nom: 'Ali Traoré', statut: 'planifiee' }],
        interventions_maintenance: [],
        terminaux: [],
      },
    });
    await signIn(page, '/espace-exploitation', 'exploitation');
    await openCampagnes(page, backend);
    await page.locator('[data-campagne="Préventive décembre"]').getByRole('button').click();
    await backend.settle();
    await page.getByRole('tab', { name: 'Interventions' }).click();

    // Rappeler le technicien de Gombe : message proposé selon l'état, envoyé dans sa cloche,
    // inscrit dans l'historique de sa zone.
    await page.getByRole('button', { name: 'Rappeler Gombe' }).click();
    const rappel = page.getByRole('dialog').filter({ hasText: 'Envoyer un rappel' });
    await expect(rappel.getByRole('textbox')).toHaveValue(/Bonjour Ali Traoré, l'intervention 20XX Gombe de la campagne « Préventive décembre » est prévue le/);
    await rappel.getByRole('button', { name: 'Envoyer' }).click();
    await expect.poll(() => backend.writes().filter((write) => write.table === 'zones_techniciens_rappels').length).toBe(1);
    expect(backend.writes().find((write) => write.table === 'messages_exploitation')).toMatchObject({ method: 'POST', body: { destinataires: 'technicien', technicien_ids: [7], titre: 'Rappel — Campagne Préventive décembre', categorie: 'urgent' } });
    expect(backend.writes().find((write) => write.table === 'zones_techniciens_rappels')).toMatchObject({ body: { zone_id: 'z1', technicien_id: '7', action_type: 'campagne', action_ref: '801', message_id: 1 } });
    await expect(rappel).toHaveCount(0);
    // Limete n'a pas de technicien : pas de rappel possible.
    await expect(page.getByRole('button', { name: 'Rappeler Limete' })).toBeDisabled();

    // Modifier Gombe (20XX) : date, créneau, technicien prérempli.
    await page.getByRole('button', { name: 'Modifier Gombe' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('#intervention-date')).toHaveValue(day(5));
    await dialog.locator('#intervention-date').fill(day(8));
    await dialog.locator('#intervention-creneau').click();
    await page.getByRole('option', { name: 'Après-midi' }).click();
    let body = rpcBody(page, 'campagne_intervention');
    await dialog.getByRole('button', { name: 'Enregistrer' }).click();
    expect((await body).p).toMatchObject({ echeance_id: 801, action: 'modifier', date: day(8), creneau: 'apres_midi', technicien_id: '7', technicien_nom: 'Ali Traoré' });
    await expect(dialog).toHaveCount(0);

    // Annuler PV-001 : retour « à planifier » (déplanifier).
    await page.getByRole('button', { name: 'Annuler PV-001' }).click();
    body = rpcBody(page, 'campagne_intervention');
    await page.getByRole('dialog').getByRole('button', { name: "Annuler l'intervention" }).click();
    expect((await body).p).toMatchObject({ echeance_id: 802, action: 'deplanifier' });

    // Planifier Limete seule : date proposée, technicien à choisir.
    await page.getByRole('button', { name: 'Planifier Limete' }).click();
    await expect(dialog.locator('#intervention-date')).not.toHaveValue('');
    await expect(dialog.getByRole('button', { name: 'Planifier' })).toBeDisabled();
    await dialog.locator('#intervention-technicien').click();
    await page.getByRole('option', { name: 'Binta Sow' }).click();
    const planifier = rpcBody(page, 'campagne_planifier');
    await dialog.getByRole('button', { name: 'Planifier' }).click();
    const { p } = await planifier;
    expect(p.lignes).toHaveLength(1);
    expect(p.lignes[0]).toMatchObject({ echeance_id: 803, technicien_id: '8', technicien_nom: 'Binta Sow' });
    expect(p.lignes[0].date >= day(0) && p.lignes[0].date <= day(40)).toBe(true);
    expect(backend.errors).toEqual([]);
  });

  test('technicien : planifier les interventions de sa zone', async ({ page }) => {
    const backend = await simulateBackend(page, {
      accounts: [account('technicien')],
      tables: {
        ...base,
        campagnes: [campagne({ statut: 'lancee', mode_planification: 'technicien' })],
        campagne_echeances: [
          { id: 201, campagne_id: 'c1', cible: '20xx', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', periode_debut: day(0), periode_fin: day(30), rang: 1, technicien_id: '7', technicien_nom: 'Ali Traoré', statut: 'a_planifier' },
          { id: 202, campagne_id: 'c1', cible: 'mobi', agence_code: '001', agence_nom: 'Gombe', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', periode_debut: day(0), periode_fin: day(30), rang: 1, technicien_id: '7', technicien_nom: 'Ali Traoré', statut: 'a_planifier' },
        ],
      },
    });
    await signIn(page, '/espace-technicien', 'technicien');
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Campagnes' }).first().click();
    await backend.settle();
    const card = page.locator('[data-campagne="Préventive décembre"]');
    await expect(card).toContainText('2 à planifier');
    await card.getByRole('button', { name: 'Proposer le planning' }).click();
    await expect(card.locator('[data-proposition]')).toHaveCount(2);
    const body = rpcBody(page, 'campagne_planifier');
    await card.getByRole('button', { name: /Valider le planning/ }).click();
    const { p } = await body;
    expect(p.lignes).toHaveLength(2);
    expect(p.lignes.every((ligne: Row) => ligne.technicien_id === '7')).toBe(true);
    expect(backend.errors).toEqual([]);
  });
  test("technicien : campagne planifiée par l'Exploitation, ses interventions avec leur date", async ({ page }) => {
    const periode = { campagne_id: 'c1', periode_debut: day(0), periode_fin: day(30), rang: 1, technicien_id: '7', technicien_nom: 'Ali Traoré' };
    const backend = await simulateBackend(page, {
      accounts: [account('technicien')],
      tables: {
        ...base,
        campagnes: [campagne({ statut: 'lancee' })],
        campagne_echeances: [
          { ...periode, id: 901, cible: '20xx', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', statut: 'planifiee', planning_ref: 950 },
          { ...periode, id: 902, cible: 'mobi', agence_code: '001', agence_nom: 'Gombe', point_vente_uid: 'pv-1', code_point_vente: 'PV-001', statut: 'a_planifier' },
        ],
        planning_maintenance: [{ id: 950, campagne_id: 'c1', date_planification: day(4), creneau: 'apres_midi', region: 'Nord', agence_id: 1, agence_nom: 'Gombe', technicien_id: 7, technicien_label: 'Ali Traoré', statut: 'planifiee' }],
        interventions_maintenance: [],
        terminaux: [],
      },
    });
    await signIn(page, '/espace-technicien', 'technicien');
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Campagnes' }).first().click();
    await backend.settle();
    const card = page.locator('[data-campagne="Préventive décembre"]');
    await expect(card).toContainText('1 planifiée(s)');
    // KPI et planning des campagnes au-dessus des listes.
    await expect(page.locator('[data-campagnes-kpi]')).toContainText('Campagnes en cours');
    await expect(page.locator('[data-campagnes-kpi]')).toContainText('2 intervention(s) au total');
    await expect(page.getByLabel('Aller à une date')).toHaveValue(day(4));
    await expect(card.locator('[data-mon-intervention="Gombe"] [data-date-prevue]')).toHaveAttribute('data-date-prevue', day(4));
    await expect(card.locator('[data-mon-intervention="Gombe"]')).toContainText('Après-midi');
    await expect(card.locator('[data-mon-intervention="PV-001"]')).toContainText("Planifiée par l'Exploitation");
    // Campagne planifiée par l'Exploitation : pas d'outil de planification pour le technicien.
    await expect(card.getByRole('button', { name: 'Proposer le planning' })).toHaveCount(0);
    expect(backend.errors).toEqual([]);
  });
  test("chef d'agence : onglet Campagnes filtré sur son agence, en lecture", async ({ page }) => {
    const periode = { campagne_id: 'c1', periode_debut: day(0), periode_fin: day(30), rang: 1, technicien_id: '7', technicien_nom: 'Ali Traoré' };
    const backend = await simulateBackend(page, {
      accounts: [account('chef')],
      tables: {
        ...base,
        chefs_agence: [person('chef', { id: 12, agenceEnCharge: 'Gombe', codePDV: '001' })],
        campagnes: [campagne({ statut: 'lancee', mode_planification: 'technicien' })],
        campagne_echeances: [
          { ...periode, id: 1001, cible: '20xx', agence_code: '001', agence_id: '1', agence_nom: 'Gombe', statut: 'planifiee', planning_ref: 960 },
          { ...periode, id: 1002, cible: '20xx', agence_code: '002', agence_id: '2', agence_nom: 'Limete', statut: 'a_planifier' },
        ],
        planning_maintenance: [{ id: 960, campagne_id: 'c1', date_planification: day(6), creneau: 'matin', region: 'Nord', agence_id: 1, agence_nom: 'Gombe', technicien_id: 7, technicien_label: 'Ali Traoré', statut: 'planifiee' }],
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
    await menuOf(page).locator('.space-menu-item').filter({ hasText: 'Campagnes' }).first().click();
    await backend.settle();
    const card = page.locator('[data-campagne="Préventive décembre"]');
    // Seule son agence : Gombe, pas Limete ; avec le technicien et la date prévue.
    await expect(card.locator('[data-mon-intervention]')).toHaveCount(1);
    await expect(card.locator('[data-mon-intervention="Gombe"]')).toContainText('Ali Traoré');
    await expect(card.locator('[data-mon-intervention="Gombe"] [data-date-prevue]')).toHaveAttribute('data-date-prevue', day(6));
    // Lecture seule : pas d'outil de planification, même pour une campagne « par les techniciens ».
    await expect(card.getByRole('button', { name: 'Proposer le planning' })).toHaveCount(0);
    expect(backend.writes()).toEqual([]);
    expect(backend.errors).toEqual([]);
  });
  test('volumes : 40 campagnes et leurs interventions, écrans fluides', async ({ page }) => {
    test.setTimeout(180_000);
    const agences = Array.from({ length: 60 }, (_, i) => ({ id: 100 + i, nom: `Agence ${i}`, codePDV: `A${i}`, region: i % 2 ? 'Nord' : 'Sud', secteur: `S${i % 6}`, is_current: true, statut: 'Actif' }));
    const campagnes = Array.from({ length: 40 }, (_, i) => campagne({ id: `v${i}`, nom: `Campagne ${String(i).padStart(2, '0')}`, statut: i % 5 ? 'lancee' : 'cloturee' }));
    const echeances = [];
    const planning20xx = [];
    campagnes.forEach((row, c) => agences.slice(0, 40).forEach((agence, a) => {
      const id = c * 1000 + a;
      const planned = (c + a) % 3 !== 0;
      echeances.push({ id, campagne_id: row.id, cible: '20xx', agence_code: agence.codePDV, agence_id: String(agence.id), agence_nom: agence.nom, periode_debut: day(0), periode_fin: day(30), rang: 1, technicien_id: '7', technicien_nom: 'Ali Traoré', statut: planned ? 'planifiee' : 'a_planifier', planning_ref: planned ? id : null });
      if (planned) planning20xx.push({ id, campagne_id: row.id, date_planification: day((c + a) % 30), creneau: a % 2 ? 'matin' : 'apres_midi', region: agence.region, agence_id: agence.id, agence_nom: agence.nom, technicien_id: 7, technicien_label: 'Ali Traoré', statut: 'planifiee' });
    }));
    const backend = await simulateBackend(page, {
      accounts: [account('exploitation')],
      tables: { ...base, agences, campagnes, campagne_echeances: echeances, planning_maintenance: planning20xx, mobi_planning: [], interventions_maintenance: [], terminaux: [] },
    });
    await signIn(page, '/espace-exploitation', 'exploitation');
    const started = Date.now();
    await openCampagnes(page, backend);
    await expect(page.locator('[data-campagne]')).toHaveCount(40);
    // Interventions dues : campagnes lancées et clôturées (40 × 40).
    await expect(page.locator('[data-kpi-global]')).toContainText(`Interventions${echeances.length}`);
    expect(Date.now() - started, 'vue d’ensemble').toBeLessThan(20_000);

    // Planning global : calendrier, liste et recherche restent rapides.
    await page.getByRole('tab', { name: 'Planning global' }).click();
    await page.getByRole('button', { name: 'Liste' }).click();
    await expect(page.locator('[data-planning-global]').first()).toBeVisible();
    const search = page.getByRole('textbox', { name: 'Recherche' });
    const typed = Date.now();
    await search.fill('Agence 7');
    await expect(page.locator('[data-planning-global]').first()).toContainText('Agence 7');
    expect(Date.now() - typed, 'recherche dans le planning global').toBeLessThan(3_000);
    expect(backend.errors).toEqual([]);
  });
});
