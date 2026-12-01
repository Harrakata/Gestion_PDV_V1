// Rapports Power BI (onglet États comptables → Rapport Power BI) : règles pures.
// Plusieurs rapports nommés, chacun attribué comme un sous-onglet dans Profil et Fonctionnalité
// (profils Exploitation), et par deux cases aux directeurs régionaux / au directeur général.
import { EXPLOITATION_ACCESS_LEVELS, POWERBI_REPORT_PERMISSION_PREFIX } from '../../lib/exploitationProfiles.js';

export const POWERBI_SETTING_KEY = 'powerbi_ccope_url';
export const POWERBI_TAB_KEY = 'chiffres-daffaires.rapport-bi';
/** Rapport unique des versions précédentes : garde l'accès de l'onglet « Rapport Power BI ». */
export const LEGACY_REPORT_ID = 'principal';

export const reportPermissionKey = (reportId) => `${POWERBI_REPORT_PERMISSION_PREFIX}${reportId}`;

/** Accepte l'URL seule ou le code <iframe …> complet copié depuis Power BI. */
export function extractIframeSrc(input) {
  const text = String(input || '').trim();
  if (text.startsWith('<')) return (text.match(/src=["']([^"']+)["']/) || [])[1] || text;
  return text;
}

/** Lien Power BI attendu (vide accepté : rapport en préparation). */
export const isPowerBiUrl = (url) => !url || /^https:\/\/([\w-]+\.)*powerbi\.com\//i.test(String(url).trim());

const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  : `rapport-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

export const createPowerBiReport = (nom = '') => ({
  id: newId(),
  nom,
  iframeUrl: '',
  webUrl: '',
  showWebButton: true,
  bloquerSorties: true,
  directeurs: { regional: false, general: false },
});

const normalizeReport = (report, index) => ({
  id: String(report?.id || `rapport-${index + 1}`),
  nom: String(report?.nom || '').trim(),
  iframeUrl: extractIframeSrc(report?.iframeUrl || report?.url || ''),
  webUrl: String(report?.webUrl || '').trim(),
  showWebButton: report?.showWebButton !== false,
  // Garder le rapport dans l'application : sorties de la barre Power BI couvertes (par défaut).
  bloquerSorties: report?.bloquerSorties !== false,
  directeurs: { regional: report?.directeurs?.regional === true, general: report?.directeurs?.general === true },
});

/**
 * Rapports enregistrés (app_settings/powerbi_ccope_url). Ancien format (un seul lien) : un rapport
 * « Rapport BI » qui garde l'accès d'avant (onglet Rapport Power BI, directeurs compris).
 */
export function normalizePowerBiReports(value) {
  if (Array.isArray(value?.reports)) return value.reports.map(normalizeReport);
  const iframeUrl = extractIframeSrc(value?.iframeUrl || value?.url || '');
  const webUrl = String(value?.webUrl || '').trim();
  if (!iframeUrl && !webUrl) return [];
  return [{
    id: LEGACY_REPORT_ID,
    nom: 'Rapport BI',
    iframeUrl,
    webUrl,
    showWebButton: value?.showWebButton !== false,
    bloquerSorties: true,
    directeurs: { regional: true, general: true },
  }];
}

/** Le bouton « Ouvrir dans le navigateur » de l'application : jamais si le rapport reste dans l'application. */
export const canOpenOutside = (report) => Boolean(report?.webUrl) && report.showWebButton && !report.bloquerSorties;

/** Valeur enregistrée ; le premier rapport reste aussi au format d'avant (versions déjà installées). */
export function serializePowerBiReports(reports) {
  const clean = reports.map(normalizeReport);
  const first = clean[0];
  return {
    reports: clean,
    iframeUrl: first?.iframeUrl || '',
    webUrl: first?.webUrl || '',
    showWebButton: first?.showWebButton !== false,
  };
}

/** Première erreur à corriger avant l'enregistrement, ou null. */
export function powerBiReportsError(reports) {
  const names = new Set();
  for (const report of reports) {
    const nom = String(report.nom || '').trim();
    if (!nom) return 'Chaque rapport doit avoir un nom.';
    if (names.has(nom.toLowerCase())) return `Deux rapports portent le nom « ${nom} ».`;
    names.add(nom.toLowerCase());
    if (!report.iframeUrl && !report.webUrl) return `Le rapport « ${nom} » n'a aucun lien.`;
    if (!isPowerBiUrl(report.iframeUrl) || !isPowerBiUrl(report.webUrl)) return `Le rapport « ${nom} » a un lien qui n'est pas un lien Power BI (https://…powerbi.com/…).`;
  }
  return null;
}

/** Lignes de droits à insérer sous « Rapport Power BI » dans l'éditeur de profil. */
export function withReportTabItems(items, reports) {
  const index = items.findIndex((item) => item.key === POWERBI_TAB_KEY);
  if (index === -1 || !reports.length) return items;
  const depth = (items[index].depth || 0) + 1;
  const rows = reports.map((report) => ({ key: reportPermissionKey(report.id), label: report.nom || 'Rapport sans nom', depth, report: true }));
  return [...items.slice(0, index + 1), ...rows, ...items.slice(index + 1)];
}

/**
 * Un rapport attribué n'est visible que si l'onglet l'est : États comptables et Rapport Power BI
 * passent en lecture s'ils étaient sans accès.
 */
export function withReportParentsAccess(permissions) {
  const granted = Object.entries(permissions || {})
    .some(([key, level]) => key.startsWith(POWERBI_REPORT_PERMISSION_PREFIX) && level && level !== EXPLOITATION_ACCESS_LEVELS.NONE);
  if (!granted) return permissions;
  const next = { ...permissions };
  for (const key of ['chiffres-daffaires', POWERBI_TAB_KEY]) {
    if (!next[key] || next[key] === EXPLOITATION_ACCESS_LEVELS.NONE) next[key] = EXPLOITATION_ACCESS_LEVELS.READ;
  }
  return next;
}

/** Même niveau pour tous les rapports (actions « tout en écriture », « retirer tous les accès »). */
export const reportPermissions = (reports, level) => Object.fromEntries(reports.map((report) => [reportPermissionKey(report.id), level]));

/**
 * Rapports visibles par la personne connectée.
 * @param audience 'exploitation' | 'directeur-regional' | 'directeur-general'
 * @param tabPermissions droits du profil Exploitation (null : accès complet, ex. premier administrateur)
 */
export function visiblePowerBiReports({ reports, audience = 'exploitation', tabPermissions = null }) {
  if (audience === 'directeur-regional') return reports.filter((report) => report.directeurs.regional);
  if (audience === 'directeur-general') return reports.filter((report) => report.directeurs.general);
  if (!tabPermissions) return reports;
  return reports.filter((report) => {
    let level = tabPermissions[reportPermissionKey(report.id)];
    // Ancien rapport unique, jamais réglé : même accès que l'onglet Rapport Power BI.
    if (level === undefined && report.id === LEGACY_REPORT_ID) level = tabPermissions[POWERBI_TAB_KEY] ?? EXPLOITATION_ACCESS_LEVELS.READ;
    return Boolean(level) && level !== EXPLOITATION_ACCESS_LEVELS.NONE;
  });
}
