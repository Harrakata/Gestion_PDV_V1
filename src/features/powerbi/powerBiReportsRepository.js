// Seul accès à la liste des rapports Power BI (app_settings, client reçu en argument).
import { POWERBI_SETTING_KEY, normalizePowerBiReports, serializePowerBiReports } from './powerBiReportsModel.js';

export function createPowerBiReportsRepository(client) {
  return {
    async load() {
      const { data, error } = await client.from('app_settings').select('value').eq('key', POWERBI_SETTING_KEY).maybeSingle();
      if (error) throw error;
      return normalizePowerBiReports(data?.value);
    },
    /** Enregistre la liste complète (select puis update / insert : pas de clé unique garantie). */
    async save(reports) {
      const value = serializePowerBiReports(reports);
      const { data: existing, error: readError } = await client.from('app_settings').select('id').eq('key', POWERBI_SETTING_KEY).maybeSingle();
      if (readError) throw readError;
      const { error } = existing
        ? await client.from('app_settings').update({ value }).eq('id', existing.id)
        : await client.from('app_settings').insert({ key: POWERBI_SETTING_KEY, value });
      if (error) throw error;
      return normalizePowerBiReports(value);
    },
  };
}
