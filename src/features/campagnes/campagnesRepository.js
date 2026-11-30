import { fetchAllSupabaseRows } from '@/lib/supabasePages';
import { fetchTerminauxOf } from '@/lib/terminauxOf';
import { createZonesRepository } from '@/features/zones/zonesRepository';
import { buildZoneResolver, responsibleAt } from '@/features/zones/zonesModel';
import { CAMPAGNE_TABLES } from './campagnesModel';

// Seul accès aux campagnes (client Supabase fourni par l'appelant). Lancement, planification et
// clôture passent par les fonctions de la base (tout ou rien).

export class CampagnesError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CampagnesError';
  }
}

/** Migration 202612021200_campagnes.sql pas encore appliquée. */
export const isCampagnesNotInstalledError = (error) => {
  const code = error?.code;
  const message = String(error?.message || '');
  return ['42P01', 'PGRST202', 'PGRST205', '42883'].includes(code)
    || (/campagne/.test(message) && /(does not exist|not find|schema cache)/i.test(message));
};

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};
const optional = async (promise) => {
  try {
    return check(await promise);
  } catch {
    return [];
  }
};

const CAMPAGNE_FIELDS = ['nom', 'description', 'date_debut', 'date_fin', 'cibles', 'type_intervention', 'nb_interventions', 'periodicite', 'mode_planification', 'perimetre', 'maj_par_nom'];

export function createCampagnesRepository(client) {
  const zones = createZonesRepository(client);

  // Interventions 20XX enregistrées sur la plage des plannings (règle de la Planification 20XX) :
  // seulement celles des techniciens planifiés, et seulement leurs terminaux.
  const executionOf = async (planning20xx) => {
    if (!planning20xx.length) return { interventions: [], terminaux: [] };
    const dates = planning20xx.map((row) => String(row.date_planification).slice(0, 10)).sort();
    const techniciens = [...new Set(planning20xx.map((row) => String(row.technicien_id ?? '')).filter(Boolean))];
    if (!techniciens.length) return { interventions: [], terminaux: [] };
    const interventions = await optional(fetchAllSupabaseRows(client, 'interventions_maintenance', 'id, terminal_id, technicien_id, date_intervention, statut', [['date_intervention', true], ['id', true]], 1000,
      (query) => query.in('technicien_id', techniciens).gte('date_intervention', dates[0]).lte('date_intervention', `${dates[dates.length - 1]}T23:59:59`)));
    const terminaux = await fetchTerminauxOf(client, interventions || []).catch(() => []);
    return { interventions: interventions || [], terminaux };
  };

  return {
    async listCampagnes() {
      return check(await client.from(CAMPAGNE_TABLES.CAMPAGNES).select('*').order('date_debut', { ascending: false }));
    },
    async listEcheances({ campagneId = null, technicienId = null, agenceCode = null, agenceNom = null, statuts = null } = {}) {
      return check(await fetchAllSupabaseRows(client, CAMPAGNE_TABLES.ECHEANCES, '*', [['periode_debut', true], ['id', true]], 1000, (query) => {
        let next = query;
        if (campagneId) next = next.eq('campagne_id', campagneId);
        if (technicienId != null) next = next.eq('technicien_id', String(technicienId));
        // Agence : par son code PDV (identifiant du périmètre), sinon par son nom.
        if (agenceCode) next = next.eq('agence_code', String(agenceCode).trim());
        else if (agenceNom) next = next.ilike('agence_nom', String(agenceNom).trim());
        if (statuts?.length) next = next.in('statut', statuts);
        return next;
      }));
    },

    /** Agences, régions, secteurs, points de vente Mobi actifs, techniciens. */
    async referenceData() {
      const [agences, points, techniciens] = await Promise.all([
        fetchAllSupabaseRows(client, 'agences', 'id, nom, codePDV, region, secteur, adresse', [['nom', true]], 1000, (query) => query.eq('is_current', true)).then(check),
        optional(fetchAllSupabaseRows(client, 'points_vente_mobi', 'id, pointVenteUid, codePointVente, agenceNom, agenceCodePDV, terminalReference, region, statut', [['codePointVente', true]], 1000, (query) => query.eq('statut', 'Actif'))),
        client.from('techniciens').select('id, matricule, nom, prenom').order('nom', { ascending: true }).then(check),
      ]);
      return { agences: agences || [], points: points || [], techniciens: techniciens || [] };
    },

    /**
     * Zone et technicien responsable de chaque agence et point de vente (Zones techniciens).
     * Renvoie zoneOf(element, kind) ; sans zones installées, personne n'est responsable.
     */
    async zoneResolver({ agences = [], points = [], at = Date.now() } = {}) {
      let data;
      try {
        const [zoneRows, perimetre, affectations] = await Promise.all([zones.listZones(), zones.listPerimetre({ openOnly: true }), zones.listAffectations({})]);
        data = { zoneRows, perimetre, affectations };
      } catch {
        return () => null;
      }
      const resolver = buildZoneResolver({ zones: data.zoneRows, perimetre: data.perimetre, agences, pvms: points });
      const byZone = new Map();
      (data.affectations || []).forEach((row) => {
        const key = String(row.zone_id);
        if (!byZone.has(key)) byZone.set(key, []);
        byZone.get(key).push(row);
      });
      return (element, kind) => {
        const zoneId = kind === 'mobi' ? resolver.zoneOfPvm(element) : resolver.zoneOfAgenceNom(element?.nom);
        if (!zoneId) return null;
        const { responsable } = responsibleAt(byZone.get(String(zoneId)) || [], at);
        return { zone_id: zoneId, zone_nom: resolver.zone(zoneId)?.nom || null, technicien_id: responsable?.technicien_id || null, technicien_nom: responsable?.technicien_nom || null };
      };
    },

    /** Planning déjà en place entre deux dates (pour proposer des créneaux libres). */
    async existingPlanning({ from, to }) {
      const [p20xx, pMobi] = await Promise.all([
        optional(fetchAllSupabaseRows(client, 'planning_maintenance', 'id, date_planification, creneau, agence_id, technicien_id, statut', [['date_planification', true], ['id', true]], 1000,
          (query) => query.gte('date_planification', from).lte('date_planification', to).eq('statut', 'planifiee'))),
        optional(fetchAllSupabaseRows(client, 'mobi_planning', 'id, date_prevue, creneau, point_vente_uid, technicien_id, statut', [['date_prevue', true], ['id', true]], 1000,
          (query) => query.gte('date_prevue', from).lte('date_prevue', to).eq('statut', 'planifiee'))),
      ]);
      return { existing20xx: p20xx || [], existingMobi: pMobi || [] };
    },

    /** Plannings liés à une campagne, et ce qu'il faut pour lire leur exécution (20XX). */
    async campaignPlanning(campagne) {
      const [p20xx, pMobi] = await Promise.all([
        optional(fetchAllSupabaseRows(client, 'planning_maintenance', '*', [['date_planification', true], ['id', true]], 1000, (query) => query.eq('campagne_id', campagne.id))),
        optional(fetchAllSupabaseRows(client, 'mobi_planning', '*', [['date_prevue', true], ['id', true]], 1000, (query) => query.eq('campagne_id', campagne.id))),
      ]);
      return { planning20xx: p20xx || [], planningMobi: pMobi || [], ...(await executionOf(p20xx || [])) };
    },

    /** Toutes campagnes : interventions dues, plannings liés et exécution (suivi global et planning global). */
    async overview() {
      const [echeances, p20xx, pMobi] = await Promise.all([
        fetchAllSupabaseRows(client, CAMPAGNE_TABLES.ECHEANCES, '*', [['periode_debut', true], ['id', true]], 1000).then(check),
        optional(fetchAllSupabaseRows(client, 'planning_maintenance', '*', [['date_planification', true], ['id', true]], 1000, (query) => query.not('campagne_id', 'is', null))),
        optional(fetchAllSupabaseRows(client, 'mobi_planning', '*', [['date_prevue', true], ['id', true]], 1000, (query) => query.not('campagne_id', 'is', null))),
      ]);
      return { echeances: echeances || [], planning20xx: p20xx || [], planningMobi: pMobi || [], ...(await executionOf(p20xx || [])) };
    },

    // ── Écritures ──
    async saveCampagne(draft) {
      const row = Object.fromEntries(CAMPAGNE_FIELDS.map((field) => [field, draft[field] ?? null]));
      row.nom = String(row.nom || '').trim();
      row.nb_interventions = Number(row.nb_interventions) || 1;
      if (draft.id) {
        // Seul un brouillon se modifie.
        const rows = check(await client.from(CAMPAGNE_TABLES.CAMPAGNES).update(row).eq('id', draft.id).eq('statut', 'brouillon').select());
        if (!rows?.length) throw new CampagnesError('Seule une campagne en brouillon se modifie.');
        return rows[0];
      }
      return check(await client.from(CAMPAGNE_TABLES.CAMPAGNES).insert(row).select().single());
    },
    async deleteBrouillon(id) {
      const rows = check(await client.from(CAMPAGNE_TABLES.CAMPAGNES).delete().eq('id', id).eq('statut', 'brouillon').select());
      if (!rows?.length) throw new CampagnesError('Seule une campagne en brouillon se supprime.');
    },
    async lancer({ campagneId, echeances, auteur }) {
      return check(await client.rpc('campagne_lancer', { p: { campagne_id: campagneId, echeances, auteur } }));
    },
    async planifier({ campagneId, lignes, auteur }) {
      return check(await client.rpc('campagne_planifier', { p: { campagne_id: campagneId, lignes, auteur } }));
    },
    /**
     * Rappel au technicien d'une intervention de campagne : message de l'Exploitation (cloche et
     * notification push), inscrit dans l'historique de la zone quand l'intervention en a une.
     */
    async sendReminder({ campagne, echeance, message, retard = false, actionLibelle = null, sender = {}, expireDays = 7 }) {
      const texte = String(message || '').trim();
      if (!texte) throw new CampagnesError('Écrivez le message du rappel.');
      const technicienId = String(echeance?.technicien_id ?? '').trim();
      if (!technicienId) throw new CampagnesError('Aucun technicien pour cette intervention.');
      const created = check(await client.from('messages_exploitation').insert({
        titre: `Rappel — Campagne ${campagne.nom}`,
        corps: texte,
        categorie: retard ? 'alerte' : 'urgent',
        destinataires: 'technicien',
        actif: true,
        expire_a: new Date(Date.now() + expireDays * 24 * 3600 * 1000).toISOString(),
        envoye_par_nom: sender.nom || 'Exploitation',
        envoye_par_id: sender.id != null ? String(sender.id) : null,
        technicien_ids: [Number.isFinite(Number(technicienId)) ? Number(technicienId) : technicienId],
      }).select('id').single());
      // Historique de la zone (facultatif : sans Zones techniciens, le message suffit).
      if (echeance.zone_id) {
        await client.from('zones_techniciens_rappels').insert({
          zone_id: echeance.zone_id,
          technicien_id: technicienId,
          technicien_nom: echeance.technicien_nom || null,
          action_type: 'campagne',
          action_ref: String(echeance.id),
          action_libelle: actionLibelle,
          message: texte,
          message_id: created?.id ?? null,
          maj_par_nom: sender.nom || null,
        });
      }
      return { messageId: created?.id ?? null };
    },

    /** Modifier, déplanifier (retour « à planifier »), annuler ou rétablir une intervention (fonction de la base). */
    async intervention(payload) {
      return check(await client.rpc('campagne_intervention', { p: payload }));
    },
    async terminer(campagneId, action, auteur) {
      return check(await client.rpc('campagne_terminer', { p_campagne: campagneId, p_action: action, p_auteur: auteur || null }));
    },
  };
}
