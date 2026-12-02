// Seul accès à la base de l'historique des pointages de la guichetière (client reçu en argument).
// Lectures bornées à la période choisie (pas de lecture de tout l'historique).

const check = ({ data, error }) => {
  if (error) throw error;
  return data || [];
};

export function createMesPointagesRepository(client) {
  return {
    /** Pointages de la guichetière sur la période (les pointages refusés sont exclus). */
    async listPointages({ matricule, from, to }) {
      let query = client.from('pointages').select('*')
        .eq('guichetiereMatricule', matricule)
        .not('geo_refused', 'is', true);
      if (from) query = query.gte('date', from);
      if (to) query = query.lte('date', to);
      return check(await query.order('date', { ascending: false }).order('time', { ascending: false }));
    },
    /** Jours planifiés de la guichetière sur la période. */
    async listPlanningDates({ guichetiereId, from, to }) {
      let query = client.from('planning').select('date').eq('guichetiereId', guichetiereId);
      if (from) query = query.gte('date', from);
      if (to) query = query.lte('date', to);
      return check(await query).map((row) => row.date);
    },
    /** Acquitte les pointages refusés (hors zone, visage) : la notification se dissipe une fois la page vue. */
    async acknowledgeRefusals({ matricule }) {
      const { error } = await client.from('pointages').update({ geo_refusal_ack: true })
        .eq('guichetiereMatricule', matricule).eq('geo_refused', true).not('geo_refusal_ack', 'is', true);
      if (error) throw error;
    },
    /** Dernier pointage enregistré, toutes périodes confondues. */
    async latestPointage({ matricule }) {
      const rows = check(await client.from('pointages').select('date, time')
        .eq('guichetiereMatricule', matricule).not('geo_refused', 'is', true)
        .order('date', { ascending: false }).order('time', { ascending: false }).limit(1));
      return rows[0] || null;
    },
  };
}
