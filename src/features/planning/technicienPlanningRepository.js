import { fetchAllSupabaseRows } from '@/lib/supabasePages';
import { fetchTerminauxOf } from '@/lib/terminauxOf';

// Seul accès aux données de « Mon planning » (espace technicien) et « Planning Maintenance » (chef
// d'agence) : plannings 20XX et MOBI d'un technicien ou d'une agence sur une période, ce qu'il faut
// pour lire l'exécution 20XX, et les noms de campagne. Client Supabase fourni par l'appelant.

const NOMS_PAR_LOT = 80;

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};
const optional = async (promise) => {
  try {
    return check(await promise) || [];
  } catch {
    return [];
  }
};

export function createTechnicienPlanningRepository(client) {
  return {
    /**
     * Plannings entre deux dates (AAAA-MM-JJ), toutes sources confondues : ceux d'un technicien
     * (technicienId), d'une agence (agenceNom), d'un ensemble d'agences (agenceNoms : secteur,
     * région) ou de tout le réseau (tout : directeur général).
     */
    async load({ technicienId = null, agenceNom = null, agenceNoms = null, tout = false, from, to }) {
      const tech = String(technicienId ?? '').trim();
      const agence = String(agenceNom ?? '').trim();
      const noms = Array.isArray(agenceNoms) ? agenceNoms.map((nom) => String(nom ?? '').trim()).filter(Boolean) : null;
      if (!tech && !agence && !noms?.length && !tout) return { planning20xx: [], planningMobi: [], interventions: [], terminaux: [] };
      // Beaucoup d'agences (grande région) : la liste est découpée en lots, pour garder des adresses courtes.
      const groups = noms?.length ? Array.from({ length: Math.ceil(noms.length / NOMS_PAR_LOT) }, (_, index) => noms.slice(index * NOMS_PAR_LOT, (index + 1) * NOMS_PAR_LOT)) : [null];
      const scope = (query, lot) => {
        if (tech) return query.eq('technicien_id', tech);
        if (agence) return query.ilike('agence_nom', agence);
        if (lot) return query.in('agence_nom', lot);
        return query;
      };
      const readAll = async (table, dateColumn) => (await Promise.all(groups.map((lot) => optional(fetchAllSupabaseRows(client, table, '*', [[dateColumn, true], ['id', true]], 1000,
        (query) => scope(query, lot).gte(dateColumn, from).lte(dateColumn, to)))))).flat();
      const [planning20xx, planningMobi] = await Promise.all([readAll('planning_maintenance', 'date_planification'), readAll('mobi_planning', 'date_prevue')]);
      // Exécution 20XX : interventions des techniciens concernés sur la période (règle de la Planification 20XX).
      let interventions = [];
      let terminaux = [];
      if (planning20xx.length) {
        const techniciens = tech ? [tech] : [...new Set(planning20xx.map((row) => String(row.technicien_id ?? '')).filter(Boolean))];
        interventions = techniciens.length ? await optional(fetchAllSupabaseRows(client, 'interventions_maintenance', 'id, terminal_id, technicien_id, date_intervention, statut', [['date_intervention', true], ['id', true]], 1000,
          (query) => query.in('technicien_id', techniciens).gte('date_intervention', from).lte('date_intervention', `${to}T23:59:59`))) : [];
        // Seulement les terminaux des interventions lues (pas toute la table).
        terminaux = await fetchTerminauxOf(client, interventions).catch(() => []);
      }
      return { planning20xx, planningMobi, interventions, terminaux };
    },

    /** Noms des campagnes (lus une fois : ils ne changent pas d'une minute à l'autre). */
    async campagnes() {
      return optional(client.from('campagnes').select('id, nom, date_debut, statut').order('date_debut', { ascending: true }));
    },

    /** Agences (adresse : carte) et points de vente Mobi actifs (zone de chaque intervention). */
    async reference() {
      const [agences, points] = await Promise.all([
        optional(fetchAllSupabaseRows(client, 'agences', 'id, nom, codePDV, region, secteur, adresse', [['nom', true]], 1000, (query) => query.eq('is_current', true))),
        optional(fetchAllSupabaseRows(client, 'points_vente_mobi', 'id, pointVenteUid, codePointVente, agenceNom, agenceCodePDV, terminalReference, region, statut', [['codePointVente', true]], 1000, (query) => query.eq('statut', 'Actif'))),
      ]);
      return { agences, points };
    },
  };
}
