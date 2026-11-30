import {
  ELEMENT_TYPES, ROLES, ZONE_STATUTS, ZONE_TABLES, affectationError, normKey, perimeterPlan, planChangeNow, planEnd,
  responsibleAt, nextChange, technicienName,
} from './zonesModel.js';

// Seul endroit qui lit et écrit les zones techniciens. Le client (session de l'espace) est fourni
// par l'appelant. Les droits sont contrôlés par la base (app_security.rule_zone) ; l'historique est
// écrit par la base. Chaque écriture relit l'état en base juste avant (deux personnes peuvent
// modifier la même zone).

/** Erreur destinée à l'utilisateur (message en français, sans détail technique). */
const ROLE_LABELS_AGENCE = { chef_agence: "chef d'agence", guichetiere: 'guichetière' };

export class ZonesError extends Error {}

const PAGE = 500;
const ACTIVE_TICKETS = ['ouvert', 'en_cours'];
const TERMINAL_COLUMNS = 'id, agence_id, reference, type_terminal, position, statut, imprimante_reference, lecteur_reference, ecran_reference, afficheur_reference, buc_reference, carrosserie_reference, alimentation_reference, bouton_marche_arret_reference, afficheur_terminal_reference, circuit_afficheur_client_reference, circuit_bac_uc_reference, carte_mere_bac_uc_reference, ssd_reference';
const TECHNICIEN_COLUMNS = 'id, matricule, nom, prenom, telephone, email, photo_url';

const isMissing = (error) => {
  const text = JSON.stringify(error || {}).toLowerCase();
  return text.includes('schema cache') || text.includes('does not exist') || text.includes('could not find the table') || error?.code === '42P01' || error?.code === 'PGRST205';
};

/** La fonctionnalité n'est pas installée (migration non appliquée). */
export const isZonesNotInstalledError = (error) => error instanceof ZonesError && error.notInstalled === true;

const check = (result, { optional = false } = {}) => {
  if (!result.error) return result.data;
  if (isMissing(result.error)) {
    if (optional) return [];
    throw Object.assign(new ZonesError("Les zones techniciens ne sont pas encore installées : appliquer la migration 202611301200_zones_techniciens.sql."), { notInstalled: true });
  }
  throw result.error;
};

export const createZonesRepository = (client) => {
  /** Toutes les lignes d'une requête, page par page. */
  const pages = async (build, { optional = false } = {}) => {
    const rows = [];
    for (let offset = 0; ; offset += PAGE) {
      const result = await build().range(offset, offset + PAGE - 1);
      const data = check(result, { optional });
      rows.push(...(data || []));
      if (!data || data.length < PAGE) return rows;
    }
  };
  const ids = (list) => [...new Set((list || []).map(String).filter(Boolean))];

  const listZones = () => pages(() => client.from(ZONE_TABLES.ZONES).select('*').order('nom', { ascending: true }));

  const listPerimetre = ({ zoneIds, openOnly = false } = {}) => {
    if (Array.isArray(zoneIds) && !zoneIds.length) return Promise.resolve([]);
    return pages(() => {
      let query = client.from(ZONE_TABLES.PERIMETRE).select('*');
      if (zoneIds) query = query.in('zone_id', ids(zoneIds));
      if (openOnly) query = query.is('fin', null);
      return query.order('debut', { ascending: false }).order('id', { ascending: true });
    });
  };

  const listAffectations = ({ zoneIds, technicienId } = {}) => {
    if (Array.isArray(zoneIds) && !zoneIds.length) return Promise.resolve([]);
    return pages(() => {
      let query = client.from(ZONE_TABLES.AFFECTATIONS).select('*');
      if (zoneIds) query = query.in('zone_id', ids(zoneIds));
      if (technicienId != null) query = query.eq('technicien_id', normKey(technicienId));
      return query.order('debut', { ascending: false }).order('id', { ascending: true });
    });
  };

  const readZone = async (zoneId) => {
    const data = check(await client.from(ZONE_TABLES.ZONES).select('*').eq('id', zoneId).limit(1));
    if (!data?.[0]) throw new ZonesError('Zone introuvable : elle a peut-être été supprimée.');
    return data[0];
  };

  const translateWriteError = (error) => {
    if (error?.code === '23505') return new ZonesError('Une zone active porte déjà ce nom, ou un élément est déjà dans une autre zone. Rechargez puis réessayez.');
    return error;
  };
  const write = async (query) => {
    const { data, error } = await query;
    if (error) throw translateWriteError(error);
    return data;
  };

  return {
    listZones,
    listPerimetre,
    listAffectations,

    /** Journal d'une zone, le plus récent d'abord. */
    async listEvents(zoneId, { limit = 200 } = {}) {
      return check(await client.from(ZONE_TABLES.EVENEMENTS).select('*').eq('zone_id', zoneId)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit)) || [];
    },

    /** Rappels envoyés (à une zone ou à un technicien), les plus récents d'abord. */
    async listRappels({ zoneIds, technicienId, since, limit = 100 } = {}) {
      if (Array.isArray(zoneIds) && !zoneIds.length) return [];
      let query = client.from(ZONE_TABLES.RAPPELS).select('*');
      if (zoneIds) query = query.in('zone_id', ids(zoneIds));
      if (technicienId != null) query = query.eq('technicien_id', normKey(technicienId));
      if (since) query = query.gte('created_at', since);
      return check(await query.order('created_at', { ascending: false }).limit(limit)) || [];
    },

    /** Lectures d'un message (accusé de lecture d'un rappel). */
    async readersOf(messageIds) {
      const wanted = (messageIds || []).map(Number).filter(Number.isFinite);
      if (!wanted.length) return [];
      return check(await client.from('message_lectures').select('message_id, reader_id, lu_at').in('message_id', wanted), { optional: true }) || [];
    },

    /** Agences en cours, points de vente Mobi actifs et techniciens. */
    async referenceData() {
      const [agences, pvms, techniciens] = await Promise.all([
        pages(() => client.from('agences').select('id, nom, codePDV, region, secteur').eq('is_current', true).order('nom', { ascending: true })),
        pages(() => client.from('points_vente_mobi').select('id, codePointVente, agenceNom, terminalReference, guichetiereNom, statut').eq('statut', 'Actif').order('codePointVente', { ascending: true }), { optional: true }),
        pages(() => client.from('techniciens').select(TECHNICIEN_COLUMNS).order('nom', { ascending: true })),
      ]);
      return { agences, pvms, techniciens };
    },

    /**
     * Activité de maintenance à évaluer : tickets actifs, planning sur la fenêtre, interventions
     * récentes et terminaux (règle de maintenance préventive).
     */
    async activityData({ planningFrom, planningTo, interventionsSince }) {
      const [tickets, planning, interventions, terminaux] = await Promise.all([
        pages(() => client.from('tickets_incidents').select('*').in('statut', ACTIVE_TICKETS).order('created_at', { ascending: true }), { optional: true }),
        pages(() => client.from('planning_maintenance').select('id, date_planification, creneau, agence_id, agence_nom, technicien_id, technicien_label, statut')
          .gte('date_planification', planningFrom).lte('date_planification', planningTo).order('date_planification', { ascending: true }), { optional: true }),
        pages(() => client.from('interventions_maintenance').select('id, terminal_id, technicien_id, type_intervention, sous_ensemble, statut, date_intervention')
          .gte('date_intervention', interventionsSince).order('date_intervention', { ascending: false }), { optional: true }),
        pages(() => client.from('terminaux').select(TERMINAL_COLUMNS).order('reference', { ascending: true }), { optional: true }),
      ]);
      return { tickets, planning, interventions, terminaux };
    },

    // ── Zones ────────────────────────────────────────────────────────────────
    async createZone({ nom, code, description }, by) {
      if (!String(nom || '').trim()) throw new ZonesError('Donnez un nom à la zone.');
      const data = await write(client.from(ZONE_TABLES.ZONES).insert({
        nom: nom.trim(), code: code?.trim() || null, description: description?.trim() || null, maj_par_nom: by || null,
      }).select().single());
      return data;
    },

    async updateZone(zoneId, { nom, code, description }, by) {
      if (!String(nom || '').trim()) throw new ZonesError('Donnez un nom à la zone.');
      await readZone(zoneId);
      await write(client.from(ZONE_TABLES.ZONES).update({
        nom: nom.trim(), code: code?.trim() || null, description: description?.trim() || null, maj_par_nom: by || null,
      }).eq('id', zoneId));
    },

    /**
     * Archive une zone : son périmètre est libéré, la période en cours se termine maintenant et
     * les périodes programmées sont annulées. Une zone archivée se réactive vide.
     */
    async setZoneStatut(zoneId, statut, by) {
      const zone = await readZone(zoneId);
      if (zone.statut === statut) return;
      if (statut === ZONE_STATUTS.ARCHIVEE) {
        const now = new Date().toISOString();
        const [open, affectations] = await Promise.all([listPerimetre({ zoneIds: [zoneId], openOnly: true }), listAffectations({ zoneIds: [zoneId] })]);
        if (open.length) await write(client.from(ZONE_TABLES.PERIMETRE).update({ fin: now, maj_par_nom: by || null }).in('id', open.map((row) => row.id)));
        for (const row of affectations) {
          const plan = planEnd(row, now);
          if (plan.patch) await write(client.from(ZONE_TABLES.AFFECTATIONS).update({ ...plan.patch, maj_par_nom: by || null }).eq('id', row.id));
        }
      }
      await write(client.from(ZONE_TABLES.ZONES).update({ statut, maj_par_nom: by || null }).eq('id', zoneId));
    },

    /**
     * Le périmètre de la zone devient `wanted` ; un élément pris à une autre zone en est retiré.
     * @returns {{ added: number, removed: number, moved: [{ row, fromZoneId }] }}
     */
    async savePerimeter(zoneId, wanted, by) {
      const zone = await readZone(zoneId);
      if (zone.statut === ZONE_STATUTS.ARCHIVEE) throw new ZonesError('Cette zone est archivée : réactivez-la avant de modifier son périmètre.');
      const openRows = await listPerimetre({ openOnly: true });
      const plan = perimeterPlan({ zoneId, wanted, openRows });
      const now = new Date().toISOString();
      // Fermer d'abord : un élément ne peut être ouvert que dans une zone à la fois.
      if (plan.close.length) await write(client.from(ZONE_TABLES.PERIMETRE).update({ fin: now, maj_par_nom: by || null }).in('id', plan.close));
      if (plan.open.length) {
        try {
          await write(client.from(ZONE_TABLES.PERIMETRE).insert(plan.open.map((row) => ({ ...row, debut: now, maj_par_nom: by || null }))));
        } catch (error) {
          // Ajout impossible : les éléments retirés reprennent leur place.
          if (plan.close.length) await client.from(ZONE_TABLES.PERIMETRE).update({ fin: null, maj_par_nom: by || null }).in('id', plan.close);
          throw error;
        }
      }
      return { added: plan.open.length, removed: plan.close.length - plan.moved.length, moved: plan.moved };
    },

    // ── Techniciens en charge ───────────────────────────────────────────────
    /** Programme une période (titulaire ou remplaçant). */
    async addAffectation(zoneId, { technicien, role = ROLES.TITULAIRE, debut, fin = null, motif = null }, by) {
      const zone = await readZone(zoneId);
      if (zone.statut === ZONE_STATUTS.ARCHIVEE) throw new ZonesError('Cette zone est archivée.');
      const candidate = {
        zone_id: zoneId,
        technicien_id: normKey(technicien?.id),
        technicien_nom: technicienName(technicien) || null,
        role,
        debut: debut ? new Date(debut).toISOString() : null,
        fin: fin ? new Date(fin).toISOString() : null,
        motif: motif?.trim() || null,
      };
      const problem = affectationError(candidate, await listAffectations({ zoneIds: [zoneId] }));
      if (problem) throw new ZonesError(problem);
      return write(client.from(ZONE_TABLES.AFFECTATIONS).insert({ ...candidate, maj_par_nom: by || null }).select().single());
    },

    /** Change maintenant le technicien d'un rôle (la période en cours se termine). */
    async changeNow(zoneId, { technicien, role = ROLES.TITULAIRE, motif = null }, by) {
      const zone = await readZone(zoneId);
      if (zone.statut === ZONE_STATUTS.ARCHIVEE) throw new ZonesError('Cette zone est archivée.');
      const affectations = await listAffectations({ zoneIds: [zoneId] });
      const plan = planChangeNow({ affectations, role, technicien, motif: motif?.trim() || null });
      if (plan.error) throw new ZonesError(plan.error);
      if (plan.close) await write(client.from(ZONE_TABLES.AFFECTATIONS).update({ fin: plan.close.fin, maj_par_nom: by || null }).eq('id', plan.close.id));
      try {
        return await write(client.from(ZONE_TABLES.AFFECTATIONS).insert({ ...plan.open, zone_id: zoneId, maj_par_nom: by || null }).select().single());
      } catch (error) {
        // La nouvelle période n'a pas pu être créée : l'ancienne reprend.
        if (plan.close) {
          const previous = affectations.find((row) => String(row.id) === String(plan.close.id));
          await client.from(ZONE_TABLES.AFFECTATIONS).update({ fin: previous?.fin ?? null, maj_par_nom: by || null }).eq('id', plan.close.id);
        }
        throw error;
      }
    },

    /** Termine une période maintenant (ou l'annule si elle n'a pas commencé). */
    async endAffectation(affectationId, by) {
      const rows = check(await client.from(ZONE_TABLES.AFFECTATIONS).select('*').eq('id', affectationId).limit(1));
      if (!rows?.[0]) throw new ZonesError('Période introuvable : elle a peut-être déjà été modifiée.');
      const plan = planEnd(rows[0]);
      if (plan.error) throw new ZonesError(plan.error);
      await write(client.from(ZONE_TABLES.AFFECTATIONS).update({ ...plan.patch, maj_par_nom: by || null }).eq('id', affectationId));
      return plan.patch;
    },

    // ── Rappels ──────────────────────────────────────────────────────────────
    /**
     * Envoie un rappel au technicien : message de l'exploitation ciblé sur lui (cloche, push,
     * accusé de lecture), puis trace dans la zone (historique).
     * @param sender { id, nom } ; action : action en attente (model) ou null (rappel libre)
     * @returns {{ messageId: number | null, rappel: object }}
     */
    async sendReminder({ zone, technicien, action = null, actionLibelle = null, message, sender = {}, expireDays = 7 }) {
      const texte = String(message || '').trim();
      if (!texte) throw new ZonesError('Écrivez le message du rappel.');
      // Fiche technicien ({ id }) ou période d'affectation ({ id, technicien_id }) : le technicien
      // d'une période est technicien_id, son id est celui de la période.
      const technicienId = normKey(technicien?.technicien_id ?? technicien?.id);
      if (!technicienId) throw new ZonesError('Aucun technicien en charge de cette zone.');
      const technicienNom = technicienName(technicien) || technicien?.technicien_nom || null;
      const created = await write(client.from('messages_exploitation').insert({
        titre: `Rappel — Zone ${zone.nom}`,
        corps: texte,
        categorie: action?.retard ? 'alerte' : 'urgent',
        destinataires: 'technicien',
        actif: true,
        expire_a: new Date(Date.now() + expireDays * 24 * 3600 * 1000).toISOString(),
        envoye_par_nom: sender.nom || 'Exploitation',
        envoye_par_id: sender.id != null ? String(sender.id) : null,
        technicien_ids: [Number.isFinite(Number(technicienId)) ? Number(technicienId) : technicienId],
      }).select('id').single());
      const rappel = await write(client.from(ZONE_TABLES.RAPPELS).insert({
        zone_id: zone.id,
        technicien_id: technicienId,
        technicien_nom: technicienNom,
        action_type: action?.kind || 'libre',
        action_ref: action?.ref || null,
        action_libelle: actionLibelle || null,
        message: texte,
        message_id: created?.id ?? null,
        maj_par_nom: sender.nom || null,
      }).select().single());
      return { messageId: created?.id ?? null, rappel };
    },

    /**
     * Message d'une agence (chef d'agence, guichetière) au technicien en charge de sa zone : il le
     * reçoit dans sa cloche et en notification push ; l'envoi est inscrit dans l'historique de la zone.
     * @param sender { id, nom, role, agence }
     */
    async notifyFromAgence({ zone, technicien, message, sender = {}, expireDays = 7 }) {
      const texte = String(message || '').trim();
      if (!texte) throw new ZonesError('Écrivez le message.');
      const technicienId = normKey(technicien?.technicien_id ?? technicien?.id);
      if (!technicienId) throw new ZonesError('Aucun technicien en charge de cette zone.');
      const created = await write(client.from('messages_exploitation').insert({
        titre: `Message de l'agence ${sender.agence || ''}`.trim(),
        corps: texte,
        categorie: 'info',
        destinataires: 'technicien',
        actif: true,
        expire_a: new Date(Date.now() + expireDays * 24 * 3600 * 1000).toISOString(),
        envoye_par_nom: sender.nom || sender.agence || 'Agence',
        envoye_par_id: sender.id != null ? String(sender.id) : null,
        technicien_ids: [Number.isFinite(Number(technicienId)) ? Number(technicienId) : technicienId],
      }).select('id').single());
      // Historique de la zone (facultatif : le message suffit s'il ne peut pas être inscrit).
      await client.from(ZONE_TABLES.RAPPELS).insert({
        zone_id: zone.id,
        technicien_id: technicienId,
        technicien_nom: technicienName(technicien) || technicien?.technicien_nom || null,
        action_type: 'agence',
        action_ref: null,
        action_libelle: `Message de l'agence ${sender.agence || ''}${ROLE_LABELS_AGENCE[sender.role] ? ` (${ROLE_LABELS_AGENCE[sender.role]})` : ''}`.trim(),
        message: texte,
        message_id: created?.id ?? null,
        maj_par_nom: sender.nom || null,
      });
      return { messageId: created?.id ?? null };
    },

    // ── Pour les agences (chef d'agence, guichetière) ───────────────────────
    /**
     * Zone d'une agence et son technicien en charge (avec ses coordonnées).
     * @returns {null | { zone, responsable, titulaire, remplacant, technicien, next }}
     */
    async zoneOfAgence(agenceNom) {
      const nom = String(agenceNom || '').trim();
      if (!nom) return null;
      const agences = check(await client.from('agences').select('id, nom, codePDV').eq('is_current', true).eq('nom', nom).limit(1));
      const code = normKey(agences?.[0]?.codePDV);
      if (!code) return null;
      const perimetre = check(await client.from(ZONE_TABLES.PERIMETRE).select('zone_id').eq('element_type', ELEMENT_TYPES.AGENCE)
        .eq('element_cle', code).is('fin', null).limit(1));
      const zoneId = perimetre?.[0]?.zone_id;
      if (!zoneId) return null;
      const [zones, affectations] = await Promise.all([
        client.from(ZONE_TABLES.ZONES).select('*').eq('id', zoneId).limit(1).then(check),
        listAffectations({ zoneIds: [zoneId] }),
      ]);
      const zone = zones?.[0];
      if (!zone || zone.statut === ZONE_STATUTS.ARCHIVEE) return null;
      const people = responsibleAt(affectations);
      let technicien = null;
      if (people.responsable) {
        const found = check(await client.from('techniciens').select(TECHNICIEN_COLUMNS).eq('id', people.responsable.technicien_id).limit(1));
        technicien = found?.[0] || null;
      }
      return { zone, ...people, technicien, next: nextChange(affectations) };
    },
  };
};

