import { test, expect, type Page } from '@playwright/test';
import { simulateBackend, type Row } from './helpers/simulatedBackend';
// Statuts tels qu'enregistrés en base (cf. DEMANDE_STATUSES, src/lib/paiementGainUtils.js).
const DEMANDE_STATUSES = { PENDING_REGIONAL: 'En attente directeur régional', AUTHORIZED_FOR_PAYMENT: 'Autorisée pour paiement', PAID: 'Payée' };

// Paiement Gros Gain (procédure de l'agence) : aucune liste de demandes ; une demande ne s'affiche
// qu'après saisie de son code ET du numéro du ticket gagnant. L'espace Chef d'agence garde ses listes.
const gombe = { agencePaiementNom: 'Gombe', agencePaiementCodePDV: '001', agenceOrigineNom: 'Gombe' };
const demandes: Row[] = [
  { id: 'd1', codeDemande: 'PGG-A-0001', numeroTicketGagnant: 'T-111', chefAgenceId: 'chef-1', chefAgenceMatricule: 'M-chef', prenomGagnant: 'Awa', nomGagnant: 'Un', montantGain: 1500000, statutGlobal: DEMANDE_STATUSES.PENDING_REGIONAL, agenceOrigineNom: 'Gombe', updated_at: '2026-11-20T10:00:00Z' },
  { id: 'd2', codeDemande: 'PGG-B-0002', numeroTicketGagnant: 'T-222', prenomGagnant: 'Binta', nomGagnant: 'Deux', montantGain: 2500000, statutGlobal: DEMANDE_STATUSES.AUTHORIZED_FOR_PAYMENT, modePaiement: 'Espèces', lieuPaiement: 'Agence', ...gombe, updated_at: '2026-11-21T10:00:00Z' },
  { id: 'd3', codeDemande: 'PGG-C-0003', numeroTicketGagnant: 'T-333', prenomGagnant: 'Coumba', nomGagnant: 'Trois', montantGain: 3500000, statutGlobal: DEMANDE_STATUSES.PAID, datePaiementFinal: '2026-11-22T10:00:00Z', ...gombe, updated_at: '2026-11-22T10:00:00Z' },
];
const CODES = /PGG-[ABC]-000[123]/;

const signInChef = async (page: Page) => {
  const backend = await simulateBackend(page, {
    accounts: [{ id: 'auth-chef', email: 'chef@exemple.test', password: 'motdepasse-test' }],
    tables: {
      agences: [{ id: 'a1', nom: 'Gombe', region: 'Nord', secteur: 'Secteur 1', codePDV: '001', is_current: true, statut: 'Actif' }],
      regions: [{ id: 'r1', nom: 'Nord' }],
      chefs_agence: [{ id: 'chef-1', nom: 'Diallo', prenom: 'Awa', email: 'chef@exemple.test', matricule: 'M-chef', auth_user_id: 'auth-chef', is_current: true, statut: 'Actif', agenceEnCharge: 'Gombe', codePDV: '001' }],
      demandes_paiement_gain: demandes,
    },
  });
  await page.goto('/espace-chef-agence');
  await page.getByRole('textbox', { name: /^Identifiant/ }).fill('M-chef');
  await page.locator('form button[type="submit"]').first().click();
  await page.getByLabel(/^Mot de passe/).first().fill('motdepasse-test');
  await page.locator('form button[type="submit"]').first().click();
  await expect(page.getByRole('navigation', { name: /^Menu · / })).toBeVisible();
  // Connexion enregistrée sur l'appareil avant d'ouvrir Paiement Gros Gain (sinon la page demande de se connecter).
  await page.waitForFunction(() => Boolean(localStorage.getItem('pmuChefAuth')));
  await backend.settle();
  return backend;
};

const lookup = async (page: Page, formTestId: string, code: string, ticket: string) => {
  const form = page.getByTestId(formTestId);
  await form.getByPlaceholder(/^Code de la demande/).fill(code);
  await form.getByPlaceholder(/^N° du ticket gagnant/).fill(ticket);
  await form.getByRole('button', { name: 'Afficher la demande' }).click();
};

test('onglet Demande : aucune demande affichée sans code et n° de ticket justes', async ({ page }) => {
  const backend = await signInChef(page);
  await page.goto('/paiement-gros-gain');
  await backend.settle();
  await page.getByRole('tab', { name: 'Demande de Paiement de Gain' }).click();
  const form = page.getByTestId('suivi-demande-recherche');
  await expect(form).toBeVisible();
  await expect(page.locator('main')).not.toContainText(CODES);

  await lookup(page, 'suivi-demande-recherche', 'PGG-A-0001', 'T-999');
  await expect(form.getByRole('alert')).toContainText('Aucune demande ne correspond');
  await expect(page.locator('main')).not.toContainText('Suivi de la demande');

  await lookup(page, 'suivi-demande-recherche', ' pgg-a-0001 ', 't-111');
  await expect(page.getByText('Suivi de la demande PGG-A-0001')).toBeVisible();
  await page.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.locator('main')).not.toContainText(CODES);
  expect(backend.errors).toEqual([]);
});

test('onglet Autorisation : autorisation à payer et paiement finalisé retrouvés par identifiants', async ({ page }) => {
  const backend = await signInChef(page);
  await page.goto('/paiement-gros-gain');
  await backend.settle();
  await page.getByRole('tab', { name: 'Autorisation de Paiement de Gain' }).click();
  await expect(page.getByTestId('autorisation-recherche')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(CODES);
  await expect(page.getByText('Historique des paiements finalisés')).toHaveCount(0);

  await lookup(page, 'autorisation-recherche', 'PGG-B-0002', 'T-222');
  await expect(page.getByText('Finaliser le paiement PGG-B-0002')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmer le paiement final' })).toBeVisible();

  await lookup(page, 'autorisation-recherche', 'PGG-C-0003', 'T-333');
  await expect(page.getByTestId('paiement-finalise')).toContainText('Paiement finalisé PGG-C-0003');
  await expect(page.getByRole('button', { name: 'Confirmer le paiement final' })).toHaveCount(0);

  // Une demande d'une autre étape n'est pas retrouvable ici.
  await page.getByRole('button', { name: 'Fermer' }).click();
  await lookup(page, 'autorisation-recherche', 'PGG-A-0001', 'T-111');
  await expect(page.getByTestId('autorisation-recherche').getByRole('alert')).toBeVisible();
  expect(backend.writes()).toEqual([]);
});

test('espace Chef d’agence : les listes restent affichées', async ({ page }) => {
  const backend = await signInChef(page);
  await page.goto('/espace-chef-agence/paiement-gros-gain');
  await backend.settle();
  await expect(page.locator('main')).toContainText('PGG-B-0002');
  await expect(page.getByTestId('suivi-demande-recherche')).toHaveCount(0);
});
