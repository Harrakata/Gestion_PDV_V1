// Sous-ensembles des terminaux 20XX : catalogue de types et modèles de terminaux.
// Règles pures (tests/unit/sousEnsembles.test.js) ; base : 202612101200_sous_ensembles_catalogue.sql.

/** Code technique d'un type d'après son libellé : « Carte réseau » → carte_reseau. */
export const typeCodeOf = (libelle) => String(libelle || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  .slice(0, 40);

const text = (value) => String(value ?? '').trim();
const same = (a, b) => text(a).toLowerCase() === text(b).toLowerCase();

/** Message d'erreur d'un nouveau type, ou null. */
export function typeError(libelle, types = []) {
  const code = typeCodeOf(libelle);
  if (!text(libelle)) return 'Indiquez le nom du sous-ensemble.';
  if (code.length < 2) return 'Nom trop court.';
  if (types.some((type) => type.code === code || same(type.libelle, libelle))) return 'Ce sous-ensemble existe déjà.';
  return null;
}

/** Message d'erreur d'un modèle, ou null. */
export function modeleError(draft, modeles = []) {
  if (!text(draft?.nom)) return 'Indiquez le nom du modèle.';
  if (modeles.some((modele) => modele.id !== draft.id && same(modele.nom, draft.nom))) return 'Un modèle porte déjà ce nom.';
  if (!draft.types?.length) return 'Choisissez au moins un sous-ensemble.';
  return null;
}

/** Types triés (ordre, puis libellé) ; `actifsSeulement` pour les choix proposés. */
export const sortTypes = (types = [], { actifsSeulement = false } = {}) => [...types]
  .filter((type) => !actifsSeulement || type.actif !== false)
  .sort((a, b) => (a.ordre ?? 100) - (b.ordre ?? 100) || String(a.libelle).localeCompare(String(b.libelle), 'fr'));

/** Types d'un modèle, dans l'ordre du catalogue. */
export const typesOfModele = (modele, types = []) => {
  const codes = new Set((modele?.types || []).map((entry) => (typeof entry === 'string' ? entry : entry.type_code)));
  return sortTypes(types).filter((type) => codes.has(type.code));
};

/** Ordre suivant pour un type ajouté (à la fin du catalogue). */
export const nextOrdre = (types = []) => Math.max(0, ...types.map((type) => Number(type.ordre) || 0)) + 10;

/** Un type d'origine (13 types historiques) ne se supprime pas : il se désactive. */
export const isOriginalType = (type) => Boolean(type?.colonne_legacy);

// ── Rattachement des pièces et modèles de sous-ensembles aux modèles de terminal ──
// Ordre : modèle(s) de terminal → sous-ensemble → pièce ou modèle de sous-ensemble.
// Base : 202612121200_modeles_terminal_rattachements.sql (mêmes règles, contrôlées par la base).

const codesOf = (modele) => (modele?.types || []).map((entry) => (typeof entry === 'string' ? entry : entry.type_code));

/** Sous-ensembles portés par TOUS les modèles choisis (ceux proposés pour la pièce). */
export function typesCommuns(modeleIds = [], modeles = []) {
  const chosen = modeleIds.map((id) => modeles.find((modele) => String(modele.id) === String(id))).filter(Boolean);
  if (!chosen.length) return [];
  const [first, ...rest] = chosen.map((modele) => new Set(codesOf(modele)));
  return [...first].filter((code) => rest.every((set) => set.has(code)));
}

/** Message d'erreur d'un rattachement, ou null. */
export function rattachementError({ modeleIds = [], sousEnsemble = '' } = {}, modeles = []) {
  if (!modeleIds.length) return 'Choisissez au moins un modèle de terminal.';
  if (!sousEnsemble) return 'Choisissez le sous-ensemble.';
  if (!typesCommuns(modeleIds, modeles).includes(sousEnsemble)) return 'Ce sous-ensemble n’est pas porté par tous les modèles choisis.';
  return null;
}

/** Type de terminal déduit des modèles : un seul type → ce type ; plusieurs → « tous ». */
export function typeTerminalOf(modeleIds = [], modeles = []) {
  const types = new Set(modeleIds.map((id) => modeles.find((modele) => String(modele.id) === String(id))?.type_terminal).filter(Boolean));
  return types.size === 1 ? [...types][0] : 'tous';
}

/** Modèles d'une pièce importée avec un type de terminal (« tous » : tous) qui portent son sous-ensemble. */
export const modelesPourType = (typeTerminal, sousEnsemble, modeles = []) => modeles
  .filter((modele) => (!typeTerminal || typeTerminal === 'tous' || modele.type_terminal === typeTerminal) && codesOf(modele).includes(sousEnsemble))
  .map((modele) => modele.id);

/** Types de terminal proposés : ceux des modèles de terminal configurés (+ la valeur en cours), 2020 et 2031 tant qu'aucun modèle n'existe. */
export function typesTerminalConfigures(modeles = [], ...courants) {
  const types = new Set(modeles.map((modele) => String(modele?.type_terminal || '').trim()).filter(Boolean));
  if (!types.size) ['2020', '2031'].forEach((type) => types.add(type));
  courants.filter((type) => type && type !== 'tous').forEach((type) => types.add(String(type)));
  return [...types].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
