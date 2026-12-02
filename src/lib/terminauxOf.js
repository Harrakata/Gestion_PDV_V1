// Terminaux (id, agence) des seules interventions lues, par lots : évite de relire toute la table
// des terminaux à chaque rafraîchissement d'un planning.
const CHUNK = 150;

/**
 * @param client        client Supabase
 * @param interventions lignes avec terminal_id
 * @param columns       colonnes lues (par défaut : id, agence_id)
 * @returns Promise<Array<{ id, agence_id }>>
 */
export async function fetchTerminauxOf(client, interventions = [], columns = 'id, agence_id') {
  const ids = [...new Set((interventions || []).map((row) => row?.terminal_id).filter((id) => id != null && id !== '').map(String))];
  if (!ids.length) return [];
  const chunks = [];
  for (let index = 0; index < ids.length; index += CHUNK) chunks.push(ids.slice(index, index + CHUNK));
  const parts = await Promise.all(chunks.map(async (chunk) => {
    const { data, error } = await client.from('terminaux').select(columns).in('id', chunk);
    if (error) throw error;
    return data || [];
  }));
  return parts.flat();
}
