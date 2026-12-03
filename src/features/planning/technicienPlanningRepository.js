import { fetchAllSupabaseRows } from '@/lib/supabasePages';
import { fetchTerminauxOf } from '@/lib/terminauxOf';

// Seul accès aux données de « Mon planning » (espace technicien) et « Planning Maintenance » (chef
// d'agence) : plannings 20XX et MOBI d'un technicien ou d'une agence sur une période, ce qu'il faut
// pour lire l'exécution 20XX, et les noms de campagne. Client Supabase fourni par l'appelant.

const NOMS_PAR_LOT = 80;
const ID_PAR_LOT = 150;
const chunk = (values, size) => Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, (index + 1) * size));
// Interventions réalisées affichées au calendrier (avec ou sans planning).
const INTERVENTION_COLUMNS = 'id, terminal_id, technicien_id, type_intervention, sous_ensemble, commentaire, date_intervention, date_fin, statut, fiche_url, geo_refused';
const MOBI_INTERVENTION_COLUMNS = 'id, type, point_vente_uid, code_point_vente, agence_nom, region, terminal_reference, code_panne, panne_libelle, commentaire, remplacement, nouveau_terminal_reference, technicien_id, technicien_nom, date_intervention, planning_id';

/** Périmètre d'une lecture, ou null s'il est vide. Beaucoup d'agences : liste découpée en lots (adresses courtes). */
const scopeOf = ({ technicienId, agenceNom, agenceNoms, tout }) => {
  const tech = String(technicienId ?? '').trim();
  const agence = String(agenceNom ?? '').trim();
  const noms = Array.isArray(agenceNoms) ? agenceNoms.map((nom) => String(nom ?? '').trim()).filter(Boolean) : null;
  if (!tech && !agence && !noms?.length && !tout) return null;
  return {
    tech,
    agence,
    tout: Boolean(tout) && !tech && !agence && !noms?.length,
    groups: noms?.length ? chunk(noms, NOMS_PAR_LOT) : [null],
    filter: (query, lot) => {
      if (tech) return query.eq('technicien_id', tech);
      if (agence) return query.ilike('agence_nom', agence);
      if (lot) return query.in('agence_nom', lot);
      return query;
    },
  };
};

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
      const scope = scopeOf({ technicienId, agenceNom, agenceNoms, tout });
      if (!scope) return { planning20xx: [], planningMobi: [], interventions: [], terminaux: [] };
      const readAll = async (table, dateColumn) => (await Promise.all(scope.groups.map((lot) => optional(fetchAllSupabaseRows(client, table, '*', [[dateColumn, true], ['id', true]], 1000,
        (query) => scope.filter(query, lot).gte(dateColumn, from).lte(dateColumn, to)))))).flat();
      const [planning20xx, planningMobi] = await Promise.all([readAll('planning_maintenance', 'date_planification'), readAll('mobi_planning', 'date_prevue')]);
      // Exécution 20XX : interventions des techniciens concernés sur la période (règle de la Planification 20XX).
      let interventions = [];
      let terminaux = [];
      if (planning20xx.length) {
        const techniciens = scope.tech ? [scope.tech] : [...new Set(planning20xx.map((row) => String(row.technicien_id ?? '')).filter(Boolean))];
        interventions = techniciens.length ? await optional(fetchAllSupabaseRows(client, 'interventions_maintenance', INTERVENTION_COLUMNS, [['date_intervention', true], ['id', true]], 1000,
          (query) => query.in('technicien_id', techniciens).gte('date_intervention', from).lte('date_intervention', `${to}T23:59:59`))) : [];
        // Seulement les terminaux des interventions lues (pas toute la table).
        terminaux = await fetchTerminauxOf(client, interventions).catch(() => []);
      }
      return { planning20xx, planningMobi, interventions, terminaux };
    },

    /**
     * Interventions réalisées sur la période dans le même périmètre que load() : 20XX (celles qu'un
     * créneau planifié a comptées sont écartées à l'affichage) et MOBI faites hors planning. Avec
     * leurs terminaux (référence, agence) et le nom des techniciens. Relu moins souvent que le planning.
     */
    async loadRealisees({ technicienId = null, agenceNom = null, agenceNoms = null, tout = false, from, to }) {
      const scope = scopeOf({ technicienId, agenceNom, agenceNoms, tout });
      if (!scope) return { interventions: [], terminaux: [], mobiInterventions: [], techniciens: [] };
      const end = `${to}T23:59:59`;
      // MOBI : la fiche (fiche_url) n'existe qu'avec la validation des interventions ; relu sans elle sinon.
      const readMobi = async (columns) => {
        const results = await Promise.all(scope.groups.map((lot) => fetchAllSupabaseRows(client, 'mobi_interventions', columns, [['date_intervention', true], ['id', true]], 1000,
          (query) => scope.filter(query, lot).is('planning_id', null).gte('date_intervention', from).lte('date_intervention', end)).catch((error) => ({ error }))));
        return results.some((result) => result.error) ? null : results.flatMap((result) => result.data || []);
      };
      const readInterventions = (filter) => optional(fetchAllSupabaseRows(client, 'interventions_maintenance', INTERVENTION_COLUMNS, [['date_intervention', true], ['id', true]], 1000,
        (query) => filter(query).gte('date_intervention', from).lte('date_intervention', end)));
      const read20xx = async () => {
        if (scope.tech) return readInterventions((query) => query.eq('technicien_id', scope.tech));
        if (scope.tout) return readInterventions((query) => query);
        // Agences du périmètre → leurs terminaux (seulement ceux-là) → leurs interventions.
        const agenceIds = (await Promise.all((scope.agence ? [null] : scope.groups).map((lot) => optional(
          scope.agence ? client.from('agences').select('id').ilike('nom', scope.agence) : client.from('agences').select('id').in('nom', lot),
        )))).flat().map((row) => row.id);
        const terminalIds = (await Promise.all(chunk(agenceIds, ID_PAR_LOT).map((ids) => optional(client.from('terminaux').select('id').in('agence_id', ids)))))
          .flat().map((row) => row.id);
        return (await Promise.all(chunk(terminalIds, ID_PAR_LOT).map((ids) => readInterventions((query) => query.in('terminal_id', ids))))).flat();
      };
      const [mobiInterventions, interventions] = await Promise.all([
        (async () => (await readMobi(`${MOBI_INTERVENTION_COLUMNS}, fiche_url`)) ?? (await readMobi(MOBI_INTERVENTION_COLUMNS)) ?? [])(),
        read20xx(),
      ]);
      const terminaux = await fetchTerminauxOf(client, interventions, 'id, agence_id, reference').catch(() => []);
      const techIds = [...new Set(interventions.map((row) => String(row.technicien_id ?? '')).filter(Boolean))];
      const techniciens = (await Promise.all(chunk(techIds, ID_PAR_LOT).map((ids) => optional(client.from('techniciens').select('id, prenom, nom, matricule').in('id', ids))))).flat();
      return { interventions, terminaux, mobiInterventions, techniciens };
    },

    /**
     * Interventions 20XX d'un technicien depuis une date (« Mes interventions 20XX »), les plus récentes
     * d'abord, avec la référence et l'agence de leur terminal.
     */
    async interventionsOfTechnicien({ technicienId, since, limit = 30 }) {
      const tech = String(technicienId ?? '').trim();
      if (!tech) return [];
      const interventions = check(await client.from('interventions_maintenance')
        .select('id, terminal_id, technicien_id, type_intervention, sous_ensemble, code_panne_id, code_intervention_id, commentaire, statut, date_intervention, date_fin, geo_refused')
        .eq('technicien_id', tech)
        .gte('date_intervention', since)
        .order('date_intervention', { ascending: false })
        .limit(limit)) || [];
      const terminaux = await fetchTerminauxOf(client, interventions, 'id, agence_id, reference').catch(() => []);
      const agenceIds = [...new Set(terminaux.map((row) => row.agence_id).filter((id) => id != null))];
      const agences = agenceIds.length ? await optional(client.from('agences').select('id, nom').in('id', agenceIds)) : [];
      const terminalById = new Map(terminaux.map((row) => [String(row.id), row]));
      const agenceById = new Map(agences.map((row) => [String(row.id), row.nom]));
      return interventions.map((row) => {
        const terminal = terminalById.get(String(row.terminal_id));
        return { ...row, terminal_reference: terminal?.reference || '', agence_nom: terminal ? agenceById.get(String(terminal.agence_id)) || '' : '' };
      });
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
