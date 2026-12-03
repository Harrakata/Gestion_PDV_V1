// Présentation de l'onglet « Fonctionnalités » (Profil et Fonctionnalité) : regroupement par domaine,
// recherche et filtre d'état. Règles pures, sans effet sur les droits : l'état reste celui de
// `functionalites_espaces`.

export const FUNCTIONALITY_GROUPS = [
  { key: 'terrain', label: 'Activité des agences', keys: ['pointage', 'paiement-gros-gain', 'cloture-caisse', 'demandes-absence', 'tickets-incidents'] },
  { key: 'terminaux', label: 'Terminaux & maintenance', keys: ['maintenance-terminaux', 'point-de-vente-mobi', 'zones-techniciens', 'campagnes', 'validation-intervention-20xx', 'validation-intervention-mobi'] },
  { key: 'controle', label: 'Sécurité & présence', keys: ['connexion-biometrique', 'pointage-visage', 'geolocation_verification'] },
  { key: 'pilotage', label: 'Pilotage & données', keys: ['ccope', 'powerbi', 'planning_general', 'audit', 'notifications'] },
  { key: 'plateforme', label: 'Plateforme', keys: ['offline_mode', 'assistant_ai_connection'] },
];
const OTHER_GROUP = { key: 'autres', label: 'Autres fonctionnalités' };

export const isFunctionalityOn = (values, key) => values?.[key] !== false;

const fold = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Fonctionnalités principales regroupées, chacune avec ses sous-fonctionnalités.
 * - `query` : cherche dans le libellé et la description du parent ou d'une sous-fonctionnalité
 *   (`translate` permet de chercher aussi dans la langue affichée).
 * - `status` : 'all' | 'on' | 'off' (état effectif du parent).
 */
export const groupFunctionalities = (catalog, values, { query = '', status = 'all', translate = (s) => s } = {}) => {
  const all = (catalog || []).filter((f) => f.type === 'fonctionnalite');
  const parents = all.filter((f) => !f.parentKey);
  const childrenOf = (key) => all.filter((f) => f.parentKey === key);
  const needle = fold(query.trim());
  const matches = (f) => !needle || [f.label, f.description, translate(f.label), translate(f.description)].some((text) => fold(text).includes(needle));

  const items = parents
    .map((feature) => {
      const on = isFunctionalityOn(values, feature.key);
      const children = childrenOf(feature.key).map((child) => ({
        ...child,
        on: isFunctionalityOn(values, child.key),
        effectiveOn: on && isFunctionalityOn(values, child.key),
      }));
      return { ...feature, on, children };
    })
    .filter((f) => status === 'all' || (status === 'on' ? f.on : !f.on))
    .filter((f) => matches(f) || f.children.some(matches));

  const known = new Set(FUNCTIONALITY_GROUPS.flatMap((g) => g.keys));
  return [...FUNCTIONALITY_GROUPS, OTHER_GROUP]
    .map((group) => {
      const inGroup = group.keys
        ? group.keys.map((key) => items.find((f) => f.key === key)).filter(Boolean)
        : items.filter((f) => !known.has(f.key));
      return { key: group.key, label: group.label, items: inGroup, active: inGroup.filter((f) => f.on).length };
    })
    .filter((group) => group.items.length > 0);
};

export const functionalityCounts = (catalog, values) => {
  const parents = (catalog || []).filter((f) => f.type === 'fonctionnalite' && !f.parentKey);
  return { total: parents.length, active: parents.filter((f) => isFunctionalityOn(values, f.key)).length };
};
