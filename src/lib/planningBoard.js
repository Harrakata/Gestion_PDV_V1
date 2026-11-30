// Tableau de planning (calendrier, carte, liste) : règles pures partagées par la Planification
// MOBI et le planning des campagnes. Chaque intervention affichée est un « élément » :
// { key, date (AAAA-MM-JJ), creneau, cible?, titre, region, agenceNom, technicienId, technicienNom, etat, recherche?,
//   zoneNom?, campagneNom?, pointVente? }

export const EMPTY_BOARD_FILTERS = { cible: [], terminal: [], zone: [], campagne: [], region: [], agence: [], pointVente: [], technicien: [], creneau: [], etat: [] };

/** Choix du champ « Terminaux » fusionné : '20xx', 'mobi' (tous), ou un point de vente MOBI. */
export const terminalValueOfPoint = (code) => `pv:${code}`;

/** L'élément correspond-il à l'un des choix du champ « Terminaux » fusionné ? */
const matchesTerminal = (choices, item) => !choices?.length
  || choices.includes(item.cible)
  || (item.pointVente && choices.includes(terminalValueOfPoint(text(item.pointVente))));

const text = (value) => String(value ?? '').trim();
const norm = (value) => text(value).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Filtres multi-choix (vides = tout) et recherche libre. */
export function filterBoardItems(items = [], filters = {}, search = '') {
  const has = (list, value) => !list?.length || list.includes(value);
  const query = norm(search);
  return (items || []).filter((item) => has(filters.cible, item.cible)
    && matchesTerminal(filters.terminal, item)
    && has(filters.zone, text(item.zoneNom))
    && has(filters.campagne, text(item.campagneNom))
    && has(filters.pointVente, text(item.pointVente))
    && has(filters.region, text(item.region))
    && has(filters.agence, text(item.agenceNom))
    && has(filters.technicien, String(item.technicienId))
    && has(filters.creneau, item.creneau)
    && has(filters.etat, item.etat)
    && (!query || [item.titre, item.agenceNom, item.technicienNom, item.region, item.zoneNom, item.campagneNom, item.recherche].some((value) => norm(value).includes(query))));
}

/** Éléments par jour, matin avant après-midi, puis par titre. */
export function groupBoardItemsByDay(items = []) {
  const byDay = {};
  for (const item of items || []) (byDay[item.date] = byDay[item.date] || []).push(item);
  Object.values(byDay).forEach((list) => list.sort((a, b) => (a.creneau === b.creneau ? 0 : a.creneau === 'matin' ? -1 : 1)
    || text(a.titre).localeCompare(text(b.titre), 'fr', { numeric: true })));
  return byDay;
}

/** Valeurs distinctes triées (options des filtres). */
export const distinctValues = (values) => [...new Set((values || []).map(text).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));

/** Campagnes présentes dans des éléments de planning (avec leur série), triées par nom. */
export const campagnesOfItems = (items = []) => {
  const byNom = new Map();
  items.forEach((item) => {
    if (!item.campagneNom || !item.serie) return;
    const entry = byNom.get(item.campagneNom) || { nom: item.campagneNom, bar: item.serie.bar, count: 0 };
    entry.count += 1;
    byNom.set(item.campagneNom, entry);
  });
  return [...byNom.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
};

/** Couleurs de série (jetons du thème) ; au-delà de 8 campagnes, elles se répètent. */
export const SERIE_CLASSES = ['bg-serie-1', 'bg-serie-2', 'bg-serie-3', 'bg-serie-4', 'bg-serie-5', 'bg-serie-6', 'bg-serie-7', 'bg-serie-8'];

/**
 * Couleur de chaque campagne, la même sur tous les écrans : ordre de toutes les campagnes par date
 * de début puis identifiant (pas l'ordre d'affichage de l'écran).
 * @returns Map<id (texte), classe>
 */
export function campagneSeries(campagnes = []) {
  const sorted = [...(campagnes || [])].sort((a, b) => String(a.date_debut || '').localeCompare(String(b.date_debut || ''))
    || String(a.id).localeCompare(String(b.id)));
  return new Map(sorted.map((campagne, index) => [String(campagne.id), SERIE_CLASSES[index % SERIE_CLASSES.length]]));
}

