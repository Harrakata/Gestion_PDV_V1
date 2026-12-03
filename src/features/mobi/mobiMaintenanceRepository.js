import { fetchAllSupabaseRows } from '@/lib/supabasePages';
import { MOBI_TABLES } from './mobiMaintenanceModel';

// Seul accès à la maintenance des terminaux MOBI (client Supabase fourni par l'appelant).
// Remplacement et réparation passent par des fonctions de la base : tout est fait ou rien.

export class MobiMaintenanceError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'MobiMaintenanceError';
    this.cause = cause;
    this.code = cause?.code;
  }
}

/** Migration 202612011200_mobi_maintenance.sql pas encore appliquée. */
export const isMobiMaintenanceNotInstalledError = (error) => {
  const code = error?.code || error?.cause?.code;
  const message = String(error?.message || error?.cause?.message || '');
  return ['42P01', 'PGRST202', 'PGRST205', '42883'].includes(code)
    || /mobi_(codes|interventions|reparations|enregistrer)/.test(message) && /(does not exist|not find|schema cache)/i.test(message);
};

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

export function createMobiMaintenanceRepository(client) {
  return {
    // ── Lectures ──
    async listCodes() {
      return check(await client.from(MOBI_TABLES.CODES).select('*').order('type').order('code'));
    },
    /** Tous les terminaux (« * » : l'état technique n'existe qu'après la migration). */
    async listTerminals() {
      return check(await fetchAllSupabaseRows(client, MOBI_TABLES.TERMINAUX, '*', [['reference', true], ['id', true]], 500));
    },
    /** Versions actives des points de vente. */
    async listActivePoints() {
      return check(await fetchAllSupabaseRows(client, MOBI_TABLES.POINTS,
        'id, pointVenteUid, codePointVente, region, agenceNom, agenceCodePDV, terminalReference, terminalModele, guichetiereMatricule, guichetiereNom, statut, dateDebutValidite, dateFinValidite',
        [['codePointVente', true], ['id', true]], 500, (query) => query.eq('statut', 'Actif')));
    },
    async listInterventions({ technicienId = null, pointVenteUid = null, since = null, remplacementsOnly = false, limit = 200 } = {}) {
      let query = client.from(MOBI_TABLES.INTERVENTIONS)
        .select('id, type, point_vente_uid, code_point_vente, agence_nom, region, terminal_reference, code_panne, panne_libelle, commentaire, remplacement, nouveau_terminal_reference, technicien_id, technicien_nom, signataire_role, signataire_nom, date_intervention')
        .order('date_intervention', { ascending: false })
        .limit(limit);
      if (technicienId != null) query = query.eq('technicien_id', String(technicienId));
      if (pointVenteUid) query = query.eq('point_vente_uid', pointVenteUid);
      if (since) query = query.gte('date_intervention', since);
      if (remplacementsOnly) query = query.eq('remplacement', true);
      return check(await query);
    },
    /** Chef d'agence en cours (nom affiché), pour préremplir le signataire. */
    /** Chef d'agence en poste : par nom d'agence, sinon par code PDV (nom écrit autrement). */
    async chefOfAgence(agenceNom, agenceCodePDV = null) {
      const fullName = (chef) => (chef ? [chef.prenom, chef.nom].filter(Boolean).join(' ') : null);
      const nom = String(agenceNom || '').trim();
      if (nom) {
        const rows = check(await client.from('chefs_agence').select('prenom, nom').eq('is_current', true).eq('agenceEnCharge', nom).limit(1));
        if (rows?.[0]) return fullName(rows[0]);
      }
      const code = String(agenceCodePDV || '').trim();
      if (!code) return null;
      const byCode = check(await client.from('chefs_agence').select('prenom, nom').eq('is_current', true).eq('codePDV', code).limit(1));
      return fullName(byCode?.[0]);
    },
    /** Nom de la guichetière d'après son matricule (fiche en cours). */
    async guichetiereByMatricule(matricule) {
      const value = String(matricule || '').trim();
      if (!value) return null;
      const rows = check(await client.from('guichetieres').select('prenom, nom').eq('matricule', value).limit(1));
      const row = rows?.[0];
      return row ? [row.prenom, row.nom].filter(Boolean).join(' ') : null;
    },
    /** Planning entre deux dates (incluses), éventuellement d'un technicien. */
    async listPlanning({ from = null, to = null, technicienId = null, statuts = null } = {}) {
      return check(await fetchAllSupabaseRows(client, MOBI_TABLES.PLANNING, '*', [['date_prevue', true], ['id', true]], 500, (query) => {
        let next = query;
        if (from) next = next.gte('date_prevue', from);
        if (to) next = next.lte('date_prevue', to);
        if (technicienId != null) next = next.eq('technicien_id', String(technicienId));
        if (statuts?.length) next = next.in('statut', statuts);
        return next;
      }));
    },
    /** Interventions faites hors planning entre deux dates (AAAA-MM-JJ, incluses), éventuellement d'un technicien. */
    async listUnplannedInterventions({ from, to, technicienId = null } = {}) {
      const columns = 'id, type, point_vente_uid, code_point_vente, agence_nom, region, terminal_reference, code_panne, panne_libelle, commentaire, remplacement, nouveau_terminal_reference, technicien_id, technicien_nom, date_intervention, planning_id';
      const read = (cols) => fetchAllSupabaseRows(client, MOBI_TABLES.INTERVENTIONS, cols, [['date_intervention', true], ['id', true]], 500, (query) => {
        let next = query.is('planning_id', null).gte('date_intervention', from).lte('date_intervention', `${to}T23:59:59`);
        if (technicienId != null) next = next.eq('technicien_id', String(technicienId));
        return next;
      });
      // La fiche (fiche_url) n'existe qu'avec la validation des interventions.
      const withFiche = await read(`${columns}, fiche_url`);
      return check(withFiche.error ? await read(columns) : withFiche);
    },
    /** Agences en cours (adresse : position sur la carte). */
    /** Coordonnées de référence d'une agence (par nom, sinon par code PDV) ; null si inconnues. */
    async agencePosition(agenceNom, agenceCodePDV = null) {
      const nom = String(agenceNom || '').trim();
      if (nom) {
        const rows = check(await client.from('agences').select('latitude, longitude').eq('is_current', true).eq('nom', nom).limit(1));
        if (rows?.[0]) return rows[0];
      }
      const code = String(agenceCodePDV || '').trim();
      if (!code) return null;
      const byCode = check(await client.from('agences').select('latitude, longitude').eq('is_current', true).eq('codePDV', code).limit(1));
      return byCode?.[0] || null;
    },
    async listAgences() {
      return check(await client.from('agences').select('id, nom, codePDV, region, secteur, adresse').eq('is_current', true).order('nom', { ascending: true }));
    },
    async listTechniciens() {
      return check(await client.from('techniciens').select('id, matricule, nom, prenom, telephone, email').order('nom', { ascending: true }));
    },
    async listReparations({ limit = 100 } = {}) {
      return check(await client.from(MOBI_TABLES.REPARATIONS).select('*').order('created_at', { ascending: false }).limit(limit));
    },

    // ── Écritures ──
    async saveCode({ id, type, code, libelle, description, actif }) {
      const row = { type, code: String(code).trim(), libelle: String(libelle).trim(), description: description?.trim() || null, actif: actif !== false };
      const query = id
        ? client.from(MOBI_TABLES.CODES).update(row).eq('id', id).select().single()
        : client.from(MOBI_TABLES.CODES).insert(row).select().single();
      return check(await query);
    },
    async setCodeActif(id, actif) {
      return check(await client.from(MOBI_TABLES.CODES).update({ actif }).eq('id', id).select().single());
    },
    async createPlanning(rows) {
      return check(await client.from(MOBI_TABLES.PLANNING).insert(rows).select());
    },
    /** Modifie une intervention encore planifiée (refusé si elle a été réalisée ou annulée entre-temps). */
    async updatePlanning(id, patch) {
      const rows = check(await client.from(MOBI_TABLES.PLANNING).update(patch).eq('id', id).eq('statut', 'planifiee').select());
      if (!rows?.length) throw new MobiMaintenanceError('Cette intervention a déjà été réalisée ou annulée.');
      return rows[0];
    },
    async cancelPlanning(id, auteur) {
      return this.updatePlanning(id, { statut: 'annulee', maj_par_nom: auteur || null });
    },
    /** Intervention du technicien (et remplacement éventuel du terminal). */
    async enregistrerIntervention(payload) {
      return check(await client.rpc('mobi_enregistrer_intervention', { p: payload }));
    },
    /** Réparation d'un terminal du stock défectueux. */
    async enregistrerReparation(payload) {
      return check(await client.rpc('mobi_enregistrer_reparation', { p: payload }));
    },
  };
}
