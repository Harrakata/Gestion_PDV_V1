import { useCallback, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { ticketOverdue } from '@/lib/tickets';
import { buildMaintenancePlanningRows } from '@/lib/maintenancePlanning';
import { buildTerminalMonitoringGroups } from '@/lib/maintenanceMonitoring';
import { appLocale } from '@/i18n/language';
import { createZonesRepository, isZonesNotInstalledError } from '@/features/zones/zonesRepository';
import {
  ZONE_TABLES, buildZoneActions, buildZoneResolver, classifyAffectations, nextChange, responsibleAt, summarizeActions,
  zoneElements, zoneEtat,
} from '@/features/zones/zonesModel';

const DAY_MS = 24 * 3600 * 1000;
// Fenêtre lue : maintenances planifiées non effectuées du dernier mois, et à venir sur 2 semaines.
// Les interventions d'un peu plus d'un mois suffisent à la règle de maintenance préventive.
const PAST_DAYS = 35;
const NEXT_DAYS = 14;
const dayKey = (ms) => {
  const date = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** Date (et heure si demandé) à la langue de l'affichage. */
export const formatZoneDate = (value, { withTime = false } = {}) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return withTime
    ? date.toLocaleString(appLocale(), { dateStyle: 'short', timeStyle: 'short' })
    : date.toLocaleDateString(appLocale());
};

/**
 * Zones techniciens avec leur état : périmètre, techniciens en charge, actions en attente.
 * Tenu à jour en temps réel (zones, tickets, planning), sinon par lecture espacée.
 */
export function useZonesTechniciens({ enabled = true } = {}) {
  const repository = useMemo(() => createZonesRepository(supabase), []);
  const [state, setState] = useState({ loading: true, error: null, notInstalled: false, data: null });

  const load = useCallback(async () => {
    try {
      const now = Date.now();
      const [zones, perimetre, affectations, reference, activity] = await Promise.all([
        repository.listZones(),
        repository.listPerimetre({ openOnly: true }),
        repository.listAffectations(),
        repository.referenceData(),
        repository.activityData({
          planningFrom: dayKey(now - PAST_DAYS * DAY_MS),
          planningTo: dayKey(now + NEXT_DAYS * DAY_MS),
          interventionsSince: new Date(now - PAST_DAYS * DAY_MS).toISOString(),
        }),
      ]);
      setState({ loading: false, error: null, notInstalled: false, data: { zones, perimetre, affectations, reference, activity, at: now } });
    } catch (error) {
      setState((previous) => ({ ...previous, loading: false, error, notInstalled: isZonesNotInstalledError(error) }));
    }
  }, [repository]);

  useLiveRefresh('zones-techniciens', [{
    key: 'zones',
    tables: [ZONE_TABLES.ZONES, ZONE_TABLES.PERIMETRE, ZONE_TABLES.AFFECTATIONS, 'tickets_incidents', 'planning_maintenance'],
    load,
  }], { enabled });

  const overview = useMemo(() => {
    if (!state.data) return null;
    const { zones, perimetre, affectations, reference, activity, at } = state.data;
    const resolver = buildZoneResolver({ zones, perimetre, agences: reference.agences, pvms: reference.pvms });

    // Règles des écrans de maintenance : exécution du planning, maintenance préventive.
    const terminauxById = Object.fromEntries(activity.terminaux.map((terminal) => [String(terminal.id), terminal]));
    const planning = buildMaintenancePlanningRows({ planningEntries: activity.planning, terminauxById, interventions: activity.interventions })
      .map((row) => ({ ...row, execution: row.executionStatus }));
    const agencesById = Object.fromEntries(reference.agences.map((agence) => [String(agence.id), agence]));
    const zonedTerminals = activity.terminaux.filter((terminal) => resolver.zoneOfAgenceId(terminal.agence_id));
    const dueTerminals = buildTerminalMonitoringGroups(zonedTerminals, activity.interventions, agencesById, new Date(at))
      .filter((group) => group.followUp?.tone === 'danger')
      .map((group) => ({ terminalId: group.terminalId, agenceId: group.agenceId, reference: group.terminalReference, agenceNom: group.agenceNom, detail: group.followUp.detail }));
    const terminalCountByAgence = activity.terminaux.reduce((counts, terminal) => {
      counts[String(terminal.agence_id)] = (counts[String(terminal.agence_id)] || 0) + 1;
      return counts;
    }, {});

    const byZone = (rows) => rows.reduce((groups, row) => {
      (groups[String(row.zone_id)] ||= []).push(row);
      return groups;
    }, {});
    const affectationsByZone = byZone(affectations);
    const techniciensById = Object.fromEntries(reference.techniciens.map((technicien) => [String(technicien.id), technicien]));

    const rows = zones.map((zone) => {
      const zoneAffectations = affectationsByZone[String(zone.id)] || [];
      const people = responsibleAt(zoneAffectations, at);
      const actions = zone.statut === 'archivee' ? [] : buildZoneActions({
        zoneId: zone.id, resolver, tickets: activity.tickets, planning, dueTerminals, isOverdue: ticketOverdue, at,
      });
      const summary = summarizeActions(actions);
      const agences = resolver.agencesOf(zone.id);
      return {
        ...zone,
        elements: zoneElements(perimetre, zone.id),
        agences,
        pvms: resolver.pvmsOf(zone.id),
        terminalCount: agences.reduce((total, agence) => total + (terminalCountByAgence[String(agence.id)] || 0), 0),
        affectations: zoneAffectations,
        periods: classifyAffectations(zoneAffectations, at),
        ...people,
        responsableContact: people.responsable ? techniciensById[String(people.responsable.technicien_id)] || null : null,
        next: nextChange(zoneAffectations, at),
        actions,
        summary,
        etat: zoneEtat({ zone, responsable: people.responsable, summary }),
      };
    });
    return { rows, resolver, reference, perimetre, techniciensById, tickets: activity.tickets, planning, at };
  }, [state.data]);

  return {
    repository,
    loading: state.loading,
    error: state.error,
    notInstalled: state.notInstalled,
    overview,
    reload: load,
  };
}

export default useZonesTechniciens;
