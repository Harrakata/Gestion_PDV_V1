import { test, expect, type Page } from '@playwright/test';
import { EXPLOITATION_ACCESS_LEVELS, EXPLOITATION_MENU_PERMISSIONS } from '../src/lib/exploitationProfiles.js';
import { sessionFor, simulateBackend, type Account, type Row } from './helpers/simulatedBackend';

// Vérification du visage au pointage, sur une base simulée, avec une caméra simulée par Chromium.
// La comparaison elle-même (modèles) est remplacée par un résultat imposé (serveur de développement
// seulement, cf. src/lib/faceEngine.js) : on vérifie ce qui en découle selon le réglage, ce qui est
// enregistré (le résultat seul) et la décision du chef d'agence.
test.use({
  permissions: ['camera'],
  launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

const pad = (value: number) => String(value).padStart(2, '0');
const now = new Date();
const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const chefAccount: Account = { id: 'auth-chef', email: 'chef@exemple.test', password: 'motdepasse-chef' };
const chef = { id: 12, matricule: 'C1', nom: 'Traoré', prenom: 'Issa', email: chefAccount.email, agenceEnCharge: 'Gombe', codePDV: '001', auth_user_id: chefAccount.id, is_current: true, statut: 'Actif' };
const guichetiere = { id: 'g1', matricule: 'G1', nom: 'Keita', prenom: 'Fanta', agenceAssigne: 'Gombe', photo_url: 'https://simulation.supabase.co/storage/v1/object/public/photos/g1.jpg', is_current: true };
const general = (mode: string) => ({ id: 1, key: 'general', value: { creneauxPointage: [{ debut: '00:00', fin: '23:59' }], sessionDureeMinutes: 60, reconnaissanceFaciale: { mode, exigence: 'normale' } } });
const featureOn = (enabled: boolean) => ({ id: 2, key: 'functionalites_espaces', value: { 'pointage-visage': enabled } });
const baseTables = (mode: string, enabled = true): Record<string, Row[]> => ({
  app_settings: [general(mode), featureOn(enabled)],
  agences: [{ id: 1, nom: 'Gombe', codePDV: '001', region: 'Nord', is_current: true }],
  planning: [{ id: 1, guichetiereId: 'g1', agenceNom: 'Gombe', date: TODAY }],
  guichetieres: [guichetiere],
  chefs_agence: [chef],
  pointages: [],
});

/** Borne de pointage ouverte par le chef d'agence (connecté à son espace sur l'appareil). */
const openPointage = async (page: Page, mode: string, face: { resultat: string | null; raison?: string }, enabled = true) => {
  const chefAuth = JSON.stringify({ isAuthenticated: true, chefInfo: { nomAgence: 'Gombe', nomChef: 'Issa Traoré', matricule: 'C1', codePDV: '001', id: 12 } });
  const chefSession = JSON.stringify(sessionFor(chefAccount));
  await page.addInitScript(([auth, session, result]) => {
    localStorage.setItem('pmuChefAuth', auth);
    localStorage.setItem('pmu-supabase-auth-chef-agence', session);
    (window as any).__gpdvFaceResult = JSON.parse(result);
  }, [chefAuth, chefSession, JSON.stringify(face)]);
  const backend = await simulateBackend(page, { accounts: [chefAccount], tables: baseTables(mode, enabled) });
  await page.goto('/pointage');
  await page.locator('#matricule').fill('G1');
  await page.getByRole('button', { name: /Vérifier Matricule/ }).click();
  return backend;
};
const step = (page: Page) => page.locator('[data-face-step]');
const verifyFace = async (page: Page) => {
  await step(page).getByRole('button', { name: /Lancer la vérification/ }).click();
  await step(page).getByRole('button', { name: /Prendre la photo et comparer/ }).click();
};
const signAndValidate = async (page: Page) => {
  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 60, { steps: 5 });
  await page.mouse.move(box.x + 200, box.y + 40, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('button', { name: /Valider la signature/ }).click();
  await page.getByRole('button', { name: /Valider le Pointage/ }).click();
};
const pointageWrite = (backend: { writes: () => { method: string; table: string; body: any }[] }) => backend.writes().find((write) => write.table === 'pointages' && write.method === 'POST')?.body;

test.describe('Vérification du visage au pointage', () => {
  test('visage reconnu : le pointage enregistre le résultat seul', async ({ page }) => {
    const backend = await openPointage(page, 'bloquer', { resultat: 'reconnu' });
    await verifyFace(page);
    await expect(step(page).locator('[data-face-result="reconnu"]')).toBeVisible();
    await step(page).getByRole('button', { name: 'Passer à la signature' }).click();
    await signAndValidate(page);
    await expect.poll(() => pointageWrite(backend)).toBeTruthy();
    const body = pointageWrite(backend);
    expect(body).toMatchObject({ guichetiereMatricule: 'G1', visage_resultat: 'reconnu', visage_statut: 'conforme' });
    // Ni photo, ni score, ni empreinte du visage.
    expect(Object.keys(body).filter((key) => /photo|image|capture|score|distance|descript/i.test(key))).toEqual([]);
    expect(backend.errors).toEqual([]);
  });

  test('réglage « bloquer » : pas de suite possible sans visage reconnu', async ({ page }) => {
    const backend = await openPointage(page, 'bloquer', { resultat: 'non_reconnu' });
    await verifyFace(page);
    await expect(step(page).locator('[data-face-result="non_reconnu"]')).toContainText('n’est pas possible');
    await expect(step(page).getByRole('button', { name: /Passer à la signature|Continuer/ })).toHaveCount(0);
    await expect(step(page).locator('[data-face-chef]')).toHaveCount(0);
    await expect(step(page).getByRole('button', { name: /Reprendre la photo/ })).toBeVisible();
    expect(pointageWrite(backend)).toBeUndefined();
  });

  test('réglage « à vérifier » : enregistré en attente du chef d’agence', async ({ page }) => {
    const backend = await openPointage(page, 'a_verifier', { resultat: 'non_reconnu' });
    await verifyFace(page);
    await step(page).getByRole('button', { name: /Continuer \(pointage à vérifier\)/ }).click();
    await signAndValidate(page);
    await expect.poll(() => pointageWrite(backend)).toBeTruthy();
    expect(pointageWrite(backend)).toMatchObject({ visage_resultat: 'non_reconnu', visage_statut: 'a_verifier' });
  });

  test('réglage « validation du chef » : mot de passe du chef connecté, sans changer de session', async ({ page }) => {
    const backend = await openPointage(page, 'validation_chef', { resultat: 'non_reconnu' });
    await verifyFace(page);
    const form = step(page).locator('[data-face-chef]');
    await form.getByLabel(/Mot de passe du chef/).fill('mauvais');
    await form.getByRole('button', { name: /Autoriser le pointage/ }).click();
    await expect(page.getByText('Mot de passe du chef d’agence incorrect.').first()).toBeVisible();
    await expect(step(page)).toBeVisible();
    await form.getByLabel(/Mot de passe du chef/).fill(chefAccount.password);
    await form.getByRole('button', { name: /Autoriser le pointage/ }).click();
    await signAndValidate(page);
    await expect.poll(() => pointageWrite(backend)).toBeTruthy();
    expect(pointageWrite(backend)).toMatchObject({ visage_resultat: 'non_reconnu', visage_statut: 'valide_chef', visage_decision_par: 'Issa Traoré · C1' });
    expect(backend.signIns).toEqual([chefAccount.email]);
    // La borne de pointage n'a pas reçu de session ; celle du chef est inchangée.
    expect(await page.evaluate(() => localStorage.getItem('pmu-supabase-auth-pointage'))).toBeNull();
  });

  test('sans photo de profil : la suite dépend directement du réglage', async ({ page }) => {
    const backend = await simulateBackend(page, { accounts: [chefAccount], tables: { ...baseTables('a_verifier'), guichetieres: [{ ...guichetiere, photo_url: null }] } });
    await page.addInitScript((auth) => localStorage.setItem('pmuChefAuth', auth), JSON.stringify({ isAuthenticated: true, chefInfo: { nomAgence: 'Gombe', nomChef: 'Issa Traoré', matricule: 'C1', id: 12 } }));
    await page.goto('/pointage');
    await page.locator('#matricule').fill('G1');
    await page.getByRole('button', { name: /Vérifier Matricule/ }).click();
    await expect(step(page).locator('[data-face-result="indisponible"]')).toContainText('photo de profil');
    await expect(step(page).getByRole('button', { name: /Lancer la vérification/ })).toHaveCount(0);
    await step(page).getByRole('button', { name: /Continuer \(pointage à vérifier\)/ }).click();
    await signAndValidate(page);
    await expect.poll(() => pointageWrite(backend)).toBeTruthy();
    expect(pointageWrite(backend)).toMatchObject({ visage_resultat: 'indisponible', visage_statut: 'a_verifier' });
  });

  test('fonctionnalité désactivée : du matricule directement à la signature, rien d’enregistré sur le visage', async ({ page }) => {
    const backend = await openPointage(page, 'bloquer', { resultat: 'non_reconnu' }, false);
    await expect(page.getByRole('button', { name: /Valider la signature/ })).toBeVisible();
    await expect(step(page)).toHaveCount(0);
    await signAndValidate(page);
    await expect.poll(() => pointageWrite(backend)).toBeTruthy();
    expect(Object.keys(pointageWrite(backend)).filter((key) => key.startsWith('visage_'))).toEqual([]);
  });
});

test.describe('Décision du chef d’agence', () => {
  test('Suivi pointage : refuser un pointage « à vérifier » l’annule', async ({ page }) => {
    const pointage = { id: 77, guichetiereMatricule: 'G1', agence: 'Gombe', date: TODAY, time: `${TODAY}T08:15:00Z`, creneauIndex: 0, visage_resultat: 'non_reconnu', visage_statut: 'a_verifier' };
    const accepted = { ...pointage, id: 78, visage_statut: 'accepte', time: `${TODAY}T07:15:00Z` };
    const backend = await simulateBackend(page, { accounts: [chefAccount], tables: { ...baseTables('a_verifier'), pointages: [pointage, accepted] } });
    await page.goto('/espace-chef-agence/suivi-pointage');
    const submit = page.locator('main form button[type="submit"], form button[type="submit"]').first();
    await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(chefAccount.email);
    await submit.click();
    await page.getByLabel(/^Mot de passe/).first().fill(chefAccount.password);
    await submit.click();
    const card = page.locator('[data-pointages-a-verifier]');
    await expect(card).toBeVisible();
    await expect(card.locator('[data-pointage-a-verifier]')).toHaveCount(1); // le pointage déjà accepté n'y est plus
    await expect(card).toContainText('Fanta Keita');
    await card.getByRole('button', { name: /Refuser/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Refuser', exact: true }).click();
    await expect.poll(() => backend.writes().find((write) => write.table === 'pointages')).toBeTruthy();
    const write = backend.writes().find((item) => item.table === 'pointages')!;
    expect(write.method).toBe('PATCH');
    expect(write.body).toMatchObject({ visage_statut: 'refuse', geo_refused: true, visage_decision_par: 'Issa Traoré · C1' });
    expect(decodeURIComponent(write.query)).toContain('id=eq.77');
    expect(decodeURIComponent(write.query)).toContain('visage_statut=eq.a_verifier');
    expect(backend.errors).toEqual([]);
  });
});

test('Paramètres → Pointage : le réglage du visage est enregistré avec les autres', async ({ page }) => {
  const write = Object.fromEntries(EXPLOITATION_MENU_PERMISSIONS.map(({ path }: any) => [path, EXPLOITATION_ACCESS_LEVELS.WRITE]));
  const account: Account = { id: 'auth-exploitation', email: 'exploitation@exemple.test', password: 'motdepasse-test' };
  const profile = { id: 'exploitation-1', nom: 'Diallo', prenom: 'Awa', email: account.email, auth_user_id: account.id, statut: 'Actif', permissions: write };
  const backend = await simulateBackend(page, { accounts: [account], tables: { ...baseTables('a_verifier'), profils_exploitation: [profile] } });
  await page.goto('/espace-exploitation/parametres');
  await page.getByRole('textbox', { name: /^(Email|Identifiant)/ }).fill(account.email);
  await page.getByLabel(/^Mot de passe/).first().fill(account.password);
  await page.locator('form button[type="submit"]').first().click();
  const main = page.locator('.app-space-main');
  await main.getByRole('button', { name: /^Pointage/ }).first().click();
  const section = main.locator('[data-settings-visage]');
  await expect(section).toBeVisible();
  await section.getByRole('combobox', { name: 'Si le visage n’est pas reconnu' }).click();
  await page.getByRole('option', { name: 'Validation immédiate par le chef d’agence' }).click();
  await section.getByRole('combobox', { name: 'Exigence de ressemblance' }).click();
  await page.getByRole('option', { name: 'Stricte' }).click();
  await main.getByRole('button', { name: 'Enregistrer les paramètres de pointage' }).click();
  await expect.poll(() => backend.writes().find((item) => item.table === 'app_settings')?.body?.value?.reconnaissanceFaciale).toEqual({ mode: 'validation_chef', exigence: 'stricte' });
  expect(backend.writes().find((item) => item.table === 'app_settings')!.body.value.creneauxPointage).toEqual([{ debut: '00:00', fin: '23:59' }]);
});

test('moteur réel : modèles servis par l’application, détection dans le navigateur', async ({ page }) => {
  test.setTimeout(90_000);
  const models: string[] = [];
  page.on('response', (response) => { if (response.url().includes('/models/face/')) models.push(`${response.status()} ${new URL(response.url()).pathname}`); });
  await page.goto('/');
  // Photo de profil sans visage : la comparaison est impossible (et rien n'est envoyé hors de l'appareil).
  const result = await page.evaluate(async () => {
    const { compareFaceToProfile } = await import('/src/lib/faceEngine.js');
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    canvas.getContext('2d')!.fillRect(0, 0, 320, 240);
    return compareFaceToProfile(canvas.toDataURL('image/png'), canvas, 'normale');
  });
  expect(result).toEqual({ resultat: 'indisponible', raison: 'photo' });
  expect(models.filter((line) => line.endsWith('.bin')).sort()).toEqual([
    '200 /models/face/face_landmark_68_tiny_model.bin',
    '200 /models/face/face_recognition_model.bin',
    '200 /models/face/tiny_face_detector_model.bin',
  ]);
});
