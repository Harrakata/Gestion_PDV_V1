// Seul accès aux demandes de modification du planning MOBI (client Supabase fourni par l'appelant).
// Le traitement (chef d'agence, Exploitation) passe par la fonction de la base mobi_demande_traiter :
// la demande et l'intervention planifiée changent ensemble.

export const MOBI_DEMANDES_TABLE = 'mobi_planning_demandes';

/** Migration 202612071200_mobi_planning_demandes.sql pas encore appliquée. */
export const isMobiDemandesNotInstalledError = (error) => {
  const code = error?.code || error?.cause?.code;
  const message = String(error?.message || error?.cause?.message || '');
  return (['42P01', 'PGRST202', 'PGRST205', '42883'].includes(code) && /mobi_(planning_demandes|demande_traiter)/.test(message))
    || (/mobi_(planning_demandes|demande_traiter)/.test(message) && /(does not exist|not find|schema cache)/i.test(message));
};

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

export function createMobiDemandesRepository(client) {
  return {
    /** Demandes, les plus récentes d'abord : d'un technicien, d'une agence et/ou de certains statuts. */
    async list({ technicienId = null, agenceNom = null, statuts = null, limit = 200 } = {}) {
      let query = client.from(MOBI_DEMANDES_TABLE).select('*').order('created_at', { ascending: false }).limit(limit);
      if (technicienId != null) query = query.eq('technicien_id', String(technicienId));
      if (agenceNom) query = query.ilike('agence_nom', String(agenceNom).trim());
      if (statuts?.length) query = query.in('statut', statuts);
      return check(await query) || [];
    },
    async create(payload) {
      return check(await client.from(MOBI_DEMANDES_TABLE).insert(payload).select().single());
    },
    /** niveau : 'chef' | 'exploitation'. */
    async traiter({ id, niveau, approuver, auteur = null }) {
      return check(await client.rpc('mobi_demande_traiter', { p: { id, niveau, approuver: Boolean(approuver), auteur } }));
    },
  };
}
