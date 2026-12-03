// Super utilisateurs (Fonctionnalités → Super utilisateurs) : profils Exploitation à accès total,
// invisibles des utilisateurs du client, qui fixent le plafond des droits que le client peut
// accorder (app_settings/droits_accordables). Règles pures ; la base applique les mêmes
// (supabase/migrations/202612091200_super_utilisateurs.sql).

export const PLAFOND_SETTING_KEY = 'droits_accordables';
export const LEVELS = ['none', 'read', 'write'];
const RANK = { none: 0, read: 1, write: 2 };

/** Plafond enregistré : { clé de droit : 'none' | 'read' } (une clé absente n'est pas limitée). */
export function normalizePlafond(value) {
  const plafond = value?.plafond && typeof value.plafond === 'object' ? value.plafond : {};
  return Object.fromEntries(Object.entries(plafond).filter(([, level]) => level === 'none' || level === 'read'));
}

/** Clés d'un droit et de ses parents : « a.b.c » → a, a.b, a.b.c. */
const lineage = (key) => String(key).split('.').map((_, index, parts) => parts.slice(0, index + 1).join('.'));

/** Niveau maximal accordable pour une clé : le plus restrictif entre elle et ses parents. */
export function maxLevelOf(key, plafond = {}) {
  return lineage(key).reduce((max, part) => (plafond[part] && RANK[plafond[part]] < RANK[max] ? plafond[part] : max), 'write');
}

export const isAllowedLevel = (level, key, plafond) => RANK[level] <= RANK[maxLevelOf(key, plafond)];

/** Droits ramenés au plafond (chaque clé au plus à son niveau maximal). */
export function clampToPlafond(permissions = {}, plafond = {}) {
  if (!Object.keys(plafond).length) return permissions;
  return Object.fromEntries(Object.entries(permissions).map(([key, level]) => {
    const max = maxLevelOf(key, plafond);
    return [key, RANK[level] > RANK[max] ? max : level];
  }));
}

/** Première clé dont le droit dépasse le plafond, ou null. */
export function keyAbovePlafond(permissions = {}, plafond = {}) {
  return Object.entries(permissions).find(([key, level]) => RANK[level] > RANK[maxLevelOf(key, plafond)])?.[0] || null;
}

/** Plafond à enregistrer : seulement les clés limitées (« write » = pas de limite). */
export const plafondValue = (plafond) => ({
  plafond: Object.fromEntries(Object.entries(plafond).filter(([, level]) => level === 'none' || level === 'read')),
});

export const isSuperUserProfile = (profile) => profile?.super_utilisateur === true;
