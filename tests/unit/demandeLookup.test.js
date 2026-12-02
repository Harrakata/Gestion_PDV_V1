import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./_aliasLoader.mjs', import.meta.url);
const { canLookupDemande, findDemandeByIdentifiers } = await import('../../src/features/paiementGain/demandeLookupModel.js');

const demandes = [
  { id: 1, codeDemande: 'PGG-20260623-145412-OEL1', numeroTicketGagnant: 'T-123 456' },
  { id: 2, codeDemande: 'PGG-20260423-191538-BTU2', numeroTicketGagnant: '987654' },
  { id: 3, codeDemande: 'PGG-20260101-000000-NOTK', numeroTicketGagnant: null },
];

test('code et ticket justes : la demande est trouvée (casse et espaces ignorés)', () => {
  assert.equal(findDemandeByIdentifiers(demandes, { code: ' pgg-20260623-145412-oel1 ', ticket: 't-123456' })?.id, 1);
  assert.equal(findDemandeByIdentifiers(demandes, { code: 'PGG-20260423-191538-BTU2', ticket: '987 654' })?.id, 2);
});

test('un seul identifiant juste ne suffit pas', () => {
  assert.equal(findDemandeByIdentifiers(demandes, { code: 'PGG-20260623-145412-OEL1', ticket: '987654' }), null);
  assert.equal(findDemandeByIdentifiers(demandes, { code: 'PGG-20260423-191538-BTU2', ticket: 'T-123456' }), null);
  assert.equal(findDemandeByIdentifiers(demandes, { code: 'PGG-20260623', ticket: 'T-123456' }), null);
});

test('identifiant manquant : aucune recherche, même pour une demande sans ticket', () => {
  assert.equal(canLookupDemande({ code: 'PGG-1', ticket: '  ' }), false);
  assert.equal(canLookupDemande({ code: 'PGG-1', ticket: '1' }), true);
  assert.equal(findDemandeByIdentifiers(demandes, { code: 'PGG-20260101-000000-NOTK', ticket: '' }), null);
  assert.equal(findDemandeByIdentifiers(demandes, { code: '', ticket: '' }), null);
  assert.equal(findDemandeByIdentifiers(null, { code: 'A', ticket: 'B' }), null);
});
