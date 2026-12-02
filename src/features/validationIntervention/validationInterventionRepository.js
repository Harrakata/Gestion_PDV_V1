import { VALIDATION_STATUTS, VALIDATION_TABLE, fichePath } from './validationInterventionModel';

// Seul accès aux demandes de validation d'intervention (client Supabase fourni par l'appelant).
// Demande, relance, refus, validation et fiche passent par les fonctions de la base.

/** Migration 202612051200_validation_interventions.sql pas encore appliquée. */
export const isValidationNotInstalledError = (error) => {
  const code = error?.code || error?.cause?.code;
  const message = String(error?.message || error?.cause?.message || '');
  return ['42P01', 'PGRST202', 'PGRST205', '42883'].includes(code)
    || (/(interventions_validations|validation_intervention_)/.test(message) && /(does not exist|not find|schema cache)/i.test(message));
};

// Colonnes des listes : sans le contenu ni les signatures (lus à l'ouverture d'une demande).
const LIST_COLUMNS = [
  'id', 'cible', 'statut', 'region', 'agence_id', 'agence_nom', 'terminal_id', 'terminal_reference',
  'point_vente_uid', 'code_point_vente', 'planning_id', 'type_intervention', 'resume', 'remplacements',
  'date_intervention', 'technicien_id', 'technicien_nom', 'destinataire_role', 'destinataire_id',
  'destinataire_matricule', 'destinataire_nom', 'rappels', 'dernier_rappel_le', 'traitee_le',
  'traitee_par_nom', 'motif_refus', 'refus_vu_le', 'validation_vue_le', 'intervention_id', 'fiche_url', 'created_at',
].join(', ');
const LIST_LIMIT = 200;

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

export function createValidationInterventionRepository(client, { bucket } = {}) {
  return {
    // ── Lectures ──
    /**
     * Demandes d'un périmètre : { technicienId } (ses demandes), { agenceNom, role } (chef d'agence),
     * { matricule, role } (guichetière). `statuts` restreint les statuts lus ; `cible` le type de terminal.
     */
    async list({ technicienId = null, agenceNom = null, matricule = null, role = null, cible = null, statuts = null, since = null } = {}) {
      let query = client.from(VALIDATION_TABLE).select(LIST_COLUMNS).order('created_at', { ascending: false }).limit(LIST_LIMIT);
      if (technicienId != null) query = query.eq('technicien_id', String(technicienId));
      else if (matricule) query = query.eq('destinataire_matricule', String(matricule).trim());
      else if (agenceNom) query = query.ilike('agence_nom', String(agenceNom).trim());
      else return [];
      if (role) query = query.eq('destinataire_role', role);
      if (cible) query = query.eq('cible', cible);
      if (statuts?.length) query = query.in('statut', statuts);
      if (since) query = query.gte('created_at', since);
      return check(await query) || [];
    },
    /** Pièces ou terminaux réservés par les demandes en attente (exclus du stock proposé). */
    async listReserved(cible) {
      return check(await client.from(VALIDATION_TABLE).select('id, cible, statut, remplacements, planning_id')
        .eq('statut', VALIDATION_STATUTS.EN_ATTENTE).eq('cible', cible).limit(1000)) || [];
    },
    /** Demande complète (contenu, signatures) pour la valider ou générer sa fiche. */
    async get(id) {
      return check(await client.from(VALIDATION_TABLE).select('*').eq('id', id).single());
    },
    /** Guichetière (identifiant pour la notification, nom) d'après son matricule. */
    async guichetiere(matricule) {
      const value = String(matricule || '').trim();
      if (!value) return null;
      const rows = check(await client.from('guichetieres').select('id, matricule, prenom, nom').eq('matricule', value).limit(1));
      return rows?.[0] || null;
    },
    /** Chef d'agence en poste : par nom d'agence, sinon par code PDV. */
    async chefAgence(agenceNom, agenceCodePDV = null) {
      const nom = String(agenceNom || '').trim();
      if (nom) {
        const rows = check(await client.from('chefs_agence').select('id, matricule, prenom, nom').eq('is_current', true).eq('agenceEnCharge', nom).limit(1));
        if (rows?.[0]) return rows[0];
      }
      const code = String(agenceCodePDV || '').trim();
      if (!code) return null;
      const rows = check(await client.from('chefs_agence').select('id, matricule, prenom, nom').eq('is_current', true).eq('codePDV', code).limit(1));
      return rows?.[0] || null;
    },

    // ── Écritures (fonctions de la base) ──
    async demander(request) {
      return check(await client.rpc('validation_intervention_demander', { p: request }));
    },
    async relancer(id) {
      return check(await client.rpc('validation_intervention_relancer', { p: { id } }));
    },
    async refuser(id, motif, parNom) {
      return check(await client.rpc('validation_intervention_refuser', { p: { id, motif, par_nom: parNom || null } }));
    },
    async valider(id, signature, signataireNom) {
      return check(await client.rpc('validation_intervention_valider', { p: { id, signature, signataire_nom: signataireNom } }));
    },
    /** Le technicien a vu le refus (il ne s'affiche plus dans sa cloche ni sa liste). */
    async marquerRefusVu(id) {
      return check(await client.from(VALIDATION_TABLE).update({ refus_vu_le: new Date().toISOString() })
        .eq('id', id).eq('statut', VALIDATION_STATUTS.REFUSEE).select('id'));
    },
    /** Le technicien a vu ses interventions validées (elles ne s'affichent plus dans sa cloche). */
    async marquerValidationsVues(ids = []) {
      if (!ids.length) return [];
      return check(await client.from(VALIDATION_TABLE).update({ validation_vue_le: new Date().toISOString() })
        .in('id', ids).eq('statut', VALIDATION_STATUTS.VALIDEE).is('validation_vue_le', null).select('id'));
    },
    /** Enregistre la fiche HTML d'une demande validée et la rattache à l'intervention. */
    async enregistrerFiche(row, html) {
      const { data, error } = await client.storage.from(bucket).upload(fichePath(row), html, {
        contentType: 'text/html; charset=utf-8', upsert: true, cacheControl: '3600',
      });
      if (error) throw error;
      const { data: publicUrl } = client.storage.from(bucket).getPublicUrl(data.path);
      check(await client.rpc('validation_intervention_fiche', { p: { id: row.id, fiche_url: publicUrl.publicUrl } }));
      return publicUrl.publicUrl;
    },
  };
}
