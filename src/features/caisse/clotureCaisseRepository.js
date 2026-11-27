import {
  CLOTURE_STATUTS, CLOTURE_TABLE, DECLARANTS, assessCloture, codeOf, dayOf, snapshotOf,
} from './clotureCaisseModel.js';
import { CCOPE_DUE_COLUMNS, fetchReconciliationPages } from '../../lib/salaryReconciliation.js';

// Seul endroit qui lit et écrit les clôtures de caisse. Le client (session de l'espace) est
// fourni par l'appelant ; l'état du système (CCOPE) est lu avec `systemClient`.
// Les droits sont contrôlés par la base (règle app_security.rule_cloture).

const CCOPE_TABLE = 'cln_fnir_ccope';
const CODES_PER_QUERY = 100;

/** Erreur destinée à l'utilisateur (message en français, sans détail technique). */
export class ClotureCaisseError extends Error {}

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, (index + 1) * size));
const unique = (list) => [...new Set(list.map(codeOf).filter(Boolean))];

export const createClotureCaisseRepository = (client, systemClient = client) => {
  /**
   * Clôtures d'une période. `agences` / `codes` absents : pas de filtre ; liste vide : rien.
   */
  const list = async ({ from, to, agences, codes, secteur } = {}) => {
    if ((Array.isArray(agences) && !agences.length) || (Array.isArray(codes) && !codes.length)) return [];
    return fetchReconciliationPages(() => {
      let query = client.from(CLOTURE_TABLE).select('*');
      if (from) query = query.gte('date_caisse', from);
      if (to) query = query.lte('date_caisse', to);
      if (agences) query = query.in('agence', agences);
      if (codes) query = query.in('code_prepose', unique(codes));
      if (secteur) query = query.eq('secteur', secteur);
      return query.order('date_caisse', { ascending: false }).order('id', { ascending: true });
    });
  };

  /** Dernier jour présent dans l'état du système (vide si aucun). */
  const lastSystemDay = async () => {
    const { data, error } = await systemClient.from(CCOPE_TABLE).select('date_op').order('date_op', { ascending: false }).limit(1);
    if (error) throw error;
    return dayOf(data?.[0]?.date_op);
  };

  /** Opérations CCOPE d'une période ; `codes` absent : tous les préposés. */
  const systemOperations = async ({ from, to, codes }) => {
    const query = (subset) => () => {
      let request = systemClient.from(CCOPE_TABLE).select(CCOPE_DUE_COLUMNS)
        .gte('date_op', from).lte('date_op', `${to}T23:59:59.999Z`);
      if (subset) request = request.in('operateur', subset);
      return request.order('date_op', { ascending: false }).order('operateur', { ascending: true });
    };
    if (!codes) return fetchReconciliationPages(query(null));
    const wanted = unique(codes);
    if (!wanted.length) return [];
    const pages = await Promise.all(chunks(wanted, CODES_PER_QUERY).map((subset) => fetchReconciliationPages(query(subset))));
    return pages.flat();
  };

  const readOne = async (code, day) => {
    const { data, error } = await client.from(CLOTURE_TABLE).select('*').eq('code_prepose', codeOf(code)).eq('date_caisse', day).limit(1);
    if (error) throw error;
    return data?.[0] || null;
  };

  return {
    list,
    lastSystemDay,
    systemOperations,

    /**
     * Déclaration du montant remis, par la guichetière (ou par le chef à sa place).
     * Une seule clôture par jour : elle se corrige tant que le chef ne l'a pas reçue.
     * @param guichetiere { codePrepose, id, nom } ; scope { agence, secteur, region }
     */
    async declare({ guichetiere, scope, day, montant, commentaire, role = DECLARANTS.GUICHETIERE, by }) {
      const code = codeOf(guichetiere.codePrepose);
      const existing = await readOne(code, day);
      const now = new Date().toISOString();
      if (existing) {
        if (existing.statut !== CLOTURE_STATUTS.DECLAREE) {
          throw new ClotureCaisseError("Cette caisse a déjà été reçue par le chef d'agence : la déclaration ne peut plus changer.");
        }
        const { error } = await client.from(CLOTURE_TABLE)
          .update({ montant_declare: montant, commentaire: commentaire || null, declare_le: now, declare_par_nom: by || null })
          .eq('id', existing.id);
        if (error) throw error;
        return { updated: true };
      }
      const row = {
        code_prepose: code,
        guichetiere_id: guichetiere.id != null ? String(guichetiere.id) : null,
        guichetiere_nom: guichetiere.nom || null,
        agence: scope.agence,
        secteur: scope.secteur || null,
        region: scope.region || null,
        date_caisse: day,
        montant_declare: montant,
        commentaire: commentaire || null,
        declare_par_role: role,
        declare_par_nom: by || null,
        declare_le: now,
      };
      const { error } = await client.from(CLOTURE_TABLE).insert(row);
      if (error) throw error;
      return { created: true };
    },

    /** Le chef confirme le montant reçu ; la base enregistre le versement du jour. */
    async receive(cloture, { montant, by, due, settings }) {
      const received = { statut: CLOTURE_STATUTS.RECUE, montant_recu: montant, recu_le: new Date().toISOString(), recu_par_nom: by || null };
      const next = { ...cloture, ...received };
      const snapshot = due ? snapshotOf(next, assessCloture(next, due, settings)) : null;
      const { error } = await client.from(CLOTURE_TABLE).update({ ...received, ...(snapshot || {}) }).eq('id', cloture.id);
      if (error) throw error;
    },

    /** Le chef déclare et reçoit en une fois, pour une guichetière sans clôture. */
    async declareAndReceive({ guichetiere, scope, day, montant, commentaire, by, due, settings, role = DECLARANTS.CHEF_AGENCE }) {
      const existing = await readOne(guichetiere.codePrepose, day);
      if (existing) throw new ClotureCaisseError('Une clôture existe déjà pour ce jour : actualisez la liste.');
      const draft = {
        code_prepose: codeOf(guichetiere.codePrepose),
        guichetiere_id: guichetiere.id != null ? String(guichetiere.id) : null,
        guichetiere_nom: guichetiere.nom || null,
        agence: scope.agence,
        secteur: scope.secteur || null,
        region: scope.region || null,
        date_caisse: day,
        montant_declare: montant,
        commentaire: commentaire || null,
        declare_par_role: role,
        declare_par_nom: by || null,
        declare_le: new Date().toISOString(),
        statut: CLOTURE_STATUTS.RECUE,
        montant_recu: montant,
        recu_le: new Date().toISOString(),
        recu_par_nom: by || null,
      };
      const snapshot = due ? snapshotOf(draft, assessCloture(draft, due, settings)) : null;
      const { error } = await client.from(CLOTURE_TABLE).insert({ ...draft, ...(snapshot || {}) });
      if (error) throw error;
    },

    /** Enregistre l'écart des clôtures dont le rapprochement a changé. Renvoie le nombre mis à jour. */
    async saveSnapshots(rows) {
      const pending = rows.map((row) => ({ id: row.cloture?.id, snapshot: row.cloture && snapshotOf(row.cloture, row) })).filter((item) => item.id && item.snapshot);
      for (const { id, snapshot } of pending) {
        const { error } = await client.from(CLOTURE_TABLE).update(snapshot).eq('id', id);
        if (error) throw error;
      }
      return pending.length;
    },

    /** Justification de l'écart par la guichetière (jusqu'à la décision du chef). */
    async justify(cloture, { motif, justification }) {
      const { error } = await client.from(CLOTURE_TABLE)
        .update({ motif_ecart: motif, justification: justification.trim(), justifie_le: new Date().toISOString() })
        .eq('id', cloture.id);
      if (error) throw error;
    },

    /** Décision définitive du chef sur un écart justifié ; l'écart est figé au passage. */
    async decide(row, { decision, commentaire, by }) {
      const snapshot = row.du === null ? {} : { montant_du: row.du, ecart: row.ecart, hors_tolerance: row.horsTolerance, rapproche_le: new Date().toISOString() };
      const { error } = await client.from(CLOTURE_TABLE).update({
        ...snapshot,
        decision,
        decision_commentaire: commentaire?.trim() || null,
        decide_le: new Date().toISOString(),
        decide_par_nom: by || null,
      }).eq('id', row.cloture.id);
      if (error) throw error;
    },

    /** Guichetières en cours d'un ensemble d'agences (toutes si `agences` est absent). */
    async peopleOf(agences) {
      if (Array.isArray(agences) && !agences.length) return [];
      return fetchReconciliationPages(() => {
        let query = client.from('guichetieres').select('id, codePrepose, matricule, nom, prenom, agenceAssigne').eq('is_current', true);
        if (agences) query = query.in('agenceAssigne', agences);
        return query.order('id', { ascending: true });
      });
    },

    /** Agences d'un secteur (noms). */
    async agencesOfSecteur(secteur) {
      if (!secteur) return [];
      const { data, error } = await client.from('agences').select('nom').eq('is_current', true).eq('secteur', secteur);
      if (error) throw error;
      return (data || []).map((agence) => agence.nom).filter(Boolean);
    },

    /** Secteur et région d'une agence. */
    async scopeOf(agence) {
      const { data, error } = await client.from('agences').select('nom, secteur, region').eq('is_current', true).eq('nom', agence).limit(1);
      if (error) throw error;
      return { agence, secteur: data?.[0]?.secteur || null, region: data?.[0]?.region || null };
    },
  };
};
