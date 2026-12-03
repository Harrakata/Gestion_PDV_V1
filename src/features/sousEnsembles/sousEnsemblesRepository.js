// Seul accès au catalogue des sous-ensembles et aux modèles de terminaux (client Supabase fourni
// par l'appelant). Base : supabase/migrations/202612101200_sous_ensembles_catalogue.sql.
import { nextOrdre, typeCodeOf } from './sousEnsemblesModel.js';

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

/** Migration 202612101200 pas encore appliquée. */
export const isSousEnsemblesNotInstalledError = (error) => ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(error?.code)
  && /sous_ensemble_types|terminal_modele|terminal_sous_ensembles|equipements_sous_ensembles|modele_id/.test(String(error?.message || ''));

export function createSousEnsemblesRepository(client) {
  return {
    /** Catalogue, modèles (avec leurs types), terminaux par modèle et usages des types ajoutés. */
    async load() {
      const [types, modeles, liens] = await Promise.all([
        client.from('sous_ensemble_types').select('*').order('ordre', { ascending: true }),
        client.from('terminal_modeles').select('*').order('nom', { ascending: true }),
        client.from('terminal_modele_sous_ensembles').select('modele_id, type_code, ordre'),
      ].map((query) => query.then(check)));
      // Comptages sans lire les lignes (un par modèle, un par type ajouté : peu nombreux).
      const countOf = async (table, column, value) => {
        const { count, error } = await client.from(table).select('id', { count: 'exact', head: true }).eq(column, value);
        if (error) throw error;
        return count || 0;
      };
      // Composition (pièces et modèles de sous-ensembles rattachés) : absente avant 202612121200.
      const optional = (query) => query.then(({ data, error }) => {
        if (error && isSousEnsemblesNotInstalledError(error)) return null;
        if (error) throw error;
        return data || [];
      });
      const [terminauxParModele, usageParType, piecesLiees, modelesSeLies] = await Promise.all([
        Promise.all((modeles || []).map((modele) => countOf('terminaux', 'modele_id', modele.id))),
        Promise.all((types || []).map((type) => (type.colonne_legacy ? null : countOf('terminal_sous_ensembles', 'type_code', type.code)))),
        optional(client.from('terminal_modele_pieces').select('modele_id, piece:pieces_sous_ensembles(id, nom, reference, sous_ensemble)')),
        optional(client.from('terminal_modele_modeles_se').select('modele_id, modele:modeles_sous_ensembles(id, nom, sous_ensemble)')),
      ]);
      const rattachements = piecesLiees !== null && modelesSeLies !== null;
      return {
        types: (types || []).map((type, index) => ({ ...type, usage: usageParType[index] })),
        // Fiche détaillée (fabricant, référence, photo) installée par 202612121200.
        details: rattachements && (modeles || []).every((modele) => 'fabricant' in modele),
        rattachements,
        modeles: (modeles || []).map((modele, index) => ({
          ...modele,
          types: (liens || []).filter((lien) => lien.modele_id === modele.id).map((lien) => lien.type_code),
          terminaux: terminauxParModele[index],
          pieces: (piecesLiees || []).filter((lien) => lien.modele_id === modele.id && lien.piece).map((lien) => lien.piece),
          modelesSe: (modelesSeLies || []).filter((lien) => lien.modele_id === modele.id && lien.modele).map((lien) => lien.modele),
        })),
      };
    },

    async addType(libelle, types = []) {
      return check(await client.from('sous_ensemble_types').insert({ code: typeCodeOf(libelle), libelle: String(libelle).trim(), ordre: nextOrdre(types) }).select().single());
    },
    async updateType(code, patch) {
      return check(await client.from('sous_ensemble_types').update(patch).eq('code', code).select().single());
    },
    /** Types ajoutés seulement, inutilisés (la base refuse sinon). */
    async deleteType(code) {
      return check(await client.from('sous_ensemble_types').delete().eq('code', code));
    },

    /** Crée ou modifie un modèle et ses types (liste remplacée). */
    async saveModele({ id = null, nom, type_terminal = '2020', description = null, actif = true, types = [], details = null }) {
      const fields = { nom: String(nom).trim(), type_terminal, description: description || null, actif };
      // details : { fabricant, reference_fabricant, photo_url } (après 202612121200).
      if (details) {
        fields.fabricant = String(details.fabricant || '').trim() || null;
        fields.reference_fabricant = String(details.reference_fabricant || '').trim() || null;
        fields.photo_url = details.photo_url || null;
      }
      const saved = id
        ? check(await client.from('terminal_modeles').update(fields).eq('id', id).select().single())
        : check(await client.from('terminal_modeles').insert(fields).select().single());
      const current = check(await client.from('terminal_modele_sous_ensembles').select('type_code').eq('modele_id', saved.id)) || [];
      const wanted = new Set(types);
      const removed = current.map((row) => row.type_code).filter((code) => !wanted.has(code));
      const added = types.filter((code) => !current.some((row) => row.type_code === code));
      if (removed.length) check(await client.from('terminal_modele_sous_ensembles').delete().eq('modele_id', saved.id).in('type_code', removed));
      if (added.length) check(await client.from('terminal_modele_sous_ensembles').insert(added.map((type_code, index) => ({ modele_id: saved.id, type_code, ordre: (index + 1) * 10 }))));
      return saved;
    },
    /** Modèle par défaut : donné aux terminaux créés sans modèle. */
    async setDefaultModele(id) {
      check(await client.from('terminal_modeles').update({ par_defaut: false }).eq('par_defaut', true).neq('id', id));
      return check(await client.from('terminal_modeles').update({ par_defaut: true }).eq('id', id));
    },
    /** Photo d'un modèle (déjà allégée par preparePhoto) : adresse publique. */
    async uploadPhoto(blob, bucket) {
      const path = `modeles_terminaux/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const { data, error } = await client.storage.from(bucket).upload(path, blob, { contentType: 'image/jpeg', cacheControl: '3600', upsert: false });
      if (error) throw error;
      return client.storage.from(bucket).getPublicUrl(data.path).data.publicUrl;
    },
    /** Modèle sans terminal seulement. */
    async deleteModele(id) {
      return check(await client.from('terminal_modeles').delete().eq('id', id));
    },
  };
}
