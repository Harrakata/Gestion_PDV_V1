import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEGACY_REPORT_ID, POWERBI_TAB_KEY, createPowerBiReport, extractIframeSrc, isPowerBiUrl, normalizePowerBiReports, powerBiReportsError,
  reportPermissionKey, reportPermissions, serializePowerBiReports, visiblePowerBiReports, withReportTabItems,
} from '../../src/features/powerbi/powerBiReportsModel.js';
import { normalizeAppSpaceProfilePermissions } from '../../src/lib/exploitationProfiles.js';

const report = (id, nom, extra = {}) => ({ id, nom, iframeUrl: `https://app.powerbi.com/reportEmbed?reportId=${id}`, webUrl: '', showWebButton: true, bloquerSorties: true, directeurs: { regional: false, general: false }, ...extra });

test('ancien format (un seul lien) : un rapport « Rapport BI » qui garde l’accès d’avant', () => {
  assert.deepEqual(normalizePowerBiReports(null), []);
  assert.deepEqual(normalizePowerBiReports({ iframeUrl: '' }), []);
  const [legacy] = normalizePowerBiReports({ url: '<iframe title="x" src="https://app.powerbi.com/reportEmbed?a=1" frameborder="0"></iframe>', showWebButton: false });
  assert.equal(legacy.id, LEGACY_REPORT_ID);
  assert.equal(legacy.iframeUrl, 'https://app.powerbi.com/reportEmbed?a=1');
  assert.equal(legacy.showWebButton, false);
  assert.deepEqual(legacy.directeurs, { regional: true, general: true }, 'les directeurs le voyaient déjà');
});

test('enregistrement : liste + premier rapport au format d’avant ; relu à l’identique', () => {
  const reports = [report('a', 'Finance', { webUrl: 'https://app.powerbi.com/view?r=1' }), report('b', 'Commercial')];
  const value = serializePowerBiReports(reports);
  assert.equal(value.iframeUrl, reports[0].iframeUrl);
  assert.equal(value.webUrl, 'https://app.powerbi.com/view?r=1');
  assert.deepEqual(normalizePowerBiReports(value), reports);
});

test('liens et validation', () => {
  assert.equal(extractIframeSrc('  https://app.powerbi.com/x  '), 'https://app.powerbi.com/x');
  assert.equal(isPowerBiUrl(''), true);
  assert.equal(isPowerBiUrl('https://app.powerbi.com/view?r=1'), true);
  assert.equal(isPowerBiUrl('https://exemple.com/powerbi.com'), false);
  assert.equal(isPowerBiUrl('http://app.powerbi.com/x'), false, 'https seulement');
  assert.equal(powerBiReportsError([report('a', 'Finance'), report('b', 'Commercial')]), null);
  assert.match(powerBiReportsError([report('a', '  ')]), /nom/);
  assert.match(powerBiReportsError([report('a', 'Finance'), report('b', 'finance')]), /Deux rapports/);
  assert.match(powerBiReportsError([report('a', 'Finance', { iframeUrl: '', webUrl: '' })]), /aucun lien/);
  assert.match(powerBiReportsError([report('a', 'Finance', { webUrl: 'https://exemple.com' })]), /Power BI/);
  const created = createPowerBiReport('Nouveau');
  assert.ok(created.id && created.nom === 'Nouveau' && created.showWebButton && !created.directeurs.regional);
});

test('éditeur de profil : une ligne par rapport sous « Rapport Power BI »', () => {
  const items = [
    { key: 'chiffres-daffaires', label: 'États comptables', depth: 0 },
    { key: POWERBI_TAB_KEY, label: 'Rapport Power BI', depth: 1 },
    { key: 'rapports', label: 'Rapports', depth: 0 },
  ];
  const rows = withReportTabItems(items, [report('a', 'Finance'), report('b', '')]);
  assert.deepEqual(rows.map((row) => row.key), ['chiffres-daffaires', POWERBI_TAB_KEY, reportPermissionKey('a'), reportPermissionKey('b'), 'rapports']);
  assert.equal(rows[2].depth, 2);
  assert.equal(rows[3].label, 'Rapport sans nom');
  assert.equal(withReportTabItems(items, []), items);
  assert.deepEqual(reportPermissions([report('a', 'A')], 'write'), { [reportPermissionKey('a')]: 'write' });
});

test('droits : les clés des rapports sont gardées à l’enregistrement du profil', () => {
  const normalized = normalizeAppSpaceProfilePermissions('espace-exploitation', { [reportPermissionKey('a')]: 'read', 'inconnu.x': 'write' }, 'none');
  assert.equal(normalized[reportPermissionKey('a')], 'read');
  assert.equal(normalized['inconnu.x'], undefined, 'les autres clés inconnues restent écartées');
  const other = normalizeAppSpaceProfilePermissions('espace-technicien', { [reportPermissionKey('a')]: 'read' }, 'none');
  assert.equal(other[reportPermissionKey('a')], undefined);
});

test('visibilité : profil Exploitation, directeurs, premier administrateur', () => {
  const reports = [
    report(LEGACY_REPORT_ID, 'Rapport BI', { directeurs: { regional: true, general: true } }),
    report('fin', 'Finance', { directeurs: { regional: true, general: false } }),
    report('com', 'Commercial', { directeurs: { regional: false, general: true } }),
  ];
  const names = (list) => list.map((item) => item.nom);
  // Rapport non attribué = invisible ; l'ancien rapport suit l'onglet Rapport Power BI.
  assert.deepEqual(names(visiblePowerBiReports({ reports, tabPermissions: { [POWERBI_TAB_KEY]: 'read', [reportPermissionKey('fin')]: 'write' } })), ['Rapport BI', 'Finance']);
  assert.deepEqual(names(visiblePowerBiReports({ reports, tabPermissions: { [POWERBI_TAB_KEY]: 'read', [reportPermissionKey(LEGACY_REPORT_ID)]: 'none' } })), []);
  assert.deepEqual(names(visiblePowerBiReports({ reports, tabPermissions: { [reportPermissionKey('com')]: 'read' } })), ['Rapport BI', 'Commercial']);
  assert.deepEqual(names(visiblePowerBiReports({ reports, tabPermissions: null })), ['Rapport BI', 'Finance', 'Commercial']);
  assert.deepEqual(names(visiblePowerBiReports({ reports, audience: 'directeur-regional' })), ['Rapport BI', 'Finance']);
  assert.deepEqual(names(visiblePowerBiReports({ reports, audience: 'directeur-general' })), ['Rapport BI', 'Commercial']);
});

test('attribuer un rapport ouvre l’onglet en lecture s’il était fermé', async () => {
  const { withReportParentsAccess } = await import('../../src/features/powerbi/powerBiReportsModel.js');
  const next = withReportParentsAccess({ 'chiffres-daffaires': 'none', [POWERBI_TAB_KEY]: 'none', [reportPermissionKey('a')]: 'read' });
  assert.equal(next['chiffres-daffaires'], 'read');
  assert.equal(next[POWERBI_TAB_KEY], 'read');
  const kept = withReportParentsAccess({ 'chiffres-daffaires': 'write', [POWERBI_TAB_KEY]: 'write', [reportPermissionKey('a')]: 'read' });
  assert.equal(kept[POWERBI_TAB_KEY], 'write', 'un accès plus large est gardé');
  const none = { [POWERBI_TAB_KEY]: 'none', [reportPermissionKey('a')]: 'none' };
  assert.equal(withReportParentsAccess(none), none);
});

test('garder le rapport dans l’application (par défaut) : aucun bouton de sortie', async () => {
  const { canOpenOutside, createPowerBiReport: create } = await import('../../src/features/powerbi/powerBiReportsModel.js');
  assert.equal(create('X').bloquerSorties, true);
  assert.equal(normalizePowerBiReports({ reports: [{ id: 'a', nom: 'A' }] })[0].bloquerSorties, true, 'ancien réglage : bloqué par défaut');
  assert.equal(normalizePowerBiReports({ iframeUrl: 'https://app.powerbi.com/x' })[0].bloquerSorties, true);
  const web = 'https://app.powerbi.com/view?r=1';
  assert.equal(canOpenOutside({ webUrl: web, showWebButton: true, bloquerSorties: true }), false);
  assert.equal(canOpenOutside({ webUrl: web, showWebButton: true, bloquerSorties: false }), true);
  assert.equal(canOpenOutside({ webUrl: web, showWebButton: false, bloquerSorties: false }), false);
  assert.equal(canOpenOutside({ webUrl: '', showWebButton: true, bloquerSorties: false }), false);
  assert.equal(canOpenOutside(null), false);
});
