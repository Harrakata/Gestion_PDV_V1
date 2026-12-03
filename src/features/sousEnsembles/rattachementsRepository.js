// Seul accès aux rattachements des pièces et des modèles de sous-ensembles aux modèles de terminal
// (client Supabase fourni par l'appelant). Base : 202612121200_modeles_terminal_rattachements.sql,
// qui contrôle aussi la cohérence (le modèle porte le sous-ensemble).
import { isSousEnsemblesNotInstalledError } from './sousEnsemblesRepository.js';
import { modelesPourType } from './sousEnsemblesModel.js';

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

export const RATTACHEMENTS = {
  pieces: { table: 'pieces_sous_ensembles', link: 'terminal_modele_pieces', column: 'piece_id' },
  modelesSe: { table: 'modeles_sous_ensembles', link: 'terminal_modele_modeles_se', column: 'modele_se_id' },
};

/** Liens → { idÉlément: [idModèle, …] }. */
const groupLinks = (rows = [], column) => rows.reduce((map, row) => {
  const key = String(row[column]);
  (map[key] ||= []).push(row.modele_id);
  return map;
}, {});

export function createRattachementsRepository(client) {
  const linksOf = async (kind, ids) => {
    const { link, column } = RATTACHEMENTS[kind];
    const rows = [];
    for (let index = 0; index < ids.length; index += 100) {
      rows.push(...(check(await client.from(link).select(`modele_id, ${column}`).in(column, ids.slice(index, index + 100))) || []));
    }
    return groupLinks(rows, column);
  };

  return {
    /**
     * Modèles de terminal (avec leurs sous-ensembles), catalogue des sous-ensembles et rattachements.
     * @returns null tant que la migration 202612121200 n'est pas appliquée (écran inchangé).
     */
    async load() {
      try {
        const [modeles, liens, types, pieces, modelesSe] = await Promise.all([
          client.from('terminal_modeles').select('id, nom, type_terminal, actif, par_defaut').order('nom', { ascending: true }),
          client.from('terminal_modele_sous_ensembles').select('modele_id, type_code'),
          client.from('sous_ensemble_types').select('code, libelle, actif, ordre').order('ordre', { ascending: true }),
          client.from(RATTACHEMENTS.pieces.link).select('modele_id, piece_id'),
          client.from(RATTACHEMENTS.modelesSe.link).select('modele_id, modele_se_id'),
        ].map((query) => query.then(check)));
        return {
          modeles: (modeles || []).map((modele) => ({ ...modele, types: (liens || []).filter((lien) => lien.modele_id === modele.id).map((lien) => lien.type_code) })),
          types: types || [],
          pieces: groupLinks(pieces || [], 'piece_id'),
          modelesSe: groupLinks(modelesSe || [], 'modele_se_id'),
        };
      } catch (error) {
        if (isSousEnsemblesNotInstalledError(error)) return null;
        throw error;
      }
    },

    /**
     * Modèles de terminal seuls (types de terminal configurés), lus quand les rattachements ne sont
     * pas encore installés. @returns [] tant que le catalogue (202612101200) n'est pas appliqué.
     */
    async loadModelesTerminal() {
      try {
        return check(await client.from('terminal_modeles').select('id, nom, type_terminal').order('nom', { ascending: true })) || [];
      } catch (error) {
        if (isSousEnsemblesNotInstalledError(error)) return [];
        throw error;
      }
    },

    /**
     * Crée ou modifie une pièce (kind 'pieces') ou un modèle de sous-ensemble ('modelesSe') et ses
     * modèles de terminal. Ordre imposé par la base : liens retirés, puis élément (son sous-ensemble
     * peut changer), puis liens ajoutés.
     * @returns l'identifiant de l'élément
     */
    async save(kind, { id = null, fields, modeleIds = [] }) {
      const { table, link, column } = RATTACHEMENTS[kind];
      const same = (a, b) => String(a) === String(b);
      if (id) {
        const current = (check(await client.from(link).select('modele_id').eq(column, id)) || []).map((row) => row.modele_id);
        const removed = current.filter((modeleId) => !modeleIds.some((wanted) => same(wanted, modeleId)));
        if (removed.length) check(await client.from(link).delete().eq(column, id).in('modele_id', removed));
        check(await client.from(table).update(fields).eq('id', id));
        const added = modeleIds.filter((modeleId) => !current.some((existing) => same(existing, modeleId)));
        if (added.length) check(await client.from(link).insert(added.map((modele_id) => ({ modele_id, [column]: id }))));
        return id;
      }
      const saved = check(await client.from(table).insert(fields).select('id').single());
      if (modeleIds.length) {
        try {
          check(await client.from(link).insert(modeleIds.map((modele_id) => ({ modele_id, [column]: saved.id }))));
        } catch (error) {
          await client.from(table).delete().eq('id', saved.id);
          throw error;
        }
      }
      return saved.id;
    },

    /**
     * Pièces importées (par référence) encore sans modèle : rattachées aux modèles de leur type de
     * terminal (« tous » : tous) qui portent leur sous-ensemble.
     * @returns le nombre de pièces restées sans modèle
     */
    async rattacherImport(references = [], modeles = []) {
      const { table, link, column } = RATTACHEMENTS.pieces;
      const pieces = [];
      for (let index = 0; index < references.length; index += 100) {
        pieces.push(...(check(await client.from(table).select('id, sous_ensemble, type_terminal').in('reference', references.slice(index, index + 100))) || []));
      }
      const existing = await linksOf('pieces', pieces.map((piece) => piece.id));
      const rows = [];
      let orphans = 0;
      pieces.filter((piece) => !existing[String(piece.id)]?.length).forEach((piece) => {
        const ids = modelesPourType(piece.type_terminal, piece.sous_ensemble, modeles);
        if (!ids.length) orphans += 1;
        ids.forEach((modele_id) => rows.push({ modele_id, [column]: piece.id }));
      });
      for (let index = 0; index < rows.length; index += 200) {
        check(await client.from(link).insert(rows.slice(index, index + 200)));
      }
      return orphans;
    },
  };
}
